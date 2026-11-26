import { Command } from 'commander';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoreCliContext } from '../../src/context.js';
import { captureOutput } from '../helpers/capture.js';

vi.mock('../../src/context.js');
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return { ...actual, statSync: vi.fn() };
});

// Partial-mock utils so promptInput is controllable; everything else stays real
// (withSpinner, parse*Option are used by the command actions under test).
vi.mock('../../src/utils.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/utils.js')>();
  return { ...actual, promptInput: vi.fn() };
});

import { statSync } from 'node:fs';
import {
  applyReportModeDirective,
  assertTargetIsDirectoryOrExit,
  confirmInferredProjectOrExit,
  guardShadowedVersionFlag,
  passMarker,
  REPORT_MODE_DIRECTIVE,
  registerExecCommands,
  reorderInheritedExecOptions,
  resolveReportPath,
} from '../../src/commands/exec.js';
import type { CoreExecOptions, GlobalOptions } from '../../src/context.js';
import { createCoreContext, handleCoreError } from '../../src/context.js';
import { promptInput } from '../../src/utils.js';

type ExecOpts = GlobalOptions & CoreExecOptions & { safetyWarnings?: boolean };

function baseOpts(overrides: Partial<ExecOpts> = {}): ExecOpts {
  return overrides as ExecOpts;
}

import { resolve as resolvePath } from 'node:path';
import type { AgentResult } from '@uluops/core';

const mockedCreateCoreContext = vi.mocked(createCoreContext);
const mockedHandleCoreError = vi.mocked(handleCoreError);
const mockedStatSync = vi.mocked(statSync);

function createMockCoreClient() {
  return {
    run: vi.fn(),
    runAgent: vi.fn(),
    runCommand: vi.fn(),
    runWorkflow: vi.fn(),
    runPipeline: vi.fn(),
    list: vi.fn(),
    describe: vi.fn(),
  };
}

type MockClient = ReturnType<typeof createMockCoreClient>;
let mockClient: MockClient;
let output: ReturnType<typeof captureOutput>;

beforeEach(() => {
  mockClient = createMockCoreClient();
  mockedCreateCoreContext.mockReturnValue({
    client: mockClient as unknown as CoreCliContext['client'],
    json: false,
    debug: false,
    quiet: true,
  });
  mockedHandleCoreError.mockImplementation((error) => {
    throw error;
  });
  // Default: statSync returns a directory stat so command-execution tests pass
  // the assertTargetIsDirectoryOrExit guard without filesystem I/O.
  mockedStatSync.mockReturnValue({ isDirectory: () => true } as ReturnType<
    typeof statSync
  >);
  output = captureOutput();
  // Command-execution tests aren't testing project inference; give them a
  // project so the confirmInferredProjectOrExit gate skips. The dedicated gate
  // tests below delete this explicitly to exercise the inference path.
  process.env['ULUOPS_PROJECT'] = 'test-proj';
});

afterEach(() => {
  output.restore();
  delete process.env['ULUOPS_PROJECT'];
});

function parse(...args: string[]) {
  const program = new Command();
  program.exitOverride();
  registerExecCommands(program);
  return program.parseAsync(['node', 'ulu', ...args]);
}

// ── Agent result fixture ─────────────────────────────────────────────────

function createAgentResult(overrides: Record<string, unknown> = {}) {
  return {
    type: 'agent',
    name: 'code-validator',
    version: '1.0.0',
    agentType: 'validator',
    decision: 'PASS',
    score: 85,
    maxScore: 100,
    threshold: 70,
    durationMs: 5000,
    dashboardUrl: null,
    categories: [],
    recommendations: [],
    metrics: {
      model: 'claude-sonnet-4-5',
      inputTokens: 1000,
      outputTokens: 500,
      cacheCreationTokens: 0,
      cacheReadTokens: 0,
      totalEffectiveTokens: 1500,
    },
    ...overrides,
  };
}

function createExecutionResult(overrides: Record<string, unknown> = {}) {
  return {
    type: 'command',
    name: 'my-command',
    version: '1.0.0',
    decision: 'PASS',
    score: 90,
    durationMs: 3000,
    dashboardUrl: null,
    recommendations: [],
    metrics: {
      model: 'claude-sonnet-4-5',
      inputTokens: 800,
      outputTokens: 400,
      cacheCreationTokens: 0,
      cacheReadTokens: 0,
      totalEffectiveTokens: 1200,
    },
    ...overrides,
  };
}

// ── exec run ─────────────────────────────────────────────────────────────

describe('exec run', () => {
  it('executes a definition by name and displays formatted result', async () => {
    mockClient.run.mockResolvedValue(createAgentResult());
    await parse('exec', 'run', 'code-validator', './src');
    expect(mockClient.run).toHaveBeenCalledWith(
      'code-validator',
      { target: './src', prompt: undefined },
      undefined,
    );
    expect(output.stdout()).toContain('code-validator');
  });

  it('forwards --hash/--prompt-hash as integrity pins', async () => {
    mockClient.run.mockResolvedValue(createAgentResult());
    await parse(
      'exec',
      'run',
      'code-validator',
      './src',
      '--hash',
      'sha256:aaa',
      '--prompt-hash',
      'sha256:bbb',
    );
    expect(mockClient.run).toHaveBeenCalledWith(
      'code-validator',
      { target: './src', prompt: undefined },
      { expectedHash: 'sha256:aaa', expectedPromptHash: 'sha256:bbb' },
    );
  });

  it('displays JSON output when context is json mode', async () => {
    mockedCreateCoreContext.mockReturnValue({
      client: mockClient as unknown as CoreCliContext['client'],
      json: true,
      debug: false,
      quiet: true,
    });
    const result = createAgentResult();
    mockClient.run.mockResolvedValue(result);
    await parse('exec', 'run', 'code-validator', './src');
    expect(output.stdout()).toContain('"name": "code-validator"');
  });

  it('--json: the analysis-rejection lines go to stderr, stdout stays the JSON', async () => {
    mockedCreateCoreContext.mockReturnValue({
      client: mockClient as unknown as CoreCliContext['client'],
      json: true,
      debug: false,
      quiet: true,
    });
    mockClient.run.mockResolvedValue(
      createAgentResult({
        analysisRejected: [
          {
            agentName: 'code-validator',
            reason: 'entry_invalid',
            recordsRejected: 2,
            summariesRejected: 1,
            detail: { issues: [], issuesTotal: 1 },
          },
        ],
      } as Partial<ReturnType<typeof createAgentResult>>),
    );
    await parse('exec', 'run', 'code-validator', './src');
    expect(JSON.parse(output.stdout()).analysisRejected[0].agentName).toBe('code-validator');
    expect(output.stderr()).toContain(
      'Analysis rejected for code-validator: entry_invalid (2 records, 1 summary)',
    );
  });

  it('--json: the stderr repair line names the run from trackedRun', async () => {
    mockedCreateCoreContext.mockReturnValue({
      client: mockClient as unknown as CoreCliContext['client'],
      json: true,
      debug: false,
      quiet: true,
    });
    mockClient.run.mockResolvedValue(
      createAgentResult({
        analysisRejected: [
          {
            agentName: 'code-validator',
            reason: 'entry_invalid',
            recordsRejected: 1,
            summariesRejected: 1,
            detail: {},
          },
        ],
        trackedRun: { runId: 'run-uuid', runNumber: 7, project: 'my-repo' },
      }),
    );
    await parse('exec', 'run', 'code-validator', './src');
    expect(output.stderr()).toContain('`ulu runs update my-repo -n 7 --file <analysis.json>`');
  });

  it('formats execution results for non-agent types', async () => {
    mockClient.run.mockResolvedValue(
      createExecutionResult({ type: 'workflow' }),
    );
    await parse('exec', 'run', 'my-workflow', './src');
    expect(output.stdout()).toContain('my-command');
  });

  it('delegates errors to handleCoreError', async () => {
    const err = new Error('Network failed');
    mockClient.run.mockRejectedValue(err);
    await expect(
      parse('exec', 'run', 'code-validator', './src'),
    ).rejects.toThrow('Network failed');
    expect(mockedHandleCoreError).toHaveBeenCalledWith(err, expect.any(Object));
  });
});

// ── exec agent ───────────────────────────────────────────────────────────

describe('exec --kind (run artifacts, P3-6)', () => {
  it('passes artifactKind with the target', async () => {
    mockClient.runAgent.mockResolvedValue(createAgentResult());
    await parse('exec', '--kind', 'code', 'agent', '-t', './src', 'code-validator');
    expect(mockClient.runAgent).toHaveBeenCalledWith('code-validator', { target: './src', prompt: undefined, artifactKind: 'code' }, undefined);
  });

  it('rejects a bad --kind while parsing flags, before credentials are resolved', async () => {
    mockedCreateCoreContext.mockClear();
    await expect(parse('exec', '--kind', 'bogus', 'agent', '-t', './src', 'code-validator')).rejects.toThrow();
    expect(mockedCreateCoreContext).not.toHaveBeenCalled();
  });

  it('refuses a kind the tracker would refuse, before anything runs', async () => {
    await expect(parse('exec', '--kind', 'unknown', 'agent', '-t', './src', 'code-validator')).rejects.toThrow(/'--kind <kind>' argument 'unknown' is invalid\. must be one of spec, plan/);
    expect(mockClient.runAgent).not.toHaveBeenCalled();
  });
});

describe('exec agent', () => {
  it('executes an agent and displays formatted result', async () => {
    mockClient.runAgent.mockResolvedValue(createAgentResult());
    await parse('exec', 'agent', '-t', './src', 'code-validator');
    expect(mockClient.runAgent).toHaveBeenCalledWith(
      'code-validator',
      { target: './src', prompt: undefined },
      undefined,
    );
    expect(output.stdout()).toContain('Score: 85/100');
  });

  it('passes model option to execution options', async () => {
    mockClient.runAgent.mockResolvedValue(createAgentResult());
    await parse(
      'exec',
      'agent',
      '-t',
      './src',
      'code-validator',
      '--model',
      'haiku',
    );
    expect(mockClient.runAgent).toHaveBeenCalledWith(
      'code-validator',
      { target: './src', prompt: undefined },
      expect.objectContaining({ model: 'haiku' }),
    );
  });

  it('passes threshold options', async () => {
    mockClient.runAgent.mockResolvedValue(createAgentResult());
    await parse(
      'exec',
      'agent',
      '-t',
      './src',
      'code-validator',
      '--threshold-pass',
      '80',
      '--threshold-warn',
      '60',
    );
    expect(mockClient.runAgent).toHaveBeenCalledWith(
      'code-validator',
      { target: './src', prompt: undefined },
      expect.objectContaining({
        thresholds: { pass: 80, warn: 60 },
      }),
    );
  });

  it('passes max-tokens and max-steps options', async () => {
    mockClient.runAgent.mockResolvedValue(createAgentResult());
    await parse(
      'exec',
      'agent',
      '-t',
      './src',
      'code-validator',
      '--max-tokens',
      '4096',
      '--max-steps',
      '25',
    );
    expect(mockClient.runAgent).toHaveBeenCalledWith(
      'code-validator',
      { target: './src', prompt: undefined },
      expect.objectContaining({
        maxTokens: 4096,
        maxSteps: 25,
      }),
    );
  });

  it('passes temperature option', async () => {
    mockClient.runAgent.mockResolvedValue(createAgentResult());
    await parse(
      'exec',
      'agent',
      '-t',
      './src',
      'code-validator',
      '--temperature',
      '0.7',
    );
    expect(mockClient.runAgent).toHaveBeenCalledWith(
      'code-validator',
      { target: './src', prompt: undefined },
      expect.objectContaining({
        temperature: 0.7,
      }),
    );
  });

  it('delegates errors to handleCoreError', async () => {
    const err = new Error('Agent failed');
    mockClient.runAgent.mockRejectedValue(err);
    await expect(
      parse('exec', 'agent', '-t', './src', 'code-validator'),
    ).rejects.toThrow('Agent failed');
  });

  // Multi-agent batch exit code (consumer-validate dx-validator, 2026-10-04): the batch printed
  // "Failed:" and "0/2 agents completed" and exited 0, so `ulu exec agent a b && deploy` went
  // green with nothing run. A failed EXECUTION exits 1, as in the single-agent path; a FAIL
  // verdict does not (it never did for one agent either).
  it('multi-agent: any agent that fails to execute makes the batch exit 1', async () => {
    mockClient.runAgent
      .mockResolvedValueOnce(createAgentResult())
      .mockRejectedValueOnce(new Error('No such agent'));
    await expect(
      parse('exec', 'agent', '-t', './src', 'code-validator', 'bogus-agent'),
    ).rejects.toThrow('process.exit(1)');
  });

  it('multi-agent --json: the same failure exits 1 after printing the batch JSON', async () => {
    mockedCreateCoreContext.mockReturnValue({
      client: mockClient as unknown as CoreCliContext['client'],
      json: true,
      debug: false,
      quiet: true,
    });
    mockClient.runAgent
      .mockRejectedValueOnce(new Error('No such agent'))
      .mockRejectedValueOnce(new Error('No such agent'));
    await expect(
      parse('exec', 'agent', '-t', './src', 'a-one', 'a-two'),
    ).rejects.toThrow('process.exit(1)');
  });

  it('CONTROL — multi-agent: all executed (one FAIL verdict) exits normally', async () => {
    mockClient.runAgent
      .mockResolvedValueOnce(createAgentResult())
      .mockResolvedValueOnce(
        createAgentResult({ decision: 'FAIL', score: 40 }),
      );
    await expect(
      parse('exec', 'agent', '-t', './src', 'code-validator', 'other-agent'),
    ).resolves.not.toThrow();
  });
});

// ── exec command ─────────────────────────────────────────────────────────

describe('exec command', () => {
  it('executes a command and displays formatted result', async () => {
    mockClient.runCommand.mockResolvedValue(createExecutionResult());
    await parse('exec', 'command', 'my-command', './src');
    expect(mockClient.runCommand).toHaveBeenCalledWith(
      'my-command',
      { target: './src', prompt: undefined },
      undefined,
    );
    expect(output.stdout()).toContain('my-command');
  });

  it('displays JSON output in json mode', async () => {
    mockedCreateCoreContext.mockReturnValue({
      client: mockClient as unknown as CoreCliContext['client'],
      json: true,
      debug: false,
      quiet: true,
    });
    mockClient.runCommand.mockResolvedValue(createExecutionResult());
    await parse('exec', 'command', 'my-command', './src');
    expect(output.stdout()).toContain('"name": "my-command"');
  });

  it('delegates errors to handleCoreError', async () => {
    const err = new Error('Command failed');
    mockClient.runCommand.mockRejectedValue(err);
    await expect(
      parse('exec', 'command', 'my-command', './src'),
    ).rejects.toThrow('Command failed');
  });

  it('merges --hash pins into the overrides bag alongside --model', async () => {
    mockClient.runCommand.mockResolvedValue(createExecutionResult());
    await parse(
      'exec',
      'command',
      'my-command',
      './src',
      '--model',
      'haiku',
      '--hash',
      'sha256:aaa',
    );
    expect(mockClient.runCommand).toHaveBeenCalledWith(
      'my-command',
      { target: './src', prompt: undefined },
      { model: 'haiku', expectedHash: 'sha256:aaa' },
    );
  });

  it('passes pins without --model as an overrides bag of pins only', async () => {
    mockClient.runCommand.mockResolvedValue(createExecutionResult());
    await parse(
      'exec',
      'command',
      'my-command',
      './src',
      '--hash',
      'sha256:aaa',
      '--prompt-hash',
      'sha256:bbb',
    );
    expect(mockClient.runCommand).toHaveBeenCalledWith(
      'my-command',
      { target: './src', prompt: undefined },
      { expectedHash: 'sha256:aaa', expectedPromptHash: 'sha256:bbb' },
    );
  });
});

// ── exec workflow ────────────────────────────────────────────────────────

describe('exec workflow', () => {
  it('executes a workflow and displays formatted result', async () => {
    mockClient.runWorkflow.mockResolvedValue(
      createExecutionResult({ type: 'workflow', name: 'ship' }),
    );
    await parse('exec', 'workflow', 'ship', './src');
    expect(mockClient.runWorkflow).toHaveBeenCalledWith(
      'ship',
      { target: './src', prompt: undefined },
      undefined,
    );
  });

  it('forwards --hash as a YAML integrity pin', async () => {
    mockClient.runWorkflow.mockResolvedValue(
      createExecutionResult({ type: 'workflow', name: 'ship' }),
    );
    await parse('exec', 'workflow', 'ship', './src', '--hash', 'sha256:aaa');
    expect(mockClient.runWorkflow).toHaveBeenCalledWith(
      'ship',
      { target: './src', prompt: undefined },
      { expectedHash: 'sha256:aaa' },
    );
  });

  it('delegates errors to handleCoreError', async () => {
    const err = new Error('Workflow failed');
    mockClient.runWorkflow.mockRejectedValue(err);
    await expect(parse('exec', 'workflow', 'ship', './src')).rejects.toThrow(
      'Workflow failed',
    );
  });
});

// ── exec pipeline ────────────────────────────────────────────────────────

describe('exec pipeline', () => {
  it('executes a pipeline and displays formatted result', async () => {
    mockClient.runPipeline.mockResolvedValue(
      createExecutionResult({ type: 'pipeline', name: 'foundations' }),
    );
    await parse('exec', 'pipeline', 'foundations', './src');
    expect(mockClient.runPipeline).toHaveBeenCalledWith(
      'foundations',
      { target: './src', prompt: undefined },
      undefined,
    );
  });

  it('forwards --hash as a YAML integrity pin', async () => {
    mockClient.runPipeline.mockResolvedValue(
      createExecutionResult({ type: 'pipeline', name: 'foundations' }),
    );
    await parse(
      'exec',
      'pipeline',
      'foundations',
      './src',
      '--hash',
      'sha256:aaa',
    );
    expect(mockClient.runPipeline).toHaveBeenCalledWith(
      'foundations',
      { target: './src', prompt: undefined },
      { expectedHash: 'sha256:aaa' },
    );
  });

  it('passes the operator prompt through', async () => {
    mockClient.runPipeline.mockResolvedValue(
      createExecutionResult({ type: 'pipeline', name: 'foundations' }),
    );
    await parse(
      'exec',
      'pipeline',
      'foundations',
      './src',
      '--prompt',
      'focus on security',
    );
    expect(mockClient.runPipeline).toHaveBeenCalledWith(
      'foundations',
      { target: './src', prompt: 'focus on security' },
      undefined,
    );
  });

  it('emits JSON in json mode', async () => {
    mockedCreateCoreContext.mockReturnValue({
      client: mockClient as unknown as CoreCliContext['client'],
      json: true,
      debug: false,
      quiet: true,
    });
    const result = createExecutionResult({
      type: 'pipeline',
      name: 'foundations',
    });
    mockClient.runPipeline.mockResolvedValue(result);
    await parse('exec', 'pipeline', 'foundations', './src');
    expect(output.stdout()).toContain('"name": "foundations"');
  });

  it('delegates errors to handleCoreError', async () => {
    const err = new Error('Pipeline failed');
    mockClient.runPipeline.mockRejectedValue(err);
    await expect(
      parse('exec', 'pipeline', 'foundations', './src'),
    ).rejects.toThrow('Pipeline failed');
  });
  // P4c (Alex 2026-10-27): core 0.54.0 no longer throws on a gate abort, so the run completes with
  // decision FAIL. Negative control: before this change the FAIL case resolved (exit 0).
  it('exits 3 when the pipeline completes with decision FAIL, after printing the result', async () => {
    mockClient.runPipeline.mockResolvedValue(
      createExecutionResult({
        type: 'pipeline',
        name: 'ship',
        decision: 'FAIL',
      }),
    );
    await expect(parse('exec', 'pipeline', 'ship', './src')).rejects.toThrow(
      'process.exit(3)',
    );
    expect(output.stdout()).toContain('ship');
  });

  it('emits the JSON before exiting 3 in json mode', async () => {
    mockedCreateCoreContext.mockReturnValue({
      client: mockClient as unknown as CoreCliContext['client'],
      json: true,
      debug: false,
      quiet: true,
    });
    mockClient.runPipeline.mockResolvedValue(
      createExecutionResult({
        type: 'pipeline',
        name: 'ship',
        decision: 'FAIL',
      }),
    );
    await expect(parse('exec', 'pipeline', 'ship', './src')).rejects.toThrow(
      'process.exit(3)',
    );
    expect(output.stdout()).toContain('"decision": "FAIL"');
  });

  it.each([
    'PASS',
    'WARN',
  ])('does not exit when the decision is %s', async (decision) => {
    mockClient.runPipeline.mockResolvedValue(
      createExecutionResult({ type: 'pipeline', name: 'ship', decision }),
    );
    await expect(
      parse('exec', 'pipeline', 'ship', './src'),
    ).resolves.not.toThrow();
  });
});

describe('exec run: the FAIL-pipeline exit code', () => {
  it('exits 3 when run routes to a pipeline that FAILs', async () => {
    mockClient.run.mockResolvedValue(
      createExecutionResult({
        type: 'pipeline',
        name: 'ship',
        decision: 'FAIL',
      }),
    );
    await expect(parse('exec', 'run', 'ship', './src')).rejects.toThrow(
      'process.exit(3)',
    );
  });

  it('a FAIL verdict from a workflow is not an exit code (the rule for everything but pipelines)', async () => {
    mockClient.run.mockResolvedValue(
      createExecutionResult({ type: 'workflow', name: 'w', decision: 'FAIL' }),
    );
    await expect(parse('exec', 'run', 'w', './src')).resolves.not.toThrow();
  });
});

// ── project-inference confirmation (PRA-FRA/H #2) ─────────────────────────

describe('confirmInferredProjectOrExit', () => {
  const originalEnv = process.env['ULUOPS_PROJECT'];
  const originalTTY = process.stdin.isTTY;
  const setTTY = (value: boolean | undefined) =>
    Object.defineProperty(process.stdin, 'isTTY', {
      value,
      configurable: true,
    });
  const mockedPrompt = vi.mocked(promptInput);

  afterEach(() => {
    if (originalEnv === undefined) delete process.env['ULUOPS_PROJECT'];
    else process.env['ULUOPS_PROJECT'] = originalEnv;
    setTTY(originalTTY);
    mockedPrompt.mockReset();
  });

  it('non-TTY + no project: fails closed (exit 1) with guidance, never prompts', async () => {
    delete process.env['ULUOPS_PROJECT'];
    setTTY(undefined);
    await expect(
      confirmInferredProjectOrExit(baseOpts(), './src'),
    ).rejects.toThrow('process.exit(1)');
    expect(output.stderr()).toContain('"src"');
    expect(output.stderr()).toContain('--project');
    expect(mockedPrompt).not.toHaveBeenCalled();
  });

  it('TTY + confirm: pins options.project to the inferred name and proceeds', async () => {
    delete process.env['ULUOPS_PROJECT'];
    setTTY(true);
    mockedPrompt.mockResolvedValue('y');
    const opts = baseOpts();
    await confirmInferredProjectOrExit(opts, './my-proj-dir');
    expect(mockedPrompt).toHaveBeenCalledOnce();
    expect(opts.project).toBe('my-proj-dir');
  });

  it('TTY + decline: cancels (exit 0) and leaves project unset', async () => {
    delete process.env['ULUOPS_PROJECT'];
    setTTY(true);
    mockedPrompt.mockResolvedValue('n');
    const opts = baseOpts();
    await expect(confirmInferredProjectOrExit(opts, './src')).rejects.toThrow(
      'process.exit(0)',
    );
    expect(opts.project).toBeUndefined();
  });

  it('skips when --project is provided', async () => {
    delete process.env['ULUOPS_PROJECT'];
    await confirmInferredProjectOrExit(
      baseOpts({ project: 'my-proj' }),
      './src',
    );
    expect(mockedPrompt).not.toHaveBeenCalled();
  });

  it('skips when --no-tracking is set', async () => {
    delete process.env['ULUOPS_PROJECT'];
    await confirmInferredProjectOrExit(baseOpts({ tracking: false }), './src');
    expect(mockedPrompt).not.toHaveBeenCalled();
  });

  it('skips when ULUOPS_PROJECT env is set', async () => {
    process.env['ULUOPS_PROJECT'] = 'env-proj';
    await confirmInferredProjectOrExit(baseOpts(), './src');
    expect(mockedPrompt).not.toHaveBeenCalled();
  });

  it('skips when report mode is requested (tracking already disabled)', async () => {
    delete process.env['ULUOPS_PROJECT'];
    await confirmInferredProjectOrExit(baseOpts(), './src', true);
    expect(mockedPrompt).not.toHaveBeenCalled();
  });

  it('skips when target is missing', async () => {
    delete process.env['ULUOPS_PROJECT'];
    await confirmInferredProjectOrExit(baseOpts(), undefined);
    expect(mockedPrompt).not.toHaveBeenCalled();
  });
});

// ── inherited-option reorder (PRA-FRA/M #3) ───────────────────────────────

describe('reorderInheritedExecOptions', () => {
  it('moves --project (with its value) from after the subcommand to before it', () => {
    const argv = [
      'node',
      'ulu',
      'exec',
      'agent',
      'foo',
      '-t',
      '.',
      '--project',
      'x',
    ];
    expect(reorderInheritedExecOptions(argv)).toEqual([
      'node',
      'ulu',
      'exec',
      '--project',
      'x',
      'agent',
      'foo',
      '-t',
      '.',
    ]);
  });

  it('leaves argv unchanged when --project is already before the subcommand', () => {
    const argv = [
      'node',
      'ulu',
      'exec',
      '--project',
      'x',
      'agent',
      'foo',
      '-t',
      '.',
    ];
    expect(reorderInheritedExecOptions(argv)).toEqual(argv);
  });

  it('does not move a flag-like value of a subcommand option (-p "--project")', () => {
    const argv = [
      'node',
      'ulu',
      'exec',
      'agent',
      'foo',
      '-t',
      '.',
      '-p',
      '--project',
    ];
    expect(reorderInheritedExecOptions(argv)).toEqual(argv);
  });

  it('moves --no-tracking after the subcommand to before it', () => {
    const argv = [
      'node',
      'ulu',
      'exec',
      'workflow',
      'ship',
      './src',
      '--no-tracking',
    ];
    expect(reorderInheritedExecOptions(argv)).toEqual([
      'node',
      'ulu',
      'exec',
      '--no-tracking',
      'workflow',
      'ship',
      './src',
    ]);
  });

  it('moves a tail --no-tracking that follows --model (the natural spot)', () => {
    const argv = [
      'node',
      'ulu',
      'exec',
      'agent',
      'foo',
      '-t',
      '.',
      '--model',
      'google:gemini-3-flash-preview',
      '--no-tracking',
    ];
    expect(reorderInheritedExecOptions(argv)).toEqual([
      'node',
      'ulu',
      'exec',
      '--no-tracking',
      'agent',
      'foo',
      '-t',
      '.',
      '--model',
      'google:gemini-3-flash-preview',
    ]);
  });

  it('is a no-op outside exec invocations', () => {
    const argv = ['node', 'ulu', 'issues', 'list', '--project', 'x'];
    expect(reorderInheritedExecOptions(argv)).toEqual(argv);
  });
});

// ── --version shadow guard (PRA-FRA/M #1bce7152) ──────────────────────────

describe('guardShadowedVersionFlag', () => {
  it('errors (exit 2) on `exec describe <name> --version <v>` and points to --def-version', () => {
    const argv = [
      'node',
      'ulu',
      'exec',
      'describe',
      'foo',
      '--version',
      '2.1.0',
    ];
    expect(() => guardShadowedVersionFlag(argv)).toThrow('process.exit(2)');
    expect(output.stderr()).toContain('shadowed');
    expect(output.stderr()).toContain('--def-version 2.1.0');
  });

  it('handles the --version=<v> form', () => {
    const argv = ['node', 'ulu', 'exec', 'describe', 'foo', '--version=2.1.0'];
    expect(() => guardShadowedVersionFlag(argv)).toThrow('process.exit(2)');
    expect(output.stderr()).toContain('--def-version 2.1.0');
  });

  it('does not fire for bare `ulu --version` (no exec describe)', () => {
    expect(() =>
      guardShadowedVersionFlag(['node', 'ulu', '--version']),
    ).not.toThrow();
  });

  it('does not fire when --def-version is used correctly', () => {
    const argv = [
      'node',
      'ulu',
      'exec',
      'describe',
      'foo',
      '--def-version',
      '2.1.0',
    ];
    expect(() => guardShadowedVersionFlag(argv)).not.toThrow();
  });

  it('is a no-op for other exec subcommands', () => {
    expect(() =>
      guardShadowedVersionFlag([
        'node',
        'ulu',
        'exec',
        'agent',
        'foo',
        '--version',
      ]),
    ).not.toThrow();
  });
});

// ── exec list ────────────────────────────────────────────────────────────

describe('exec list', () => {
  it('lists all definitions', async () => {
    mockClient.list.mockResolvedValue([
      {
        name: 'code-validator',
        type: 'agent',
        version: '1.0.0',
        domain: 'validation',
        description: 'Validates code',
      },
    ]);
    await parse('exec', 'list');
    expect(mockClient.list).toHaveBeenCalledWith(undefined);
    expect(output.stdout()).toContain('code-validator');
  });

  it('filters by type', async () => {
    mockClient.list.mockResolvedValue([]);
    await parse('exec', 'list', '--type', 'agent');
    expect(mockClient.list).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'agent' }),
    );
  });

  it('filters by domain', async () => {
    mockClient.list.mockResolvedValue([]);
    await parse('exec', 'list', '--domain', 'security');
    expect(mockClient.list).toHaveBeenCalledWith(
      expect.objectContaining({ domain: 'security' }),
    );
  });

  it('shows empty message when no definitions found', async () => {
    mockClient.list.mockResolvedValue([]);
    await parse('exec', 'list');
    expect(output.stdout()).toContain('No definitions found');
  });

  it('displays JSON output in json mode', async () => {
    mockedCreateCoreContext.mockReturnValue({
      client: mockClient as unknown as CoreCliContext['client'],
      json: true,
      debug: false,
      quiet: true,
    });
    const items = [
      {
        name: 'test',
        type: 'agent',
        version: '1.0.0',
        domain: 'test',
        description: 'Test',
      },
    ];
    mockClient.list.mockResolvedValue(items);
    await parse('exec', 'list');
    expect(output.stdout()).toContain('"name": "test"');
  });
});

// ── exec describe ────────────────────────────────────────────────────────

describe('exec describe', () => {
  it('describes a definition and displays details', async () => {
    mockClient.describe.mockResolvedValue({
      type: 'agent',
      name: 'code-validator',
      version: '1.0.0',
      hash: 'abc123',
      interface: { input: 'directory', output: 'json' },
    });
    await parse('exec', 'describe', 'code-validator');
    expect(mockClient.describe).toHaveBeenCalledWith(
      'code-validator',
      undefined,
      undefined,
    );
    expect(output.stdout()).toContain('code-validator');
    expect(output.stdout()).toContain('abc123');
  });

  it('lists all definitions when invoked with no name', async () => {
    mockClient.list.mockResolvedValue([
      {
        type: 'agent',
        name: 'code-validator',
        version: '1.0.0',
        domain: 'qa',
        description: 'Code review agent',
      },
      {
        type: 'command',
        name: 'validate',
        version: '1.0.0',
        domain: 'qa',
        description: 'Validate command',
      },
    ]);
    await parse('exec', 'describe');
    expect(mockClient.list).toHaveBeenCalledWith(undefined);
    expect(mockClient.describe).not.toHaveBeenCalled();
    expect(output.stdout()).toContain('code-validator');
    expect(output.stdout()).toContain('validate');
  });

  it('filters list by --type when no name is given', async () => {
    mockClient.list.mockResolvedValue([
      {
        type: 'agent',
        name: 'code-validator',
        version: '1.0.0',
        domain: 'qa',
        description: 'Code review agent',
      },
    ]);
    await parse('exec', 'describe', '--type', 'agent');
    expect(mockClient.list).toHaveBeenCalledWith({ type: 'agent' });
    expect(mockClient.describe).not.toHaveBeenCalled();
  });

  it('forwards --type and --def-version flags to client.describe', async () => {
    mockClient.describe.mockResolvedValue({
      type: 'agent',
      name: 'socrates-explorer',
      version: '1.4.0',
      hash: 'def456',
      interface: {},
    });
    // Long form is --def-version, not --version: in the real CLI the global
    // -V/--version (cli.ts) shadows a subcommand --version. This bare-program
    // harness omits that global, so --version would pass here while failing in
    // production — --def-version is correct in both.
    await parse(
      'exec',
      'describe',
      'socrates-explorer',
      '--type',
      'agent',
      '--def-version',
      '1.4.0',
    );
    expect(mockClient.describe).toHaveBeenCalledWith(
      'socrates-explorer',
      '1.4.0',
      'agent',
    );
  });

  it('displays JSON output in json mode', async () => {
    mockedCreateCoreContext.mockReturnValue({
      client: mockClient as unknown as CoreCliContext['client'],
      json: true,
      debug: false,
      quiet: true,
    });
    mockClient.describe.mockResolvedValue({
      type: 'agent',
      name: 'code-validator',
      version: '1.0.0',
      hash: 'abc123',
      interface: {},
    });
    await parse('exec', 'describe', 'code-validator');
    expect(output.stdout()).toContain('"hash": "abc123"');
  });

  it('delegates errors to handleCoreError', async () => {
    const err = new Error('Not found');
    mockClient.describe.mockRejectedValue(err);
    await expect(parse('exec', 'describe', 'unknown')).rejects.toThrow(
      'Not found',
    );
  });
});

// ── Safety warnings ─────────────────────────────────────────────────────

describe('exec agent safety warnings', () => {
  beforeEach(() => {
    // Non-quiet, non-json context so safety warnings are shown
    mockedCreateCoreContext.mockReturnValue({
      client: mockClient as unknown as CoreCliContext['client'],
      json: false,
      debug: false,
      quiet: false,
    });
  });

  it('shows risk warning for medium/high definitions', async () => {
    mockClient.describe.mockResolvedValue({
      name: 'risky-agent',
      riskProfile: {
        sync: {
          signals: [{ title: 'Prompt contains shell exploitation pattern' }],
        },
        aggregateRiskLevel: 'high',
      },
    });
    mockClient.runAgent.mockResolvedValue(
      createAgentResult({ name: 'risky-agent' }),
    );
    await parse('exec', 'agent', '-t', './src', 'risky-agent');
    expect(output.stderr()).toContain('Risk signal');
    expect(output.stderr()).toContain('shell exploitation');
  });

  it('shows no warning for clean definitions', async () => {
    mockClient.describe.mockResolvedValue({
      name: 'clean-agent',
      riskProfile: {
        sync: { signals: [] },
        aggregateRiskLevel: 'none',
      },
    });
    mockClient.runAgent.mockResolvedValue(
      createAgentResult({ name: 'clean-agent' }),
    );
    await parse('exec', 'agent', '-t', './src', 'clean-agent');
    expect(output.stderr()).not.toContain('Risk signal');
  });

  it('warns when deep analysis errored on a sync-clean definition', async () => {
    mockClient.describe.mockResolvedValue({
      name: 'deep-errored-agent',
      riskProfile: {
        sync: { signals: [] },
        deep: {
          status: 'error',
          errorReason: 'no_json',
          findings: [],
          riskLevel: 'none',
        },
        aggregateRiskLevel: 'none',
        scanStatus: 'complete',
      },
    });
    mockClient.runAgent.mockResolvedValue(
      createAgentResult({ name: 'deep-errored-agent' }),
    );
    await parse('exec', 'agent', '-t', './src', 'deep-errored-agent');
    expect(output.stderr()).toContain('Deep safety analysis failed');
    expect(output.stderr()).toContain('sync-only');
  });

  it('does not warn on deep: null (pending) with a clean sync scan', async () => {
    mockClient.describe.mockResolvedValue({
      name: 'pending-deep-agent',
      riskProfile: {
        sync: { signals: [] },
        deep: null,
        aggregateRiskLevel: 'none',
        scanStatus: 'complete',
      },
    });
    mockClient.runAgent.mockResolvedValue(
      createAgentResult({ name: 'pending-deep-agent' }),
    );
    await parse('exec', 'agent', '-t', './src', 'pending-deep-agent');
    expect(output.stderr()).not.toContain('Deep safety analysis failed');
  });

  it('sync risk signal outranks the deep-error advisory', async () => {
    mockClient.describe.mockResolvedValue({
      name: 'risky-deep-errored-agent',
      riskProfile: {
        sync: { signals: [{ title: 'Shell exploitation pattern' }] },
        deep: {
          status: 'error',
          errorReason: 'timeout',
          findings: [],
          riskLevel: 'none',
        },
        aggregateRiskLevel: 'high',
        scanStatus: 'complete',
      },
    });
    mockClient.runAgent.mockResolvedValue(
      createAgentResult({ name: 'risky-deep-errored-agent' }),
    );
    await parse('exec', 'agent', '-t', './src', 'risky-deep-errored-agent');
    expect(output.stderr()).toContain('Risk signal');
    expect(output.stderr()).not.toContain('Deep safety analysis failed');
  });

  it('shows runtime advisory for shell-capable agent targeting sensitive path', async () => {
    mockClient.describe.mockResolvedValue({
      name: 'shell-agent',
      riskProfile: {
        sync: {
          signals: [],
          capabilities: { tools: ['bash', 'read'] },
        },
        aggregateRiskLevel: 'none',
      },
    });
    mockClient.runAgent.mockResolvedValue(
      createAgentResult({ name: 'shell-agent' }),
    );
    await parse('exec', 'agent', '-t', '/Users/me/.ssh', 'shell-agent');
    expect(output.stderr()).toContain('Advisory');
    expect(output.stderr()).toContain('sensitive path');
  });

  it('shows no advisory for shell-capable agent targeting normal path', async () => {
    mockClient.describe.mockResolvedValue({
      name: 'shell-agent',
      riskProfile: {
        sync: {
          signals: [],
          capabilities: { tools: ['bash', 'read'] },
        },
        aggregateRiskLevel: 'none',
      },
    });
    mockClient.runAgent.mockResolvedValue(
      createAgentResult({ name: 'shell-agent' }),
    );
    await parse('exec', 'agent', '-t', './src', 'shell-agent');
    expect(output.stderr()).not.toContain('Advisory');
  });

  it('--no-safety-warnings suppresses both risk warning and advisory', async () => {
    mockClient.describe.mockResolvedValue({
      name: 'risky-shell-agent',
      riskProfile: {
        sync: {
          signals: [{ title: 'Prompt contains injection' }],
          capabilities: { tools: ['bash'] },
        },
        aggregateRiskLevel: 'high',
      },
    });
    mockClient.runAgent.mockResolvedValue(
      createAgentResult({ name: 'risky-shell-agent' }),
    );
    await parse(
      'exec',
      '--no-safety-warnings',
      'agent',
      '-t',
      '/Users/me/.ssh',
      'risky-shell-agent',
    );
    expect(output.stderr()).not.toContain('Risk signal');
    expect(output.stderr()).not.toContain('Advisory');
  });
});

// ── Parent options ───────────────────────────────────────────────────────

describe('parent options', () => {
  it('passes --no-tracking to disable result submission', async () => {
    mockClient.runAgent.mockResolvedValue(createAgentResult());
    await parse(
      'exec',
      '--no-tracking',
      'agent',
      '-t',
      './src',
      'code-validator',
    );
    expect(mockClient.runAgent).toHaveBeenCalledWith(
      'code-validator',
      { target: './src', prompt: undefined },
      expect.objectContaining({ trackResults: false }),
    );
  });

  it('passes --project option', async () => {
    mockClient.runAgent.mockResolvedValue(createAgentResult());
    await parse(
      'exec',
      '--project',
      'my-proj',
      'agent',
      '-t',
      './src',
      'code-validator',
    );
    expect(mockClient.runAgent).toHaveBeenCalledWith(
      'code-validator',
      { target: './src', prompt: undefined },
      expect.objectContaining({ project: 'my-proj' }),
    );
  });
});

describe('resolveReportPath', () => {
  // Minimal AgentResult — only `name` is read by resolveReportPath's default
  // filename branch. Other fields cast as unknown to avoid an exhaustive mock.
  const makeResult = (name: string): AgentResult =>
    ({ name }) as unknown as AgentResult;

  it('returns null when --report is not set', () => {
    expect(resolveReportPath(makeResult('any-agent'), {})).toBeNull();
  });

  it('lets --output win over a positional --report path', () => {
    const got = resolveReportPath(makeResult('any-agent'), {
      report: './a.md',
      output: './b.md',
    });
    expect(got).toBe(resolvePath('./b.md'));
  });

  it('lets --output win over the cwd default', () => {
    const got = resolveReportPath(makeResult('any-agent'), {
      report: true,
      output: './b.md',
    });
    expect(got).toBe(resolvePath('./b.md'));
  });

  it('uses the positional --report argument when no --output is given', () => {
    const got = resolveReportPath(makeResult('any-agent'), {
      report: './a.md',
    });
    expect(got).toBe(resolvePath('./a.md'));
  });

  it('constructs a cwd-relative default with timestamp YYYYMMDDTHHmmss', () => {
    const got = resolveReportPath(makeResult('wittgenstein-analyst'), {
      report: true,
    });
    // Path is absolute and ends with the constructed filename.
    expect(got).toMatch(/\/wittgenstein-analyst-report-\d{8}T\d{6}\.md$/);
    expect(got!.startsWith(process.cwd())).toBe(true);
  });

  it('sanitizes agent name to [a-zA-Z0-9_.-] in the default filename', () => {
    const got = resolveReportPath(makeResult('weird/name with spaces'), {
      report: true,
    });
    expect(got).toMatch(/\/weird_name_with_spaces-report-\d{8}T\d{6}\.md$/);
  });

  it('treats empty-string --output as not-set (falls through to next branch)', () => {
    const got = resolveReportPath(makeResult('any-agent'), {
      report: './a.md',
      output: '',
    });
    expect(got).toBe(resolvePath('./a.md'));
  });
});

// ── assertTargetIsDirectoryOrExit (SEM-COM/L fix) ─────────────────────────

describe('assertTargetIsDirectoryOrExit', () => {
  afterEach(() => {
    mockedStatSync.mockReset();
    // Restore the default directory mock for other tests.
    mockedStatSync.mockReturnValue({ isDirectory: () => true } as ReturnType<
      typeof statSync
    >);
  });

  it('exits 1 with not-found message when target does not exist', () => {
    mockedStatSync.mockImplementation(() => {
      throw new Error('ENOENT: no such file or directory');
    });
    const out = captureOutput();
    expect(() => assertTargetIsDirectoryOrExit('/no/such/path')).toThrow(
      'process.exit(1)',
    );
    expect(out.stderr()).toContain('Target not found:');
    expect(out.stderr()).toContain('/no/such/path');
    out.restore();
  });

  it('exits 1 with directory-required message when target is a file', () => {
    mockedStatSync.mockReturnValue({ isDirectory: () => false } as ReturnType<
      typeof statSync
    >);
    const out = captureOutput();
    expect(() => assertTargetIsDirectoryOrExit('./package.json')).toThrow(
      'process.exit(1)',
    );
    expect(out.stderr()).toContain('Target is a file, not a directory:');
    expect(out.stderr()).toContain('must be a directory');
    out.restore();
  });

  it('does not exit when target is a valid directory', () => {
    mockedStatSync.mockReturnValue({ isDirectory: () => true } as ReturnType<
      typeof statSync
    >);
    expect(() => assertTargetIsDirectoryOrExit('./src')).not.toThrow();
  });

  it('exec agent exits 1 before any SDK call when target is a file', async () => {
    mockedStatSync.mockReturnValue({ isDirectory: () => false } as ReturnType<
      typeof statSync
    >);
    const out = captureOutput();
    await expect(
      parse('exec', 'agent', '-t', './package.json', 'code-validator'),
    ).rejects.toThrow('process.exit(1)');
    expect(out.stderr()).toContain('Target is a file, not a directory:');
    expect(mockClient.runAgent).not.toHaveBeenCalled();
    out.restore();
  });

  it('exec workflow exits 1 before any SDK call when target is a file', async () => {
    mockedStatSync.mockReturnValue({ isDirectory: () => false } as ReturnType<
      typeof statSync
    >);
    const out = captureOutput();
    await expect(
      parse('exec', 'workflow', 'ship', './package.json'),
    ).rejects.toThrow('process.exit(1)');
    expect(out.stderr()).toContain('Target is a file, not a directory:');
    expect(mockClient.runWorkflow).not.toHaveBeenCalled();
    out.restore();
  });

  it('exec pipeline exits 1 before any SDK call when target is not found', async () => {
    mockedStatSync.mockImplementation(() => {
      throw new Error('ENOENT: no such file or directory');
    });
    const out = captureOutput();
    await expect(
      parse('exec', 'pipeline', 'foundations', '/no/such/dir'),
    ).rejects.toThrow('process.exit(1)');
    expect(out.stderr()).toContain('Target not found:');
    expect(mockClient.runPipeline).not.toHaveBeenCalled();
    out.restore();
  });
});

describe('applyReportModeDirective', () => {
  it('returns the prompt unchanged when report mode is not requested', () => {
    expect(applyReportModeDirective('focus on X', false)).toBe('focus on X');
    expect(applyReportModeDirective(undefined, false)).toBeUndefined();
  });

  it('returns the directive alone when report mode is requested with no operator prompt', () => {
    expect(applyReportModeDirective(undefined, true)).toBe(
      REPORT_MODE_DIRECTIVE,
    );
  });

  it('prepends the directive, blank line, then operator prompt when both present', () => {
    const got = applyReportModeDirective('focus on X', true);
    expect(got!.startsWith(REPORT_MODE_DIRECTIVE)).toBe(true);
    expect(got!.endsWith('focus on X')).toBe(true);
    expect(got).toContain(`${REPORT_MODE_DIRECTIVE}\n\nfocus on X`);
  });

  // Contract pin: the discriminator marker is the load-bearing contract between
  // this directive and AnalysisSummaryExtractor.parseAnalysisBlock's regex in
  // @uluops/core. If this test breaks, either the directive was paraphrased or
  // the extractor regex was changed — fix one or the other to restore the contract.
  it('directive includes the ```json analysis discriminator (contract pin)', () => {
    expect(REPORT_MODE_DIRECTIVE).toContain('```json analysis');
  });
});

// ── v0.1.1: --report forces reportMode=true + trackResults=false ────────────
// Report mode disables AI SDK structured-output enforcement (so the directive
// can take effect) and forces tracking off (so the tracker's schema-validated
// analytics contract isn't corrupted by best-effort extraction). The exclusivity
// is unconditional — even an explicit --tracking flag is overridden. See
// agent-reporting-spec-v0_1_1.md Phase 4.4 for the rationale.

describe('--report forces reportMode + no-tracking (v0.1.1)', () => {
  // Uses the top-of-file `createAgentResult` helper (full shape including
  // categories/recommendations/metrics that the result formatter requires).

  // Note on the --tracking flag: Commander's `.option('--no-tracking', ...)`
  // pattern only registers the negation form, and Commander rejects a typed
  // `--tracking` as an unknown option. So "user explicitly passes --tracking"
  // is not a reachable CLI scenario — there is no explicit positive flag, only
  // the tracking-on default. The exclusivity is therefore "report mode forces
  // tracking off, regardless of the default-on state", which the first test
  // covers. The trade-off is disclosed up front in the --report help text.

  it('--report alone → reportMode=true, trackResults=false, notice on stderr', async () => {
    mockClient.runAgent.mockResolvedValue(createAgentResult());
    // Override ctx.quiet so console.error is not muted; otherwise we cannot
    // assert on stderr from the report-mode notice.
    mockedCreateCoreContext.mockReturnValue({
      client: mockClient as unknown as CoreCliContext['client'],
      json: false,
      debug: false,
      quiet: false,
    });
    await parse(
      'exec',
      'agent',
      '-t',
      './src',
      'wittgenstein-analyst',
      '--report',
    );

    expect(mockClient.runAgent).toHaveBeenCalledWith(
      'wittgenstein-analyst',
      expect.objectContaining({ target: './src' }),
      expect.objectContaining({ reportMode: true, trackResults: false }),
    );
    expect(output.stderr()).toContain('Report mode enabled');
    expect(output.stderr()).toContain('tracking disabled');
  });

  it('no --report → reportMode not forced, trackResults respects --no-tracking', async () => {
    mockClient.runAgent.mockResolvedValue(createAgentResult());
    await parse(
      'exec',
      '--no-tracking',
      'agent',
      '-t',
      './src',
      'wittgenstein-analyst',
    );

    const opts = mockClient.runAgent.mock.calls[0]?.[2];
    expect(opts).toEqual(expect.objectContaining({ trackResults: false }));
    // reportMode must not be set by the CLI when --report is absent
    expect(opts?.reportMode).toBeUndefined();
    expect(output.stderr()).not.toContain('Report mode enabled');
  });

  it('--report with ctx.quiet=true and NO tracking intent → notice suppressed but flags still forced', async () => {
    mockClient.runAgent.mockResolvedValue(createAgentResult());
    // ctx.quiet=true (the default in this suite's beforeEach) gates the notice
    // off when there is no tracking intent to disclose against. Remove the
    // suite-default ULUOPS_PROJECT so trackingIntent is false.
    delete process.env['ULUOPS_PROJECT'];
    await parse(
      'exec',
      'agent',
      '-t',
      './src',
      'wittgenstein-analyst',
      '--report',
    );

    expect(mockClient.runAgent).toHaveBeenCalledWith(
      'wittgenstein-analyst',
      expect.anything(),
      expect.objectContaining({ reportMode: true, trackResults: false }),
    );
    expect(output.stderr()).not.toContain('Report mode enabled');
  });

  it('--report with ctx.quiet=true but tracking intent (ULUOPS_PROJECT set) → notice SURVIVES -q', async () => {
    mockClient.runAgent.mockResolvedValue(createAgentResult());
    // The CI shape `--report --project X -q`: the caller expressed tracking
    // intent (here via the suite-default ULUOPS_PROJECT='test-proj'), yet report
    // mode silently wins. The disclosure that makes the asymmetry honest must
    // survive -q in exactly this case — otherwise the run gets neither a tracker
    // record nor a notice.
    await parse(
      'exec',
      'agent',
      '-t',
      './src',
      'wittgenstein-analyst',
      '--report',
    );

    expect(mockClient.runAgent).toHaveBeenCalledWith(
      'wittgenstein-analyst',
      expect.anything(),
      expect.objectContaining({ reportMode: true, trackResults: false }),
    );
    expect(output.stderr()).toContain('Report mode enabled');
    expect(output.stderr()).toContain('tracking disabled');
  });

  it('--report with multiple agents → hard error (exit 1), nothing runs', async () => {
    // Guards the captive-user run #12 regression: a multi-agent --report would
    // skip the phantom-project guard (the report skip fires for any --report)
    // AND still track AND write no report. Must fail closed before any of that.
    mockClient.runAgent.mockResolvedValue(createAgentResult());
    mockedCreateCoreContext.mockReturnValue({
      client: mockClient as unknown as CoreCliContext['client'],
      json: false,
      debug: false,
      quiet: false,
    });
    await expect(
      parse('exec', 'agent', '-t', './src', 'agent-a', 'agent-b', '--report'),
    ).rejects.toThrow('process.exit(1)');
    expect(output.stderr()).toContain('single agent only');
    expect(mockClient.runAgent).not.toHaveBeenCalled();
  });
});

// ── T17: --extended-thinking / --no-extended-thinking (thinking-capability-restore §4.4, OD-16) ──

describe('exec --extended-thinking / --no-extended-thinking', () => {
  const runs: Record<string, string[]> = {
    agent: ['agent', 'code-validator', '-t', '/tmp/t'],
    command: ['command', 'validate', '/tmp/t'],
    workflow: ['workflow', 'ship', '/tmp/t'],
    pipeline: ['pipeline', 'foundations', '/tmp/t'],
    run: ['run', 'code-validator', '/tmp/t'],
  };
  const sentThinking = () =>
    (
      mockedCreateCoreContext.mock.calls.at(-1)![0] as {
        extendedThinking?: boolean;
      }
    ).extendedThinking;

  for (const [sub, args] of Object.entries(runs)) {
    it(`reaches ${sub}: on, off, and unset when neither flag is given`, async () => {
      await parse('exec', '--extended-thinking', ...args).catch(() => {});
      expect(sentThinking()).toBe(true);
      await parse('exec', '--no-extended-thinking', ...args).catch(() => {});
      expect(sentThinking()).toBe(false);
      await parse('exec', ...args).catch(() => {});
      expect(sentThinking()).toBeUndefined();
    });
  }

  it('both flags are relocated ahead of the subcommand, like every inherited exec flag', () => {
    expect(
      reorderInheritedExecOptions([
        'node',
        'ulu',
        'exec',
        'agent',
        'a',
        '-t',
        '.',
        '--no-extended-thinking',
      ]),
    ).toEqual([
      'node',
      'ulu',
      'exec',
      '--no-extended-thinking',
      'agent',
      'a',
      '-t',
      '.',
    ]);
    expect(
      reorderInheritedExecOptions([
        'node',
        'ulu',
        'exec',
        'workflow',
        'ship',
        '.',
        '--extended-thinking',
      ]),
    ).toEqual([
      'node',
      'ulu',
      'exec',
      '--extended-thinking',
      'workflow',
      'ship',
      '.',
    ]);
  });

  it('works after the subcommand too (relocated like the other inherited exec flags)', async () => {
    const argv = reorderInheritedExecOptions([
      'node',
      'ulu',
      'exec',
      'agent',
      'code-validator',
      '-t',
      '/tmp/t',
      '--extended-thinking',
    ]);
    await parse(...argv.slice(2)).catch(() => {});
    expect(sentThinking()).toBe(true);
  });
});

// Core 0.53.0 gates decisionCategory with --threshold-* and keeps the agent's own decision text.
// The marker must follow the category: the old expression (decision === 'PASS' || category ===
// 'positive') showed ✓ for a "PASS" capped to 'conditional'. Control: the first case fails on it.
describe('passMarker', () => {
  it('a PASS capped to conditional by a threshold shows ✗', () => {
    expect(
      passMarker({ decision: 'PASS', decisionCategory: 'conditional' }),
    ).toBe('\u2717');
  });
  it('a PASS capped to negative shows ✗', () => {
    expect(passMarker({ decision: 'PASS', decisionCategory: 'negative' })).toBe(
      '\u2717',
    );
  });
  it('a custom positive verdict shows ✓', () => {
    expect(
      passMarker({ decision: 'POLISHED', decisionCategory: 'positive' }),
    ).toBe('\u2713');
  });
  // core 0.59.0: a run that could not judge decides INVALID, category 'invalid' (CHANGELOG 0.47.0).
  // Control: a marker that passed every category except 'negative' shows \u2713 here.
  it('an INVALID result (category invalid) shows \u2717', () => {
    expect(
      passMarker({ decision: 'INVALID', decisionCategory: 'invalid' }),
    ).toBe('\u2717');
  });
  it('falls back to the decision text only when there is no category', () => {
    expect(passMarker({ decision: 'PASS' })).toBe('\u2713');
    expect(passMarker({ decision: 'FAIL' })).toBe('\u2717');
  });
});

describe('exec --allow-steps', () => {
  const sentAllowSteps = () =>
    (mockedCreateCoreContext.mock.calls.at(-1)![0] as { allowSteps?: boolean })
      .allowSteps;

  it.each([
    ['pipeline', ['pipeline', 'foundations', '/tmp/t']],
    ['run', ['run', 'foundations', '/tmp/t']],
  ])('reaches %s when given, and is unset otherwise', async (_sub, args) => {
    await parse('exec', ...(args as string[]), '--allow-steps').catch(() => {});
    expect(sentAllowSteps()).toBe(true);
    await parse('exec', ...(args as string[])).catch(() => {});
    expect(sentAllowSteps()).toBeUndefined();
  });
});
