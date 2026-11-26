import { type Stats, statSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import type {
  AgentResult,
  DefinitionType,
  ExecutionOptions,
} from '@uluops/core';
import { ARTIFACT_KINDS, type ArtifactKind } from '@uluops/sdk-core/artifacts';
import { type Command, InvalidArgumentError } from 'commander';
import {
  type CoreExecOptions,
  createCoreContext,
  type GlobalOptions,
  handleCoreError,
} from '../context.js';
import {
  formatAgentResult,
  formatDefinitionDetails,
  formatDefinitionList,
  formatExecutionResult,
  repairTarget,
} from '../formatters/core.js';
import { emitJson } from '../formatters/json.js';
import { formatAnalysisRejections } from '../formatters/rejections.js';
import {
  exitWithError,
  parseFloatOption,
  parseIntOption,
  promptInput,
  withSpinner,
} from '../utils.js';

/**
 * Under --json, stdout is the JSON contract, so the analysis-rejection lines also go to stderr:
 * a caller that reads only the decision still sees that the tracker kept the run but not some
 * agents' analysis (perverse-outcome review P2, 2026-11-03). Without --json the formatters print
 * the same lines on stdout.
 */
function rejectionsToStderr(result: {
  analysisRejected?: Parameters<typeof formatAnalysisRejections>[0];
  trackedRun?: Parameters<typeof repairTarget>[0];
}): void {
  for (const line of formatAnalysisRejections(result.analysisRejected, {
    run: repairTarget(result.trackedRun),
  })) {
    console.error(line);
  }
}

type ExecOptions = GlobalOptions &
  CoreExecOptions & { safetyWarnings?: boolean };

/**
 * The run-artifact fields of an execution input (0.48.0, checklist P3-6): `artifactKind` from
 * `--kind`, refused here when the tracker would refuse it, because a kind it refuses is a 400 on
 * the whole save. Core checks too; failing at the flag tells the user before anything runs.
 *
 * @internal Exported for unit testing only.
 */
export function artifactInputFields(options: { kind?: string }): {
  artifactKind?: ArtifactKind;
} {
  if (options.kind === undefined) return {};
  if (!(ARTIFACT_KINDS as readonly string[]).includes(options.kind)) {
    exitWithError(
      `--kind must be one of ${ARTIFACT_KINDS.join(', ')} (got '${options.kind}')`,
    );
  }
  return { artifactKind: options.kind as ArtifactKind };
}

/**
 * `--kind`'s parser: refuses a bad kind while the flags are read, before credentials or the project
 * are resolved, so the user learns of it first (dx-validator, 0.48.0 pre-publish).
 *
 * @internal Exported for unit testing only.
 */
export function parseKindOption(value: string): string {
  if (!(ARTIFACT_KINDS as readonly string[]).includes(value)) {
    throw new InvalidArgumentError(
      `must be one of ${ARTIFACT_KINDS.join(', ')} (got '${value}')`,
    );
  }
  return value;
}

/**
 * Get merged options from the exec parent command and the subcommand
 */
function getMergedOptions(cmd: Command): ExecOptions {
  // Commander nests parent options — walk up to get them.
  // Each opts() returns Record<string, unknown>; we read fields by name
  // rather than blindly asserting the merged shape.
  const parentOpts = cmd.parent?.opts() ?? {};
  const grandParentOpts = cmd.parent?.parent?.opts() ?? {};
  const merged = { ...grandParentOpts, ...parentOpts, ...cmd.opts() };
  return {
    apiKey: typeof merged.apiKey === 'string' ? merged.apiKey : undefined,
    profile: typeof merged.profile === 'string' ? merged.profile : undefined,
    baseUrl: typeof merged.baseUrl === 'string' ? merged.baseUrl : undefined,
    json: typeof merged.json === 'boolean' ? merged.json : undefined,
    debug: typeof merged.debug === 'boolean' ? merged.debug : undefined,
    quiet: typeof merged.quiet === 'boolean' ? merged.quiet : undefined,
    timeout: typeof merged.timeout === 'string' ? merged.timeout : undefined,
    localDefinitions:
      typeof merged.localDefinitions === 'string'
        ? merged.localDefinitions
        : undefined,
    registryUrl:
      typeof merged.registryUrl === 'string' ? merged.registryUrl : undefined,
    project: typeof merged.project === 'string' ? merged.project : undefined,
    tracking:
      typeof merged.tracking === 'boolean' ? merged.tracking : undefined,
    extendedThinking:
      typeof merged.extendedThinking === 'boolean'
        ? merged.extendedThinking
        : undefined,
    allowSteps:
      typeof merged.allowSteps === 'boolean' ? merged.allowSteps : undefined,
    kind: typeof merged.kind === 'string' ? merged.kind : undefined,
    safetyWarnings:
      typeof merged.safetyWarnings === 'boolean'
        ? merged.safetyWarnings
        : undefined,
  } as ExecOptions;
}

/**
 * Guard that the execution target is an existing directory.
 *
 * Agents run with their cwd set to `target`, so a file path or a nonexistent
 * path produces an opaque NOT_ACCESSIBLE error from the agent runtime. Surfacing
 * a clear CLI error before any SDK call is made is the fail-closed pattern used
 * everywhere else in this file.
 *
 * @internal Exported for unit testing only.
 */
/**
 * ✓ when the result passed, ✗ otherwise. The category decides when core supplies one: since core
 * 0.53.0 `--threshold-*` caps `decisionCategory` and keeps the agent's own decision text, so a
 * "PASS" under the threshold is category 'conditional' and must not show ✓. The decision text is
 * the fallback only for a result with no category.
 */
export function passMarker(result: {
  decision: string;
  decisionCategory?: string;
}): string {
  const passed =
    result.decisionCategory !== undefined
      ? result.decisionCategory === 'positive'
      : result.decision === 'PASS';
  return passed ? '\u2713' : '\u2717';
}

/**
 * Exit code 3: a pipeline that ran to completion and whose decision is FAIL.
 *
 * A pipeline's gates are its product, and CI chains (`ulu exec pipeline ship . && deploy`) gate on
 * them. Until core 0.54.0 a gate `abort` threw, and the throw exited 1 through `handleCoreError`;
 * PDL 1.6.0 makes an abort a verdict (its dependents are skipped, the run completes), so without
 * this an aborted ship would exit 0 (Alex 2026-10-27, P4c). 3 keeps the codes apart: 1 usage or
 * execution error, 2 API/runtime, 3 a failed pipeline verdict, 4 a refused execution.
 *
 * Pipelines only. Agents, commands and workflows keep the rule that a verdict is not an exit code
 * (see the multi-agent batch below). WARN and PASS exit 0.
 */
export function exitOnFailedPipeline(result: {
  type: string;
  decision: string;
}): void {
  if (result.type !== 'pipeline' || result.decision !== 'FAIL') return;
  console.error('Pipeline decision: FAIL (exit 3)');
  process.exit(3);
}

export function assertTargetIsDirectoryOrExit(target: string): void {
  const resolved = resolve(target);
  let stat: Stats;
  try {
    stat = statSync(resolved);
  } catch {
    console.error(`Target not found: ${resolved}`);
    process.exit(1);
  }
  if (!stat.isDirectory()) {
    console.error(
      `Target is a file, not a directory: ${resolved}. Agents run with cwd set to the target, which must be a directory.`,
    );
    process.exit(1);
  }
}

/**
 * Confirm the tracker project before an inferred name is used.
 *
 * When tracking is on but no project was specified, the core SDK would fall back
 * to inferring a project name from `basename(resolve(target))` — minting phantom
 * tracker projects named after whatever directory was targeted (`src`, `dist`,
 * the cwd basename). A captive automated caller never agreed to that name and
 * cannot act on a stderr warning, so it silently pollutes the tracker.
 *
 * This surfaces the would-be name and requires consent, reusing the 0.14.0
 * fail-closed pattern (`confirmOrExit`):
 * - At a TTY: prompt with the inferred name; on confirm, pin it onto
 *   `options.project` so the SDK tracks under exactly that and never re-infers;
 *   on decline, cancel cleanly (exit 0).
 * - Non-interactive (no TTY): there is no one to confirm an unintended name, so
 *   fail closed — actionable stderr message + exit 1 — before any execution.
 *
 * Skips entirely when tracking is off, when a project is already resolved
 * (`--project`, `ULUOPS_PROJECT`), when there is no target, or when `skip` is set
 * (e.g. report mode, which disables tracking).
 *
 * @internal Exported for unit testing only.
 */
export async function confirmInferredProjectOrExit(
  options: ExecOptions,
  target: string | undefined,
  skip = false,
): Promise<void> {
  if (skip) return;
  if (options.tracking === false) return;
  if (options.project) return;
  if (process.env.ULUOPS_PROJECT) return;
  if (!target) return;
  const inferred = basename(resolve(target));
  if (!process.stdin.isTTY) {
    console.error(
      `No --project specified; this run would be tracked under the inferred ` +
        `project "${inferred}", but stdin is not an interactive terminal to ` +
        `confirm it.`,
    );
    console.error(
      'Pass --project <name> (or set ULUOPS_PROJECT) to name it explicitly, ' +
        'or --no-tracking to skip submission.',
    );
    process.exit(1);
  }
  const answer = await promptInput(
    `This run will be tracked under inferred project "${inferred}". Proceed? [y/N] `,
  );
  if (answer.toLowerCase() !== 'y' && answer.toLowerCase() !== 'yes') {
    console.log('Cancelled');
    process.exit(0);
  }
  // Confirmed — pin the name so the SDK tracks under exactly this and never
  // performs its own basename inference.
  options.project = inferred;
}

/** Inherited `ulu exec` options that must precede the subcommand. */
const INHERITED_EXEC_FLAGS = [
  '--project',
  '--no-tracking',
  '--local-definitions',
  '--registry-url',
  '--no-safety-warnings',
  '--extended-thinking',
  '--no-extended-thinking',
];

/** Subset of inherited exec flags that take a value (the rest are booleans). */
const VALUE_TAKING_INHERITED_FLAGS = new Set([
  '--project',
  '--local-definitions',
  '--registry-url',
]);

/** exec subcommands — used to locate where inherited options stop being valid. */
const EXEC_SUBCOMMANDS = [
  'run',
  'agent',
  'command',
  'workflow',
  'pipeline',
  'list',
  'describe',
];

/**
 * Options on exec subcommands that consume the following token as a value, so
 * the ordering guard does not mistake a flag-like value for a misplaced option.
 */
const VALUE_TAKING_FLAGS = new Set([
  '-t',
  '--target',
  '-m',
  '--model',
  '-p',
  '--prompt',
  '-o',
  '--output',
  '--max-tokens',
  '--max-steps',
  '--temperature',
  '--exec-timeout',
  '-c',
  '--concurrency',
  '--threshold-pass',
  '--threshold-warn',
  '--features-list',
  '--type',
  '-v',
  '--def-version',
  '--api-key',
  '--profile',
  '--base-url',
  '--timeout',
]);

/**
 * Make inherited `ulu exec` options work whether they appear BEFORE or AFTER
 * the subcommand. They are declared on the `exec` parent, so Commander would
 * otherwise silently drop them when placed after the subcommand — the natural
 * spot, matching `--model` — and fall through to project inference / tracking
 * under the wrong name with no signal (captive-user PRA-FRA/M). Rather than
 * reject that ordering, relocate any inherited option (and its value) found
 * after the subcommand to just before it, so Commander parses it correctly.
 *
 * Deterministic argv scan (parser-independent). A token immediately after a
 * subcommand value-taking option is its value and is left in place, so e.g.
 * `-m "--project"` is not mistaken for a misplaced option. Pure: returns a
 * (possibly) reordered copy of argv; returns the input unchanged if nothing
 * needs moving.
 *
 * @internal Exported for unit testing only.
 */
export function reorderInheritedExecOptions(
  argv: string[] = process.argv,
): string[] {
  const execIdx = argv.findIndex((a) => a === 'exec' || a === 'x');
  if (execIdx === -1) return argv;
  let subIdx = -1;
  for (let i = execIdx + 1; i < argv.length; i++) {
    if (EXEC_SUBCOMMANDS.includes(argv[i]!)) {
      subIdx = i;
      break;
    }
  }
  if (subIdx === -1) return argv;

  const moved: string[] = [];
  const tail: string[] = [];
  for (let i = subIdx + 1; i < argv.length; i++) {
    // A token right after a subcommand value-taking option is its value.
    if (VALUE_TAKING_FLAGS.has(argv[i - 1]!)) {
      tail.push(argv[i]!);
      continue;
    }
    const tok = argv[i]!;
    const flag = tok.includes('=') ? tok.slice(0, tok.indexOf('=')) : tok;
    if (INHERITED_EXEC_FLAGS.includes(flag)) {
      moved.push(tok);
      // Pull the value too for space-separated value-taking inherited flags.
      if (
        VALUE_TAKING_INHERITED_FLAGS.has(flag) &&
        !tok.includes('=') &&
        i + 1 < argv.length
      ) {
        moved.push(argv[i + 1]!);
        i++;
      }
      continue;
    }
    tail.push(tok);
  }
  if (moved.length === 0) return argv;
  return [...argv.slice(0, subIdx), ...moved, argv[subIdx]!, ...tail];
}

/**
 * Fail closed on the `--version` shadow trap.
 *
 * Commander's program-level -V/--version is an "immediate" option: encountered
 * anywhere in argv it prints the CLI version and exits 0 — BEFORE any subcommand
 * action or preAction hook runs, so this must scan raw argv before
 * program.parse() — like reorderInheritedExecOptions, not a preAction hook).
 *
 * `exec describe` resolves a definition version via --def-version precisely
 * because a bare --version would be shadowed. A captive CI script that hardcoded
 * `exec describe <name> --version <v>` therefore silently prints the CLI version
 * and exits 0 instead of resolving the definition — silent wrong output for a
 * write-once caller. We cannot remove the global flag without breaking
 * `ulu --version`, so we detect the shadowed misuse here and error with a pointer
 * to --def-version. Bare `ulu --version` / `ulu -V` (no `exec describe`) is
 * untouched, and the `name@version` suffix form remains the shadow-proof path.
 */
export function guardShadowedVersionFlag(argv: string[] = process.argv): void {
  const execIdx = argv.findIndex((a) => a === 'exec' || a === 'x');
  if (execIdx === -1) return;
  // `describe` is the only exec subcommand that defines --def-version today.
  const describeIdx = argv.indexOf('describe', execIdx + 1);
  if (describeIdx === -1) return;
  const versionIdx = argv.findIndex(
    (a, i) =>
      i > describeIdx && (a === '--version' || a.startsWith('--version=')),
  );
  if (versionIdx === -1) return;
  const tok = argv[versionIdx]!;
  const eq = tok.indexOf('=');
  const value = eq !== -1 ? tok.slice(eq + 1) : (argv[versionIdx + 1] ?? '');
  const suggestion =
    value && !value.startsWith('-') ? ` ${value}` : ' <version>';
  console.error(
    `'--version' is the global CLI version flag and is shadowed here — ` +
      '`ulu exec describe` takes the definition version via --def-version ' +
      '(or the <name>@<version> suffix), not --version.',
  );
  console.error(
    `  Did you mean:  ulu exec describe <name> --def-version${suggestion}`,
  );
  process.exit(2);
}

/**
 * Help text shown on every exec subcommand so users discover options that
 * Commander would otherwise hide because they're declared on the parent
 * `exec` command. Without this, `ulu exec agent --help` looks like agents
 * cannot be tracked or scoped to a project, which is the opposite of true.
 */
const EXEC_INHERITED_HELP = `
Inherited options (from \`ulu exec\`, work before OR after the subcommand):
  --local-definitions <dir>  Local YAML definitions directory
  --registry-url <url>       Override registry URL
  --project <name>           Project name for result tracking
  --no-tracking              Do not save the run to the tracker
  --no-safety-warnings       Suppress risk warnings and runtime advisories

Inherited global options (see \`ulu --help\`):
  --api-key, --profile, --base-url, --timeout, --json, --debug, -q/--quiet

Cost line (under Token Usage):
  Cost: $<total> (billed)     the provider's own bill (OpenRouter reports one per request)
  Cost: $<total> (estimated)  tokens priced at the registry catalog's rates
  Cost: $<total> (mixed)      some agents billed, some estimated, added together
  Estimated cost: $<n>        printed when the catalog estimate differs from the total
  Cost: unknown               a model had no price, or an agent failed after spending
                              (a failed run also shows Completeness above)
  Cost is shown locally only; it is not sent to the Tracker.
`;

/** Read a string option from Commander's untyped opts record. */
function optString(
  opts: Record<string, unknown>,
  key: string,
): string | undefined {
  const v = opts[key];
  return typeof v === 'string' ? v : undefined;
}

/**
 * Build ExecutionOptions from CLI flags
 */
function buildExecOptions(
  opts: Record<string, unknown>,
): ExecutionOptions | undefined {
  const execOpts: ExecutionOptions = {};
  let hasOptions = false;

  const model = optString(opts, 'model');
  if (model) {
    execOpts.model = model;
    hasOptions = true;
  }
  const maxTokens = optString(opts, 'maxTokens');
  if (maxTokens) {
    execOpts.maxTokens = parseIntOption(maxTokens, '--max-tokens');
    hasOptions = true;
  }
  if (opts.thresholdPass !== undefined) {
    execOpts.thresholds = {
      ...execOpts.thresholds,
      pass: Number(opts.thresholdPass),
    };
    hasOptions = true;
  }
  if (opts.thresholdWarn !== undefined) {
    execOpts.thresholds = {
      ...execOpts.thresholds,
      warn: Number(opts.thresholdWarn),
    };
    hasOptions = true;
  }
  const project = optString(opts, 'project');
  if (project) {
    execOpts.project = project;
    hasOptions = true;
  }
  if (opts.tracking === false) {
    execOpts.trackResults = false;
    hasOptions = true;
  }
  const temperature = optString(opts, 'temperature');
  if (temperature !== undefined) {
    execOpts.temperature = parseFloatOption(temperature, '--temperature');
    hasOptions = true;
  }
  const maxSteps = optString(opts, 'maxSteps');
  if (maxSteps) {
    execOpts.maxSteps = parseIntOption(maxSteps, '--max-steps');
    hasOptions = true;
  }
  const execTimeout = optString(opts, 'execTimeout');
  if (execTimeout) {
    execOpts.timeoutMs = parseIntOption(execTimeout, '--exec-timeout');
    hasOptions = true;
  }
  // Caller-pinned integrity hashes — verified fail-closed in core's resolve().
  const expectedHash = optString(opts, 'hash');
  if (expectedHash) {
    execOpts.expectedHash = expectedHash;
    hasOptions = true;
  }
  const expectedPromptHash = optString(opts, 'promptHash');
  if (expectedPromptHash) {
    execOpts.expectedPromptHash = expectedPromptHash;
    hasOptions = true;
  }

  return hasOptions ? execOpts : undefined;
}

/**
 * Build integrity-pin options from --hash/--prompt-hash flags for the
 * command/workflow/pipeline/run entrypoints (core ≥0.32.0 accepts pins on
 * every execution surface). Returns undefined when unpinned so the resolve
 * path stays exactly as before.
 */
function toPinOptions(
  opts: Record<string, unknown>,
): { expectedHash?: string; expectedPromptHash?: string } | undefined {
  const expectedHash = optString(opts, 'hash');
  const expectedPromptHash = optString(opts, 'promptHash');
  if (!expectedHash && !expectedPromptHash) return undefined;
  return {
    ...(expectedHash ? { expectedHash } : {}),
    ...(expectedPromptHash ? { expectedPromptHash } : {}),
  };
}

/**
 * Steering directive prepended to the operator prompt when `--report` is set.
 *
 * Announces report mode to the agent and asks it to compose a publication-quality
 * artifact in the form appropriate to its cognitive lens. The directive is
 * lens-agnostic by design — it does not specify sections, headings, or length.
 *
 * The `\`\`\`json analysis` fence marker is contract-bound to the regex in
 * `@uluops/core`'s AnalysisSummaryExtractor.parseAnalysisBlock, which prefers
 * the discriminated form over plain ```json so that illustrative `\`\`\`json`
 * blocks in the prose body cannot accidentally claim the canonical match.
 *
 * @internal Exported for unit testing only.
 */
export const REPORT_MODE_DIRECTIVE = `[Report mode]
This invocation is producing a human-readable report alongside the standard
structured findings. Compose your output as a publication-quality artifact in
the form appropriate to your cognitive lens — prose, narrative, structured
sections, dialectical passages, or whatever shape best conveys your analysis
to a human reader.

The structured JSON block your output contract requires must still be present
(it is consumed by the tracker and by downstream parsers). Emit it ONCE, at
the end of the report, using the fence marker \`\`\`json analysis (with the
word "analysis" after \`json\`, separated by a single space) so that any
illustrative \`\`\`json examples appearing earlier in the prose are not
mistaken for the canonical block. Everything before the \`\`\`json analysis
fence is the report itself; everything inside it is the structured payload.

Length should be governed by the substance of what you have to say, not by a
target. Brief is fine if the analysis is brief; long is fine if the analysis
is long.`;

/**
 * If --report is set, prepend the report-mode directive to the operator prompt.
 * Otherwise, return the prompt unchanged.
 *
 * Composition rule: the directive goes first so it frames whatever the operator
 * said. Operators may want to add their own lens-specific guidance ("focus on
 * type safety"); the report-mode signal must reach the agent regardless.
 *
 * @internal Exported for unit testing only.
 */
export function applyReportModeDirective(
  prompt: string | undefined,
  reportRequested: boolean,
): string | undefined {
  if (!reportRequested) return prompt;
  if (!prompt) return REPORT_MODE_DIRECTIVE;
  return `${REPORT_MODE_DIRECTIVE}\n\n${prompt}`;
}

/**
 * Resolve the report output path from CLI flags.
 *
 * Precedence:
 *   1. `-o, --output <path>` (explicit override)
 *   2. `--report <path>` (the optional positional argument on --report)
 *   3. cwd default: ./<agent-name>-report-<YYYYMMDDTHHmmss>.md
 *
 * @returns The resolved absolute report path, or null when --report is not set.
 *
 * @internal Exported for unit testing only.
 */
export function resolveReportPath(
  result: AgentResult,
  opts: Record<string, unknown>,
): string | null {
  if (opts.report === undefined) return null;

  // Explicit -o/--output wins.
  if (typeof opts.output === 'string' && opts.output.length > 0) {
    return resolve(opts.output);
  }

  // --report <path> — Commander gives the string here.
  if (typeof opts.report === 'string' && opts.report.length > 0) {
    return resolve(opts.report);
  }

  // --report with no argument — derive a cwd-relative default.
  // ISO 8601 basic format: YYYYMMDDTHHmmss (no separators except T).
  const ts = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, '');
  const safeName = result.name.replace(/[^a-zA-Z0-9_.-]/g, '_');
  return resolve(process.cwd(), `${safeName}-report-${ts}.md`);
}

/**
 * Write agent report and/or features list files if CLI flags are set.
 */
async function writeReportFiles(
  result: AgentResult,
  opts: Record<string, unknown>,
): Promise<void> {
  const reportPath = resolveReportPath(result, opts);
  if (reportPath) {
    if (result.rawOutput) {
      await mkdir(dirname(reportPath), { recursive: true });
      await writeFile(reportPath, result.rawOutput, 'utf-8');
      console.log(`Report written to ${reportPath}`);
    } else {
      console.log(
        'No raw output available to write (agent may have hit step limit)',
      );
    }
  }

  const featuresList = optString(opts, 'featuresList');
  if (featuresList) {
    const featuresPath = resolve(featuresList);
    const features = {
      agent: result.name,
      version: result.version,
      decision: result.decision,
      score:
        result.agentType === 'validator'
          ? (result as { score: number }).score
          : undefined,
      maxScore:
        result.agentType === 'validator'
          ? (result as { maxScore: number }).maxScore
          : undefined,
      recommendations: result.recommendations,
      metrics: {
        durationMs: result.durationMs,
        model: result.metrics.model,
        inputTokens: result.metrics.inputTokens,
        outputTokens: result.metrics.outputTokens,
        totalEffectiveTokens: result.metrics.totalEffectiveTokens,
      },
    };
    await mkdir(dirname(featuresPath), { recursive: true });
    await writeFile(featuresPath, JSON.stringify(features, null, 2), 'utf-8');
    console.log(`Features list written to ${featuresPath}`);
  }
}

/**
 * Register exec commands for core SDK execution
 */
export function registerExecCommands(program: Command): void {
  const exec = program
    .command('exec')
    .alias('x')
    .description('Execute agents, commands, workflows, and pipelines')
    .option('--local-definitions <dir>', 'Local YAML definitions directory')
    .option('--registry-url <url>', 'Override registry URL')
    .option('--project <name>', 'Project name for result tracking')
    .option('--no-tracking', 'Do not save the run to the tracker')
    .option(
      '--kind <kind>',
      `What the target is, recorded with the run (${ARTIFACT_KINDS.join(', ')}). Each review agent declares the target as its artifact, hashed when it starts`,
      parseKindOption,
    )
    .option(
      '--no-safety-warnings',
      'Suppress risk warnings and runtime advisories',
    )
    .option(
      '--extended-thinking',
      'Turn extended thinking ON for this run (billed as output; OpenAI, Google, OpenRouter — not direct Anthropic yet)',
    )
    .option(
      '--no-extended-thinking',
      'Turn extended thinking OFF for this run, overriding ULUOPS_EXTENDED_THINKING',
    )
    .addHelpText(
      'after',
      `
Examples:
  $ ulu exec agent code-validator -t ./src
  $ ulu exec --project my-project agent code-validator -t ./src --model sonnet
  $ ulu exec agent wittgenstein-analyst -t ./docs --report               # cwd default path
  $ ulu exec agent wittgenstein-analyst -t ./docs --report -o ~/report.md
  $ ulu exec workflow ship ./src
  $ ulu exec pipeline foundations ./src
  $ ulu exec describe code-validator
`,
    );

  // Inherited exec options placed after the subcommand are relocated ahead of
  // it before parse (reorderInheritedExecOptions in cli.ts), so they work at
  // the tail just like `--model` — no ordering footgun.

  // ── exec run ────────────────────────────────────────────────────────────

  exec
    .command('run <name> <target>')
    .description(
      'Execute a definition by name against a target path (auto-detects type)',
    )
    .addHelpText('after', EXEC_INHERITED_HELP)
    .option(
      '-m, --model <model>',
      'Model override for all agents (alias, tier, or provider:modelId)',
    )
    .option(
      '-p, --prompt <text>',
      'Operator directive or context for the agent',
    )
    .option(
      '--hash <sha256:...>',
      'Optional. Pin the expected YAML hash (from a trusted channel). Verifies the ' +
        'resolved definition source + config before executing and refuses on mismatch (exit 4).',
    )
    .option(
      '--prompt-hash <sha256:...>',
      'Optional. Pin the expected rendered-prompt hash. Only meaningful when the name ' +
        'resolves to an agent/command — workflows/pipelines have no rendered prompt, so ' +
        'supplying it for one is refused as "unavailable" (exit 4).',
    )
    .option(
      '--allow-steps',
      "Run the pipeline's stage steps (shell commands from its definition) on this host for this run. " +
        'Off by default; pipelines whose conditions read step output are refused without it.',
    )
    .action(
      async (
        name: string,
        target: string,
        cmdOpts: Record<string, unknown>,
        cmd: Command,
      ) => {
        const options = getMergedOptions(cmd);
        assertTargetIsDirectoryOrExit(target);
        await confirmInferredProjectOrExit(
          options,
          target,
          cmdOpts.report !== undefined,
        );
        const modelOverride = optString(cmdOpts, 'model');
        const prompt = optString(cmdOpts, 'prompt');
        const ctx = createCoreContext(options, modelOverride);

        let result: Awaited<ReturnType<typeof ctx.client.run>> | undefined;
        try {
          result = await withSpinner(
            ctx,
            {
              start: `Executing ${name} against ${target}...`,
              success: `Execution complete`,
              failure: `Execution failed`,
            },
            () =>
              ctx.client.run(
                name,
                { target, prompt, ...artifactInputFields(options) },
                toPinOptions(cmdOpts),
              ),
          );

          if (ctx.json) {
            emitJson(ctx, result, 'exec.run');
            rejectionsToStderr(result);
          } else if (result.type === 'agent') {
            console.log(formatAgentResult(result, { verbose: ctx.debug }));
          } else {
            console.log(formatExecutionResult(result));
          }
        } catch (error) {
          handleCoreError(error, ctx);
        }
        // After the try: handleCoreError never returns, and an exit inside the try would be caught.
        if (result) exitOnFailedPipeline(result);
      },
    );

  // ── exec agent ──────────────────────────────────────────────────────────

  exec
    .command('agent <names...>')
    .description(
      'Execute one or more agent definitions (runs in parallel when multiple)',
    )
    .addHelpText('after', EXEC_INHERITED_HELP)
    .requiredOption('-t, --target <path>', 'Target directory to analyze')
    .option(
      '-m, --model <model>',
      'Model override (alias, tier, or provider:modelId)',
    )
    .option(
      '-c, --concurrency <n>',
      'Max concurrent agents for parallel execution (default: 5)',
    )
    .option('--max-tokens <n>', 'Maximum response tokens')
    .option('--max-steps <n>', 'Maximum tool loop iterations (default: 50)')
    .option('--temperature <n>', 'Generation temperature 0-1 (default: 0)')
    .option(
      '--exec-timeout <ms>',
      'Execution timeout in ms for this run. Overrides the --timeout ceiling: ' +
        'in exec, --timeout sets the default execution timeout (600s/10min); for ' +
        'ops/registry commands --timeout is the 30s HTTP timeout instead. ' +
        'Precedence: --exec-timeout > definition default > --timeout (default 600s/10min).',
    )
    .option('--threshold-pass <n>', 'Pass threshold score (agents)')
    .option('--threshold-warn <n>', 'Warning threshold score (agents)')
    .option(
      '--hash <sha256:...>',
      'Optional. Pin the expected YAML hash (from a trusted channel). When given, ' +
        'verifies the resolved definition source + config before executing and refuses ' +
        'on mismatch (exit 4). For a workflow/pipeline the YAML pin alone fully covers execution.',
    )
    .option(
      '--prompt-hash <sha256:...>',
      'Optional. Pin the expected rendered-prompt hash. Pair with --hash for full ' +
        'agent/command executed-prompt integrity. Omit for workflow/pipeline — they ' +
        'have no rendered prompt, so supplying it is refused as "unavailable" (exit 4).',
    )
    .option(
      '--report [path]',
      'Write a human-readable report to file (single agent only). ' +
        'Disables tracker submission (implies --no-tracking): report mode turns ' +
        'off the structured-output enforcement that tracking requires, so a ' +
        '--report run produces no tracker record even if --project is set. ' +
        'If no path is given, defaults to ./<agent-name>-report-<timestamp>.md in cwd. ' +
        'Use -o/--output to override the destination explicitly.',
    )
    .option(
      '-o, --output <path>',
      'Explicit output path for --report (overrides the --report argument and the default).',
    )
    .option(
      '--features-list <path>',
      'Write structured features/recommendations to file (single agent only)',
    )
    .option(
      '-p, --prompt <text>',
      'Operator directive or context for the agent',
    )
    .action(
      async (
        names: string[],
        cmdOpts: Record<string, unknown>,
        cmd: Command,
      ) => {
        const options = getMergedOptions(cmd);
        const target: string = cmd.opts().target;
        const agentNames: string[] = names.filter(Boolean);

        assertTargetIsDirectoryOrExit(target);

        // --report is single-agent only. In a multi-agent run the report-mode
        // no-tracking coupling and the report-file write live only in the
        // single-agent branch below — but the report skip passed to
        // confirmInferredProjectOrExit fires for ANY --report. So a multi-agent
        // --report would skip the phantom-project guard, still track under an
        // inferred project, and write no report — silently, exit 0. Fail closed.
        // (For multi-phase reports, use `exec workflow|pipeline --report` once
        // consolidated-report mode ships.)
        if (cmdOpts.report !== undefined && agentNames.length > 1) {
          console.error(
            `--report supports a single agent only — you passed ${agentNames.length} ` +
              `(${agentNames.join(', ')}).\n` +
              '  Run one agent with --report, or omit --report for a multi-agent run.',
          );
          process.exit(1);
        }

        await confirmInferredProjectOrExit(
          options,
          target,
          cmdOpts.report !== undefined,
        );
        const ctx = createCoreContext(options);
        const execOpts = buildExecOptions({ ...cmdOpts, ...options });
        const prompt = optString(cmdOpts, 'prompt');

        // Single agent — show elapsed time during execution
        if (agentNames.length === 1) {
          const agentName = agentNames[0]!;
          // Report-mode prompt augmentation: gated INSIDE the single-agent branch
          // so it cannot leak into the multi-agent path (which neither writes a
          // report file nor benefits from the directive).
          const reportRequested = cmdOpts.report !== undefined;
          const effectivePrompt = applyReportModeDirective(
            prompt,
            reportRequested,
          );
          // Report mode disables tracking — this is asymmetric precedence, not a
          // symmetric mutual-exclusion guard: report mode signals the executor to
          // disable structured-output enforcement, which tracker submission
          // requires, so --report silently wins and forces no-tracking (no hard
          // error even if --project is also passed).
          let effectiveExecOpts: ExecutionOptions | undefined = execOpts;
          if (reportRequested) {
            effectiveExecOpts = {
              ...(effectiveExecOpts ?? {}),
              reportMode: true,
              trackResults: false,
            };
            // The disclosure that makes the asymmetry honest must survive -q in
            // exactly the case where it matters most: the CI shape
            // `--report --project X -q`, where the caller expressed tracking
            // intent (explicit --project or ULUOPS_PROJECT) yet report silently
            // wins. Otherwise it gets neither a tracker record nor a notice.
            const trackingIntent =
              Boolean(options.project) || Boolean(process.env.ULUOPS_PROJECT);
            if (!ctx.quiet || trackingIntent) {
              console.error(
                'Report mode enabled — tracking disabled. ' +
                  'For tracker submission, run without --report.',
              );
            }
          }
          try {
            // Pre-execution safety check — show warning for flagged definitions
            const safetyWarnings = (options as ExecOptions).safetyWarnings;
            if (!ctx.quiet && !ctx.json && safetyWarnings !== false) {
              try {
                const details = await ctx.client.describe(agentName);
                if (details.riskProfile) {
                  const profile = details.riskProfile;
                  const sync = profile.sync as
                    | Record<string, unknown>
                    | undefined;
                  const signals = sync?.signals as
                    | Array<Record<string, unknown>>
                    | undefined;
                  const level = profile.aggregateRiskLevel as string;
                  // A failed sync scan carries aggregateRiskLevel 'none' as a
                  // sentinel \u2014 silence here would read as "clean" (perverse-
                  // outcome finding P6). Surface the incomplete scan instead.
                  // (core types riskProfile as an opaque Record; canonical
                  // predicate is isVerdictTrustworthy in @uluops/registry-sdk.)
                  const scanStatus = profile.scanStatus as string | undefined;
                  const deep = profile.deep as
                    | Record<string, unknown>
                    | null
                    | undefined;
                  if (scanStatus === 'failed') {
                    const reason = profile.scanFailedReason as
                      | string
                      | undefined;
                    console.error(
                      `\n  \u26A0\uFE0F  Safety scan incomplete${reason ? ` (${reason})` : ''} \u2014 could not determine; absence of signals is not a clean verdict.\n`,
                    );
                  } else if (
                    signals?.length &&
                    (level === 'medium' || level === 'high')
                  ) {
                    const firstSignal = signals[0]!;
                    console.error(
                      `\n  \u26A0\uFE0F  Risk signal: ${firstSignal.title as string}\n`,
                    );
                  } else if (deep?.status === 'error') {
                    // Deep analysis errored \u2014 the aggregate stays at the sync
                    // level, so a sync-clean definition would otherwise read
                    // as clean here (deep-error laundering, registry-api
                    // 06afd6ad). deep: null (pending/skipped) is NOT flagged;
                    // an actual sync risk signal outranks this advisory.
                    console.error(
                      `\n  \u26A0\uFE0F  Deep safety analysis failed \u2014 verdict is sync-only; absence of deep findings is not a clean verdict.\n`,
                    );
                  }

                  // Runtime advisory: shell-capable agent targeting sensitive paths (R6)
                  const caps = sync?.capabilities as
                    | Record<string, unknown>
                    | undefined;
                  const tools = caps?.tools as string[] | undefined;
                  const hasShell = tools?.some((t: string) =>
                    /^bash$/i.test(t),
                  );
                  if (hasShell) {
                    const resolvedTarget = resolve(target);
                    const sensitivePatterns = [
                      /[/\\]\.ssh\b/,
                      /[/\\]\.aws\b/,
                      /[/\\]\.gnupg\b/,
                      /[/\\]\.kube\b/,
                      /[/\\]\.docker\b/,
                      /^\/etc\b/,
                      /[/\\]\.env\b/,
                    ];
                    const isSensitive = sensitivePatterns.some((p) =>
                      p.test(resolvedTarget),
                    );
                    if (isSensitive) {
                      console.error(
                        `  \u{1F6E1}\uFE0F  Advisory: shell-capable agent targeting sensitive path (${target})\n`,
                      );
                    }
                  }
                }
              } catch (safetyError) {
                // Non-fatal — proceed with execution even if describe fails. But the safety
                // check the operator asked for did not run; silence here would read as "clean"
                // (same principle as scanStatus==='failed' above).
                const msg =
                  safetyError instanceof Error
                    ? safetyError.message
                    : String(safetyError);
                console.error(
                  `\n  ⚠️  Safety pre-check unavailable (${msg}) — could not verify; proceeding without a safety verdict.\n`,
                );
              }
            }

            const startTime = Date.now();
            let timer: ReturnType<typeof setInterval> | undefined;
            // Update spinner with elapsed time every 5s (long-running feedback)
            if (!ctx.quiet && !ctx.json) {
              timer = setInterval(() => {
                const elapsed = Math.round((Date.now() - startTime) / 1000);
                process.stderr.write(
                  `\r\x1b[K- Running ${agentName}... ${elapsed}s`,
                );
              }, 5000);
            }
            const result = await withSpinner(
              ctx,
              {
                start: `Running ${agentName}...`,
                success: `Agent execution complete`,
                failure: `Agent execution failed`,
              },
              () =>
                ctx.client.runAgent(
                  agentName,
                  {
                    target,
                    prompt: effectivePrompt,
                    ...artifactInputFields(options),
                  },
                  effectiveExecOpts,
                ),
            ).finally(() => {
              if (timer) clearInterval(timer);
            });

            if (ctx.json) {
              emitJson(ctx, result, 'exec.agent');
              rejectionsToStderr(result);
            } else {
              console.log(formatAgentResult(result, { verbose: ctx.debug }));
            }

            try {
              await writeReportFiles(result, cmdOpts);
            } catch (writeError) {
              const msg =
                writeError instanceof Error
                  ? writeError.message
                  : String(writeError);
              console.error(`\nWarning: Failed to write report files: ${msg}`);
            }
          } catch (error) {
            handleCoreError(error, ctx);
          }
          return;
        }

        // Multiple agents — run with concurrency limit
        const concurrencyOpt = optString(cmdOpts, 'concurrency');
        const maxConcurrency = concurrencyOpt
          ? parseIntOption(concurrencyOpt, '--concurrency')
          : 5;
        console.log(
          `Running ${agentNames.length} agents (concurrency: ${maxConcurrency}) against ${target}...\n`,
        );

        // Concurrency-limited execution pool
        const tasks = agentNames.map(
          (name) => () =>
            ctx.client
              .runAgent(
                name,
                { target, prompt, ...artifactInputFields(options) },
                execOpts,
              )
              .then((result) => {
                if (!ctx.json) {
                  const marker = passMarker(result);
                  const score = result.score != null ? ` ${result.score}` : '';
                  console.log(
                    `  ${marker} ${name}: ${result.decision}${score}`,
                  );
                }
                return { name, result };
              }),
        );
        const results: PromiseSettledResult<{
          name: string;
          result: AgentResult;
        }>[] = [];
        for (let i = 0; i < tasks.length; i += maxConcurrency) {
          const batch = tasks.slice(i, i + maxConcurrency).map((fn) => fn());
          const batchResults = await Promise.allSettled(batch);
          results.push(...batchResults);
        }

        const succeeded: AgentResult[] = [];
        const failed: { name: string; error: string }[] = [];

        for (let i = 0; i < results.length; i++) {
          const outcome = results[i]!;
          if (outcome.status === 'fulfilled') {
            succeeded.push(outcome.value.result);
          } else if (outcome.status === 'rejected') {
            const reason: unknown = outcome.reason;
            failed.push({
              name: agentNames[i] ?? 'unknown',
              error: reason instanceof Error ? reason.message : String(reason),
            });
          }
        }

        if (ctx.json) {
          emitJson(ctx, { succeeded, failed }, 'exec.agentBatch');
          for (const r of succeeded) rejectionsToStderr(r);
        } else {
          for (const result of succeeded) {
            console.log('─'.repeat(60));
            console.log(formatAgentResult(result, { verbose: ctx.debug }));
            console.log('');
          }

          if (failed.length > 0) {
            console.log('─'.repeat(60));
            console.log('Failed:');
            for (const f of failed) {
              console.log(`  ${f.name}: ${f.error}`);
            }
          }

          // Summary — average over scored agents only; scoreless (generator/executor)
          // agents are excluded, not folded in as 0.
          console.log('─'.repeat(60));
          const scored = succeeded.filter((r) => r.score != null);
          const avgScore =
            scored.length > 0
              ? (
                  scored.reduce((sum, r) => sum + (r.score as number), 0) /
                  scored.length
                ).toFixed(1)
              : '-';
          console.log(
            `\n${succeeded.length}/${agentNames.length} agents completed | Average score: ${avgScore}`,
          );
        }

        // An agent that failed to EXECUTE fails the batch, as it fails a single-agent run
        // (handleCoreError, exit 1). Without this the batch exited 0 with "0/N agents completed",
        // and `ulu exec agent a b && deploy` went green with nothing run. A FAIL verdict is not
        // an execution failure and does not change the exit code (it never did for one agent).
        if (failed.length > 0) {
          process.exit(1);
        }
      },
    );

  // ── exec command ────────────────────────────────────────────────────────

  exec
    .command('command <name> <target>')
    .addHelpText('after', EXEC_INHERITED_HELP)
    .description('Execute a saved command configuration')
    .option(
      '-m, --model <model>',
      'Model override (overrides command definition default)',
    )
    .option(
      '-p, --prompt <text>',
      'Operator directive or context for the agent',
    )
    .option(
      '--hash <sha256:...>',
      'Optional. Pin the expected YAML hash (from a trusted channel). When given, ' +
        'verifies the resolved definition source + config before executing and refuses ' +
        'on mismatch (exit 4). Recommended for CI, especially with bash enabled.',
    )
    .option(
      '--prompt-hash <sha256:...>',
      'Optional. Pin the expected rendered-prompt hash. Pair with --hash for full ' +
        'executed-prompt integrity.',
    )
    .action(
      async (
        name: string,
        target: string,
        cmdOpts: Record<string, unknown>,
        cmd: Command,
      ) => {
        const options = getMergedOptions(cmd);
        assertTargetIsDirectoryOrExit(target);
        await confirmInferredProjectOrExit(
          options,
          target,
          cmdOpts.report !== undefined,
        );
        const ctx = createCoreContext(options);
        const modelOverride = optString(cmdOpts, 'model');
        const prompt = optString(cmdOpts, 'prompt');

        try {
          // Model override and integrity pins share runCommand's overrides bag.
          const pins = toPinOptions(cmdOpts);
          const overrides =
            modelOverride || pins
              ? { ...(modelOverride ? { model: modelOverride } : {}), ...pins }
              : undefined;
          const result = await withSpinner(
            ctx,
            {
              start: `Running command ${name} against ${target}...`,
              success: `Command execution complete`,
              failure: `Command execution failed`,
            },
            () =>
              ctx.client.runCommand(
                name,
                { target, prompt, ...artifactInputFields(options) },
                overrides,
              ),
          );

          if (ctx.json) {
            emitJson(ctx, result, 'exec.command');
            rejectionsToStderr(result);
          } else {
            console.log(formatExecutionResult(result));
          }
        } catch (error) {
          handleCoreError(error, ctx);
        }
      },
    );

  // ── exec workflow ───────────────────────────────────────────────────────

  exec
    .command('workflow <name> <target>')
    .addHelpText('after', EXEC_INHERITED_HELP)
    .description('Execute a multi-phase workflow')
    .option(
      '-m, --model <model>',
      'Model override for all phases (alias, tier, or provider:modelId)',
    )
    .option(
      '-p, --prompt <text>',
      'Operator directive or context for the agent',
    )
    .option(
      '--hash <sha256:...>',
      'Optional. Pin the expected YAML hash (from a trusted channel). Verifies the ' +
        'resolved definition before executing and refuses on mismatch (exit 4). ' +
        'For a workflow the YAML pin alone fully covers execution — phase refs are ' +
        'resolved downstream and are not individually pinned.',
    )
    .action(
      async (
        name: string,
        target: string,
        cmdOpts: Record<string, unknown>,
        cmd: Command,
      ) => {
        const options = getMergedOptions(cmd);
        assertTargetIsDirectoryOrExit(target);
        await confirmInferredProjectOrExit(
          options,
          target,
          cmdOpts.report !== undefined,
        );
        const modelOverride = optString(cmdOpts, 'model');
        const prompt = optString(cmdOpts, 'prompt');
        const ctx = createCoreContext(options, modelOverride);

        try {
          const result = await withSpinner(
            ctx,
            {
              start: `Running workflow ${name} against ${target}...`,
              success: `Workflow execution complete`,
              failure: `Workflow execution failed`,
            },
            () =>
              ctx.client.runWorkflow(
                name,
                { target, prompt, ...artifactInputFields(options) },
                toPinOptions(cmdOpts),
              ),
          );

          if (ctx.json) {
            emitJson(ctx, result, 'exec.workflow');
            rejectionsToStderr(result);
          } else {
            console.log(formatExecutionResult(result));
          }
        } catch (error) {
          handleCoreError(error, ctx);
        }
      },
    );

  // ── exec pipeline ──────────────────────────────────────────────────────

  exec
    .command('pipeline <name> <target>')
    .addHelpText('after', EXEC_INHERITED_HELP)
    .description('Execute a multi-stage pipeline')
    .option(
      '-m, --model <model>',
      'Model override for all stages (alias, tier, or provider:modelId)',
    )
    .option(
      '-p, --prompt <text>',
      'Operator directive or context for the agent',
    )
    .option(
      '--hash <sha256:...>',
      'Optional. Pin the expected YAML hash (from a trusted channel). Verifies the ' +
        'resolved definition before executing and refuses on mismatch (exit 4). ' +
        'For a pipeline the YAML pin alone fully covers execution — stage refs are ' +
        'resolved downstream and are not individually pinned.',
    )
    .option(
      '--allow-steps',
      "Run the pipeline's stage steps (shell commands from its definition) on this host for this run. " +
        'Off by default; pipelines whose conditions read step output are refused without it.',
    )
    .action(
      async (
        name: string,
        target: string,
        cmdOpts: Record<string, unknown>,
        cmd: Command,
      ) => {
        const options = getMergedOptions(cmd);
        assertTargetIsDirectoryOrExit(target);
        await confirmInferredProjectOrExit(
          options,
          target,
          cmdOpts.report !== undefined,
        );
        const modelOverride = optString(cmdOpts, 'model');
        const prompt = optString(cmdOpts, 'prompt');
        const ctx = createCoreContext(options, modelOverride);

        let result:
          | Awaited<ReturnType<typeof ctx.client.runPipeline>>
          | undefined;
        try {
          result = await withSpinner(
            ctx,
            {
              start: `Running pipeline ${name} against ${target}...`,
              success: `Pipeline execution complete`,
              failure: `Pipeline execution failed`,
            },
            () =>
              ctx.client.runPipeline(
                name,
                { target, prompt, ...artifactInputFields(options) },
                toPinOptions(cmdOpts),
              ),
          );

          if (ctx.json) {
            emitJson(ctx, result, 'exec.pipeline');
            rejectionsToStderr(result);
          } else {
            console.log(formatExecutionResult(result));
          }
        } catch (error) {
          handleCoreError(error, ctx);
        }
        if (result) exitOnFailedPipeline(result);
      },
    );

  // ── exec list ───────────────────────────────────────────────────────────

  exec
    .command('list')
    .addHelpText('after', EXEC_INHERITED_HELP)
    .description('List available definitions')
    .option(
      '-t, --type <type>',
      'Filter by type (agent, command, workflow, pipeline)',
    )
    .option('-d, --domain <domain>', 'Filter by domain')
    .action(
      async (cmdOpts: { type?: string; domain?: string }, cmd: Command) => {
        const options = getMergedOptions(cmd);
        const ctx = createCoreContext(options);

        const filter: { type?: DefinitionType; domain?: string } = {};
        if (cmdOpts.type) filter.type = cmdOpts.type as DefinitionType;
        if (cmdOpts.domain) filter.domain = cmdOpts.domain;

        try {
          const items = await withSpinner(
            ctx,
            {
              start: 'Fetching definitions...',
              success: 'Definitions loaded',
              failure: 'Failed to fetch definitions',
            },
            () =>
              ctx.client.list(
                Object.keys(filter).length > 0 ? filter : undefined,
              ),
          );

          if (ctx.json) {
            emitJson(ctx, items, 'exec.list');
          } else {
            console.log(formatDefinitionList(items));
          }
        } catch (error) {
          handleCoreError(error, ctx);
        }
      },
    );

  // ── exec describe ───────────────────────────────────────────────────────

  exec
    .command('describe [name]')
    .option(
      '-t, --type <type>',
      'Disambiguate by definition type (agent, command, workflow, pipeline)',
    )
    .option(
      '-v, --def-version <version>',
      'Resolve a specific definition version (overrides any @version suffix on ' +
        '<name>). Long form is --def-version, not --version: the global ' +
        '-V/--version prints the CLI version and would shadow it.',
    )
    .addHelpText('after', EXEC_INHERITED_HELP)
    .description(
      "Show a definition's metadata, decision vocabulary, and interface (lists all when <name> is omitted)",
    )
    .action(
      async (
        name: string | undefined,
        cmdOpts: Record<string, unknown>,
        cmd: Command,
      ) => {
        const options = getMergedOptions(cmd);
        const ctx = createCoreContext(options);
        const type = optString(cmdOpts, 'type') as DefinitionType | undefined;
        let version = optString(cmdOpts, 'defVersion');

        // Allow `name@version` suffix syntax (avoids commander's global -V shadow).
        // Explicit -v/--def-version still wins if both are supplied.
        if (name?.includes('@')) {
          const atIdx = name.lastIndexOf('@');
          const suffix = name.slice(atIdx + 1);
          if (suffix.length > 0) {
            if (!version) version = suffix;
            name = name.slice(0, atIdx);
          }
        }

        // No name → list all definitions (optionally filtered by --type)
        if (!name) {
          try {
            const filter = type ? { type } : undefined;
            const items = await withSpinner(
              ctx,
              {
                start: 'Fetching definitions...',
                success: 'Definitions loaded',
                failure: 'Failed to fetch definitions',
              },
              () => ctx.client.list(filter),
            );

            if (ctx.json) {
              emitJson(ctx, items, 'exec.describeList');
            } else {
              console.log(formatDefinitionList(items));
            }
          } catch (error) {
            handleCoreError(error, ctx);
          }
          return;
        }

        try {
          const details = await withSpinner(
            ctx,
            {
              start: `Resolving ${name}...`,
              success: `Definition resolved`,
              failure: `Failed to resolve definition`,
            },
            () => ctx.client.describe(name, version, type),
          );

          if (ctx.json) {
            emitJson(ctx, details, 'exec.describe');
          } else {
            console.log(formatDefinitionDetails(details));
          }
        } catch (error) {
          handleCoreError(error, ctx);
        }
      },
    );
}
