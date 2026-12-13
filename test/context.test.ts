import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { captureOutput } from './helpers/capture.js';

// Mock node:fs to prevent isSessionExpired from reading real credentials
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return {
    ...actual,
    existsSync: vi.fn(() => false),
    readFileSync: actual.readFileSync,
  };
});

// Mock the SDK modules — factories cannot reference outer variables (hoisted)
vi.mock('@uluops/ops-sdk', () => {
  class OpsApiError extends Error {
    constructor(
      public statusCode: number,
      message: string,
      public code: string = 'UNKNOWN',
      public details?: Record<string, unknown>,
      public requestId?: string,
    ) {
      super(message);
      this.name = 'OpsApiError';
    }
    toJSON() {
      return {
        name: this.name,
        message: this.message,
        statusCode: this.statusCode,
        code: this.code,
        details: this.details,
        requestId: this.requestId,
      };
    }
  }
  return {
    OpsClient: vi.fn().mockReturnValue({}),
    loadConfig: vi.fn(),
    OpsApiError,
    // D13 resolver: default answer is the personal org; tests override per case.
    resolveWorkspaceOrg: vi.fn(() => ({ org: undefined, source: 'personal' })),
  };
});

vi.mock('@uluops/registry-sdk', () => ({
  RegistryClient: vi.fn().mockReturnValue({}),
}));

vi.mock('@uluops/registry-sdk/errors', () => {
  class RegistryApiError extends Error {
    constructor(
      public statusCode: number,
      message: string,
      public code: string = 'UNKNOWN',
      public details?: Record<string, unknown>,
      public requestId?: string,
    ) {
      super(message);
      this.name = 'RegistryApiError';
    }
    toJSON() {
      return {
        name: this.name,
        message: this.message,
        statusCode: this.statusCode,
        code: this.code,
      };
    }
  }
  return { RegistryApiError };
});

vi.mock('@uluops/registry-sdk/config', () => ({
  loadConfig: vi.fn(),
}));

vi.mock('@uluops/core', () => {
  class SdkApiError extends Error {
    constructor(
      public statusCode: number,
      message: string,
      public code: string = 'UNKNOWN',
      public details?: Record<string, unknown>,
      public requestId?: string,
    ) {
      super(message);
      this.name = 'SdkApiError';
    }
    toJSON() {
      return {
        name: this.name,
        message: this.message,
        statusCode: this.statusCode,
        code: this.code,
        details: this.details,
        requestId: this.requestId,
      };
    }
  }
  // Mirrors core's real implementation. It must test `statusCode` — NOT `name` and NOT
  // `instanceof` — because that is the whole reason core exports this guard: a 402 arrives
  // as base SdkApiError while a 404 arrives as NotFoundError, and instanceof is structurally
  // always false across the sdk-core copy boundary. A mock that cheated with `instanceof`
  // here would pass while the real guard's contract went untested.
  const isApiErrorLike = (error: unknown): boolean =>
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { statusCode?: unknown }).statusCode === 'number' &&
    typeof (error as { message?: unknown }).message === 'string';

  class UluOpsError extends Error {
    constructor(message: string) {
      super(message);
      this.name = 'UluOpsError';
    }
  }
  class ConfigurationError extends UluOpsError {
    constructor(message: string) {
      super(message);
      this.name = 'ConfigurationError';
    }
  }
  class ModelNotFoundError extends UluOpsError {
    constructor(message: string) {
      super(message);
      this.name = 'ModelNotFoundError';
    }
  }
  class PreflightError extends UluOpsError {
    check = 'target-exists';
    details?: Record<string, unknown>;
    constructor(
      message: string,
      check?: string,
      details?: Record<string, unknown>,
    ) {
      super(message);
      this.name = 'PreflightError';
      if (check) this.check = check;
      this.details = details;
    }
  }
  class ParseError extends UluOpsError {
    contentPreview?: string;
    constructor(message: string, contentPreview?: string) {
      super(message);
      this.name = 'ParseError';
      this.contentPreview = contentPreview;
    }
  }
  class SubmissionError extends UluOpsError {
    code?: string;
    constructor(message: string, code?: string) {
      super(message);
      this.name = 'SubmissionError';
      this.code = code;
    }
  }
  class ExecutionError extends UluOpsError {
    partialResult?: unknown;
    constructor(message: string, partialResult?: unknown) {
      super(message);
      this.name = 'ExecutionError';
      this.partialResult = partialResult;
    }
  }
  class WorkflowError extends UluOpsError {
    context?: { partialResult?: unknown };
    constructor(message: string, context?: { partialResult?: unknown }) {
      super(message);
      this.name = 'WorkflowError';
      this.context = context;
    }
  }
  class PipelineError extends UluOpsError {
    constructor(message: string) {
      super(message);
      this.name = 'PipelineError';
    }
  }
  class SubscriptionRequiredError extends UluOpsError {
    definition?: { name: string; displayName?: string };
    requiredTier: string;
    currentTier: string;
    constructor(
      message: string,
      opts?: {
        definition?: { name: string; displayName?: string };
        requiredTier?: string;
        currentTier?: string;
      },
    ) {
      super(message);
      this.name = 'SubscriptionRequiredError';
      this.definition = opts?.definition;
      this.requiredTier = opts?.requiredTier ?? 'pro';
      this.currentTier = opts?.currentTier ?? 'free';
    }
    trackedUpgradeUrl(source: string) {
      return `https://uluops.ai/upgrade?source=${source}`;
    }
    toJSON() {
      return {
        error: this.message,
        requiredTier: this.requiredTier,
        currentTier: this.currentTier,
      };
    }
  }
  class IntegrityError extends UluOpsError {
    kind: 'yaml' | 'prompt' | 'unavailable';
    expected?: string;
    actual?: string;
    constructor(
      message: string,
      kind: 'yaml' | 'prompt' | 'unavailable',
      _name?: string,
      _version?: string,
      expected?: string,
      actual?: string,
    ) {
      super(message);
      this.name = 'IntegrityError';
      this.kind = kind;
      this.expected = expected;
      this.actual = actual;
    }
    toJSON() {
      return {
        error: this.message,
        kind: this.kind,
        expected: this.expected,
        actual: this.actual,
      };
    }
  }

  return {
    UluOpsClient: vi.fn().mockReturnValue({}),
    UluOpsError,
    SdkApiError,
    ConfigurationError,
    ModelNotFoundError,
    PreflightError,
    ParseError,
    SubmissionError,
    ExecutionError,
    WorkflowError,
    PipelineError,
    SubscriptionRequiredError,
    IntegrityError,
    isApiErrorLike,
  };
});

import {
  ConfigurationError,
  SubmissionError as CoreSubmissionError,
  ExecutionError,
  IntegrityError,
  ModelNotFoundError,
  ParseError,
  PipelineError,
  PreflightError,
  SdkApiError,
  SubscriptionRequiredError,
  UluOpsClient,
  UluOpsError,
  WorkflowError,
} from '@uluops/core';
// Import after mocks are set up
import {
  loadConfig as loadOpsConfig,
  OpsApiError,
  OpsClient,
  resolveWorkspaceOrg,
} from '@uluops/ops-sdk';
import { RegistryClient } from '@uluops/registry-sdk';
import { loadConfig as loadRegistryConfig } from '@uluops/registry-sdk/config';
import { RegistryApiError } from '@uluops/registry-sdk/errors';
import {
  createCoreContext,
  createOpsContext,
  createRegistryContext,
  createUnauthenticatedContext,
  handleCoreError,
  handleOpsError,
  handleRegistryError,
} from '../src/context.js';

const mockedLoadOpsConfig = vi.mocked(loadOpsConfig);
const mockedLoadRegistryConfig = vi.mocked(loadRegistryConfig);
const mockedOpsClient = vi.mocked(OpsClient);
const mockedRegistryClient = vi.mocked(RegistryClient);
const mockedUluOpsClient = vi.mocked(UluOpsClient);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('createOpsContext', () => {
  it('should return context with correct flags', () => {
    mockedLoadOpsConfig.mockReturnValue({
      baseUrl: 'http://localhost:3100',
      debug: false,
      credentials: { apiKey: 'ulr_test-key' },
    } as ReturnType<typeof loadOpsConfig>);

    const ctx = createOpsContext({ json: true, debug: true, quiet: true });
    expect(ctx.json).toBe(true);
    expect(ctx.debug).toBe(true);
    expect(ctx.quiet).toBe(true);
  });

  it('should create client with API key credentials', () => {
    mockedLoadOpsConfig.mockReturnValue({
      baseUrl: 'http://localhost:3100',
      debug: false,
      credentials: { apiKey: 'ulr_my-key' },
    } as ReturnType<typeof loadOpsConfig>);

    createOpsContext({});
    expect(mockedOpsClient).toHaveBeenCalledWith(
      expect.objectContaining({ apiKey: 'ulr_my-key' }),
    );
  });

  it('should exit when no credentials found', () => {
    const output = captureOutput();
    mockedLoadOpsConfig.mockReturnValue({
      baseUrl: 'http://localhost:3100',
      debug: false,
      credentials: {},
    } as ReturnType<typeof loadOpsConfig>);

    expect(() => createOpsContext({})).toThrow('process.exit(1)');
    expect(output.stderr()).toContain('No credentials found');
    output.restore();
  });

  it('should accept sessionToken as credentials', () => {
    mockedLoadOpsConfig.mockReturnValue({
      baseUrl: 'http://localhost:3100',
      debug: false,
      credentials: { sessionToken: 'jwt-token' },
    } as ReturnType<typeof loadOpsConfig>);

    createOpsContext({});
    expect(mockedOpsClient).toHaveBeenCalledWith(
      expect.objectContaining({ sessionToken: 'jwt-token' }),
    );
  });

  it('should accept email+password as credentials', () => {
    mockedLoadOpsConfig.mockReturnValue({
      baseUrl: 'http://localhost:3100',
      debug: false,
      credentials: { email: 'test@example.com', password: 'secret' },
    } as ReturnType<typeof loadOpsConfig>);

    createOpsContext({});
    expect(mockedOpsClient).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'test@example.com',
        password: 'secret',
      }),
    );
  });

  it('should pass timeout to client when provided', () => {
    mockedLoadOpsConfig.mockReturnValue({
      baseUrl: 'http://localhost:3100',
      debug: false,
      credentials: { apiKey: 'ulr_test-key' },
    } as ReturnType<typeof loadOpsConfig>);

    createOpsContext({ timeout: '60000' });
    expect(mockedOpsClient).toHaveBeenCalledWith(
      expect.objectContaining({ timeout: 60000 }),
    );
  });

  it('should use default timeout (30s) when not provided', () => {
    mockedLoadOpsConfig.mockReturnValue({
      baseUrl: 'http://localhost:3100',
      debug: false,
      credentials: { apiKey: 'ulr_test-key' },
    } as ReturnType<typeof loadOpsConfig>);

    createOpsContext({});
    expect(mockedOpsClient).toHaveBeenCalledWith(
      expect.objectContaining({ timeout: 30000 }),
    );
  });
});

describe('createRegistryContext', () => {
  it('should return context with client', () => {
    mockedLoadOpsConfig.mockReturnValue({
      baseUrl: 'http://localhost:3100',
      debug: false,
      credentials: {},
    } as ReturnType<typeof loadOpsConfig>);
    mockedLoadRegistryConfig.mockReturnValue({
      baseUrl: 'http://localhost:3200',
      authBaseUrl: 'http://localhost:3100',
      debug: false,
      credentials: { apiKey: 'ulr_test-key' },
    } as ReturnType<typeof loadRegistryConfig>);

    const ctx = createRegistryContext({ json: true });
    expect(ctx.json).toBe(true);
    expect(ctx.client).toBeDefined();
  });

  it('should exit when no credentials found', () => {
    const output = captureOutput();
    mockedLoadOpsConfig.mockReturnValue({
      baseUrl: 'http://localhost:3100',
      debug: false,
      credentials: {},
    } as ReturnType<typeof loadOpsConfig>);
    mockedLoadRegistryConfig.mockReturnValue({
      baseUrl: 'http://localhost:3200',
      authBaseUrl: 'http://localhost:3100',
      debug: false,
      credentials: {},
    } as ReturnType<typeof loadRegistryConfig>);

    expect(() => createRegistryContext({})).toThrow('process.exit(1)');
    expect(output.stderr()).toContain('No credentials found');
    output.restore();
  });

  it('should pass timeout to client when provided', () => {
    mockedLoadOpsConfig.mockReturnValue({
      baseUrl: 'http://localhost:3100',
      debug: false,
      credentials: {},
    } as ReturnType<typeof loadOpsConfig>);
    mockedLoadRegistryConfig.mockReturnValue({
      baseUrl: 'http://localhost:3200',
      authBaseUrl: 'http://localhost:3100',
      debug: false,
      credentials: { apiKey: 'ulr_test-key' },
    } as ReturnType<typeof loadRegistryConfig>);

    createRegistryContext({ timeout: '45000' });
    expect(mockedRegistryClient).toHaveBeenCalledWith(
      expect.objectContaining({ timeout: 45000 }),
    );
  });

  it('should use default timeout (30s) when not provided', () => {
    mockedLoadOpsConfig.mockReturnValue({
      baseUrl: 'http://localhost:3100',
      debug: false,
      credentials: {},
    } as ReturnType<typeof loadOpsConfig>);
    mockedLoadRegistryConfig.mockReturnValue({
      baseUrl: 'http://localhost:3200',
      authBaseUrl: 'http://localhost:3100',
      debug: false,
      credentials: { apiKey: 'ulr_test-key' },
    } as ReturnType<typeof loadRegistryConfig>);

    createRegistryContext({});
    expect(mockedRegistryClient).toHaveBeenCalledWith(
      expect.objectContaining({ timeout: 30000 }),
    );
  });
});

describe('createUnauthenticatedContext', () => {
  it('should return baseUrl and flags without credential check', () => {
    mockedLoadOpsConfig.mockReturnValue({
      baseUrl: 'http://localhost:3100',
      debug: false,
      credentials: {},
    } as ReturnType<typeof loadOpsConfig>);

    const ctx = createUnauthenticatedContext({ json: true, quiet: true });
    expect(ctx.baseUrl).toBe('http://localhost:3100');
    expect(ctx.json).toBe(true);
    expect(ctx.quiet).toBe(true);
  });
});

describe('createCoreContext — extended thinking (thinking-capability-restore §4.4, OD-16, OD-21)', () => {
  const okConfig = () =>
    mockedLoadOpsConfig.mockReturnValue({
      baseUrl: 'http://localhost:3100',
      debug: false,
      credentials: { apiKey: 'ulr_test-key' },
    } as ReturnType<typeof loadOpsConfig>);
  const lastConfig = () =>
    mockedUluOpsClient.mock.calls.at(-1)![0] as {
      ai?: { extendedThinking?: string };
      defaultThinkingBudget?: number;
    };
  const ENV_KEYS = [
    'ULUOPS_EXTENDED_THINKING',
    'ULUOPS_THINKING_BUDGET',
    'ULU_EXTENDED_THINKING_FROM_ENV_FILE',
    'ULU_THINKING_BUDGET_FROM_ENV_FILE',
  ];
  afterEach(() => {
    for (const k of ENV_KEYS) delete process.env[k];
  });

  it('the flag writes the CLIENT setting: true → on, false → off, absent → unset', () => {
    okConfig();
    createCoreContext({ extendedThinking: true });
    expect(lastConfig().ai?.extendedThinking).toBe('on');
    createCoreContext({ extendedThinking: false });
    expect(lastConfig().ai?.extendedThinking).toBe('off');
    createCoreContext({});
    expect(lastConfig().ai?.extendedThinking).toBeUndefined();
  });

  it('a .env-sourced ULUOPS_EXTENDED_THINKING prints the caution; a shell one does not; a flag silences it', () => {
    okConfig();
    process.env.ULUOPS_EXTENDED_THINKING = 'on';
    let out = captureOutput();
    createCoreContext({});
    expect(out.stderr()).not.toContain('came from ./.env');
    out.restore();

    process.env.ULU_EXTENDED_THINKING_FROM_ENV_FILE = '1';
    out = captureOutput();
    createCoreContext({});
    expect(out.stderr()).toContain(
      'ULUOPS_EXTENDED_THINKING=on came from ./.env or ~/.uluops/.env',
    );
    out.restore();

    out = captureOutput();
    createCoreContext({ extendedThinking: false });
    expect(out.stderr()).not.toContain('ULUOPS_EXTENDED_THINKING=on came from');
    out.restore();
  });

  it('ULUOPS_THINKING_BUDGET is parsed strictly: "8000abc" is dropped with a warning, not read as 8000', () => {
    okConfig();
    process.env.ULUOPS_THINKING_BUDGET = '8000abc';
    const out = captureOutput();
    createCoreContext({});
    expect(lastConfig().defaultThinkingBudget).toBeUndefined();
    expect(out.stderr()).toContain('is not a whole number of tokens');
    out.restore();
    process.env.ULUOPS_THINKING_BUDGET = ' 12000 ';
    createCoreContext({});
    expect(lastConfig().defaultThinkingBudget).toBe(12000);
  });
});

describe('createCoreContext — --allow-steps', () => {
  const okConfig = () =>
    mockedLoadOpsConfig.mockReturnValue({
      baseUrl: 'http://localhost:3100',
      debug: false,
      credentials: { apiKey: 'ulr_test-key' },
    } as ReturnType<typeof loadOpsConfig>);
  const lastConfig = () =>
    mockedUluOpsClient.mock.calls.at(-1)![0] as { allowStageSteps?: boolean };

  it('sets the client allowStageSteps only when given, and says so on stderr unless quiet', () => {
    okConfig();
    const output = captureOutput();
    createCoreContext({ allowSteps: true });
    expect(lastConfig().allowStageSteps).toBe(true);
    expect(output.stderr()).toContain('Stage steps enabled (--allow-steps)');
    output.restore();

    const quiet = captureOutput();
    createCoreContext({ allowSteps: true, quiet: true });
    expect(lastConfig().allowStageSteps).toBe(true);
    expect(quiet.stderr()).not.toContain('Stage steps enabled');
    quiet.restore();

    // Absent leaves core's own resolution (ULUOPS_ALLOW_STAGE_STEPS, default off) in charge.
    createCoreContext({});
    expect(lastConfig().allowStageSteps).toBeUndefined();
  });
});

describe('createCoreContext', () => {
  it('should pass timeout to client when provided', () => {
    mockedLoadOpsConfig.mockReturnValue({
      baseUrl: 'http://localhost:3100',
      debug: false,
      credentials: { apiKey: 'ulr_test-key' },
    } as ReturnType<typeof loadOpsConfig>);

    createCoreContext({ timeout: '30000' });
    expect(mockedUluOpsClient).toHaveBeenCalledWith(
      expect.objectContaining({ timeout: 30000 }),
    );
  });

  it('should use default timeout (10m) when not provided', () => {
    mockedLoadOpsConfig.mockReturnValue({
      baseUrl: 'http://localhost:3100',
      debug: false,
      credentials: { apiKey: 'ulr_test-key' },
    } as ReturnType<typeof loadOpsConfig>);

    createCoreContext({});
    expect(mockedUluOpsClient).toHaveBeenCalledWith(
      expect.objectContaining({ timeout: 600_000 }),
    );
  });

  it('should exit when no API key found', () => {
    const output = captureOutput();
    mockedLoadOpsConfig.mockReturnValue({
      baseUrl: 'http://localhost:3100',
      debug: false,
      credentials: {},
    } as ReturnType<typeof loadOpsConfig>);

    expect(() => createCoreContext({})).toThrow('process.exit(1)');
    expect(output.stderr()).toContain('No credentials found');
    output.restore();
  });
});

describe('handleOpsError', () => {
  it('should show error message and exit', () => {
    const output = captureOutput();
    const error = new OpsApiError(400, 'Bad request', 'VALIDATION_ERROR');

    expect(() => handleOpsError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Error: Bad request');
    output.restore();
  });

  it('should show JSON in json mode', () => {
    const output = captureOutput();
    const error = new OpsApiError(400, 'Bad request', 'VALIDATION_ERROR');

    expect(() => handleOpsError(error, { json: true, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('"statusCode": 400');
    output.restore();
  });

  it('400 with a business reason names the reason instead of the schema hint (same_org = already there); a plain 400 keeps the hint', () => {
    const output = captureOutput();
    const same = new OpsApiError(
      400,
      'The project is already in that organization',
      'VALIDATION_ERROR',
      { reason: 'same_org' },
    );
    expect(() => handleOpsError(same, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('already in that org — nothing to do');
    expect(output.stderr()).not.toContain('Check the command arguments');
    output.restore();

    const unknown = captureOutput();
    const other = new OpsApiError(400, 'refused', 'VALIDATION_ERROR', {
      reason: 'brand_new_reason',
    });
    expect(() => handleOpsError(other, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(unknown.stderr()).toContain('reason "brand_new_reason"');
    unknown.restore();

    const plain = captureOutput();
    expect(() =>
      handleOpsError(new OpsApiError(400, 'Bad request', 'VALIDATION_ERROR'), {
        json: false,
        debug: false,
      }),
    ).toThrow('process.exit(1)');
    expect(plain.stderr()).toContain('Check the command arguments');
    plain.restore();
  });

  it('a refusal made before sending says nothing was sent, not "check the arguments" (sdk-core 0.24.0)', () => {
    // ops-sdk is mocked in this file, so build the shape sdk-core's ClientRefusedError has: an
    // SdkApiError with status 400, code CLIENT_REFUSED and name ClientRefusedError.
    const e = new OpsApiError(400, 'Invalid API key format. Expected prefix: ulr_', 'CLIENT_REFUSED');
    e.name = 'ClientRefusedError';
    const refused = captureOutput();
    expect(() => handleOpsError(e, { json: false, debug: false })).toThrow('process.exit(1)');
    expect(refused.stderr()).toContain('Nothing was sent');
    expect(refused.stderr()).not.toContain('Check the command arguments');
    refused.restore();

    // A SERVER 400 that happens to carry the code (name stays the API class) keeps the 400 hint.
    const server = captureOutput();
    expect(() =>
      handleOpsError(new OpsApiError(400, 'Bad request', 'CLIENT_REFUSED'), { json: false, debug: false }),
    ).toThrow('process.exit(1)');
    expect(server.stderr()).not.toContain('Nothing was sent');
    expect(server.stderr()).toContain('Check the command arguments');
    server.restore();
  });

  it('should show auth hint for 401', () => {
    const output = captureOutput();
    const error = new OpsApiError(401, 'Unauthorized', 'UNAUTHORIZED');

    expect(() => handleOpsError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('credentials may be invalid');
    output.restore();
  });

  it('should show not found hint for 404', () => {
    const output = captureOutput();
    const error = new OpsApiError(404, 'Not found', 'NOT_FOUND');

    expect(() => handleOpsError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('not found');
    output.restore();
  });

  it('should show rate limit hint for 429', () => {
    const output = captureOutput();
    const error = new OpsApiError(429, 'Rate limited', 'RATE_LIMITED');

    expect(() => handleOpsError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Rate limited');
    output.restore();
  });

  it('should show service unavailable hint for 503', () => {
    const output = captureOutput();
    const error = new OpsApiError(
      503,
      'Service unavailable',
      'SERVICE_UNAVAILABLE',
    );

    expect(() => handleOpsError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Service unavailable');
    expect(output.stderr()).toContain('Try again');
    output.restore();
  });

  it('should show retry-after value for 503 when available', () => {
    const output = captureOutput();
    const error = new OpsApiError(
      503,
      'Service unavailable',
      'SERVICE_UNAVAILABLE',
      { retryAfter: 30 },
    );

    expect(() => handleOpsError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Try again in 30 seconds');
    output.restore();
  });

  it('should show details in debug mode', () => {
    const output = captureOutput();
    const error = new OpsApiError(400, 'Bad request', 'VALIDATION_ERROR', {
      field: 'name',
    });

    expect(() => handleOpsError(error, { json: false, debug: true })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Details:');
    expect(output.stderr()).toContain('name');
    output.restore();
  });

  it('should show requestId when present', () => {
    const output = captureOutput();
    const error = new OpsApiError(
      500,
      'Server error',
      'INTERNAL',
      undefined,
      'req-abc-123',
    );

    expect(() => handleOpsError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Request ID: req-abc-123');
    output.restore();
  });

  it('should handle non-API errors with network hint', () => {
    const output = captureOutput();
    const error = new Error('ECONNREFUSED');

    expect(() => handleOpsError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('ECONNREFUSED');
    expect(output.stderr()).toContain('Cannot connect');
    output.restore();
  });

  it('should show stack trace for generic errors in debug mode', () => {
    const output = captureOutput();
    const error = new Error('Something broke');

    expect(() => handleOpsError(error, { json: false, debug: true })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Stack trace:');
    output.restore();
  });

  it('should show JSON for generic errors in json mode', () => {
    const output = captureOutput();
    const error = new Error('Boom');

    expect(() => handleOpsError(error, { json: true, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('"error"');
    output.restore();
  });
});

describe('handleRegistryError', () => {
  it('should show error message for RegistryApiError', () => {
    const output = captureOutput();
    const error = new RegistryApiError(
      404,
      'Definition not found',
      'NOT_FOUND',
    );

    expect(() =>
      handleRegistryError(error, { json: false, debug: false }),
    ).toThrow('process.exit(1)');
    expect(output.stderr()).toContain('Definition not found');
    output.restore();
  });

  it('should show JSON in json mode', () => {
    const output = captureOutput();
    const error = new RegistryApiError(400, 'Invalid YAML', 'VALIDATION_ERROR');

    expect(() =>
      handleRegistryError(error, { json: true, debug: false }),
    ).toThrow('process.exit(1)');
    expect(output.stderr()).toContain('"statusCode": 400');
    output.restore();
  });

  it('should fall through to generic handler for non-registry errors', () => {
    const output = captureOutput();
    const error = new Error('Network fail');

    expect(() =>
      handleRegistryError(error, { json: false, debug: false }),
    ).toThrow('process.exit(1)');
    expect(output.stderr()).toContain('Network fail');
    output.restore();
  });

  it('should show registry-specific auth hint for 401', () => {
    const output = captureOutput();
    const error = new RegistryApiError(401, 'Unauthorized', 'UNAUTHORIZED');

    expect(() =>
      handleRegistryError(error, { json: false, debug: false }),
    ).toThrow('process.exit(1)');
    expect(output.stderr()).toContain('ULUOPS_API_KEY or session token');
    output.restore();
  });

  it('should show registry-specific not found hint for 404', () => {
    const output = captureOutput();
    const error = new RegistryApiError(404, 'Not found', 'NOT_FOUND');

    expect(() =>
      handleRegistryError(error, { json: false, debug: false }),
    ).toThrow('process.exit(1)');
    expect(output.stderr()).toContain('type, name, and version');
    output.restore();
  });

  it('should show registry-specific validation hint for 400', () => {
    const output = captureOutput();
    const error = new RegistryApiError(400, 'Bad input', 'VALIDATION_ERROR');

    expect(() =>
      handleRegistryError(error, { json: false, debug: false }),
    ).toThrow('process.exit(1)');
    expect(output.stderr()).toContain('YAML file');
    output.restore();
  });

  it('should show rate limit hint for 429', () => {
    const output = captureOutput();
    const error = new RegistryApiError(
      429,
      'Too many requests',
      'RATE_LIMITED',
    );

    expect(() =>
      handleRegistryError(error, { json: false, debug: false }),
    ).toThrow('process.exit(1)');
    expect(output.stderr()).toContain('Rate limited');
    output.restore();
  });

  it('should show service unavailable hint for 503', () => {
    const output = captureOutput();
    const error = new RegistryApiError(
      503,
      'Service unavailable',
      'SERVICE_UNAVAILABLE',
    );

    expect(() =>
      handleRegistryError(error, { json: false, debug: false }),
    ).toThrow('process.exit(1)');
    expect(output.stderr()).toContain('Service unavailable');
    expect(output.stderr()).toContain('Try again');
    output.restore();
  });

  it('should show retry-after value for 503 when available', () => {
    const output = captureOutput();
    const error = new RegistryApiError(
      503,
      'Service unavailable',
      'SERVICE_UNAVAILABLE',
      { retryAfter: 60 },
    );

    expect(() =>
      handleRegistryError(error, { json: false, debug: false }),
    ).toThrow('process.exit(1)');
    expect(output.stderr()).toContain('Try again in 60 seconds');
    output.restore();
  });

  it('should show details in debug mode', () => {
    const output = captureOutput();
    const error = new RegistryApiError(400, 'Bad', 'VALIDATION_ERROR', {
      field: 'yaml',
    });

    expect(() =>
      handleRegistryError(error, { json: false, debug: true }),
    ).toThrow('process.exit(1)');
    expect(output.stderr()).toContain('Details:');
    expect(output.stderr()).toContain('yaml');
    output.restore();
  });

  it('should show requestId when present', () => {
    const output = captureOutput();
    const error = new RegistryApiError(
      500,
      'Error',
      'INTERNAL',
      undefined,
      'req-xyz-789',
    );

    expect(() =>
      handleRegistryError(error, { json: false, debug: false }),
    ).toThrow('process.exit(1)');
    expect(output.stderr()).toContain('Request ID: req-xyz-789');
    output.restore();
  });
});

describe('handleCoreError', () => {
  // core 0.48.0 (OpenRouter 1d). NEGATIVE CONTROL: against 0.34.1 the credit error falls into the
  // API-error branch with no hint, the OpenRouter slug gets the haiku/sonnet/opus hint, and the
  // 429 hint ignores retryAfter.
  const creditError = (message: string) =>
    Object.assign(new Error(message), {
      name: 'ProviderCreditError',
      code: 'PROVIDER_CREDIT',
      statusCode: 402,
      provider: 'openrouter',
      toJSON() {
        return {
          name: 'ProviderCreditError',
          code: 'PROVIDER_CREDIT',
          message,
          statusCode: 402,
        };
      },
    });

  // core 0.49.0 (D7). NEGATIVE CONTROL: against 0.35.0 a data-policy CapabilityError prints
  // the message with no hint, leaving `export OPENROUTER_DATA_COLLECTION=allow` as the obvious fix.
  const capabilityError = (message: string) =>
    Object.assign(new Error(message), {
      name: 'CapabilityError',
      code: 'CAPABILITY_ERROR',
    });

  it('a data-policy miss hints at a one-command allow, not an exported one', () => {
    const output = captureOutput();
    const error = capabilityError(
      "No provider endpoint for openrouter:liquid/lfm-2.5-2.6b:free accepted the request (routing step \"Filter by Data Policy\"). The model exists; the routing constraints sent left no endpoint: provider.require_parameters (every endpoint must support: max_tokens); provider.data_collection = 'deny' (only upstreams that do not retain or train on prompts are eligible; to allow one run, pass providerOptions.openrouter.provider.data_collection: 'allow', or set ai.openRouterDataCollection / OPENROUTER_DATA_COLLECTION, which applies to every run). Provider message: No endpoints found matching your data policy",
    );
    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    const err = output.stderr();
    expect(err).toContain('Filter by Data Policy');
    expect(err).toContain('OPENROUTER_DATA_COLLECTION=allow ulu exec');
    expect(err).toContain("Don't export it");
    output.restore();
  });

  it('a non-data-policy CapabilityError gets no data-collection hint', () => {
    const output = captureOutput();
    const error = capabilityError(
      'No provider endpoint for openrouter:x accepted the request (routing step "Filter by Parameters"). The model exists; the routing constraints sent left no endpoint: provider.require_parameters (every endpoint must support: tools).',
    );
    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).not.toContain('OPENROUTER_DATA_COLLECTION');
    output.restore();
  });

  it('a pre-flight provider 402 hints at --max-tokens, not an UluOps upgrade', () => {
    const output = captureOutput();
    const error = creditError(
      'Provider "openrouter" refused the request before running it (HTTP 402): Lower maxTokens or add credit. Provider message: can only afford 83666',
    );
    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('can only afford 83666');
    expect(output.stderr()).toContain('--max-tokens');
    expect(output.stderr()).not.toContain('Subscription required');
    output.restore();
  });

  it('an exhausted-credit 402 hints at adding credit', () => {
    const output = captureOutput();
    const error = creditError(
      'Out of credit with provider "openrouter" (HTTP 402). Provider message: Insufficient credits',
    );
    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('openrouter.ai/settings/credits');
    output.restore();
  });

  it('a steps-disabled refusal names --allow-steps; another pipeline error does not', () => {
    const refused = captureOutput();
    expect(() =>
      handleCoreError(
        new PipelineError(
          'Run refused (STEP_OUTPUT_STEPS_DISABLED): the condition of "security" reads step output, and steps are disabled, so that output cannot exist.',
        ),
        { json: false, debug: false },
      ),
    ).toThrow('process.exit(1)');
    expect(refused.stderr()).toContain('re-run with --allow-steps');
    refused.restore();

    const other = captureOutput();
    expect(() =>
      handleCoreError(new PipelineError('Pipeline pipeline_1 failed: boom'), {
        json: false,
        debug: false,
      }),
    ).toThrow('process.exit(1)');
    expect(other.stderr()).not.toContain('--allow-steps');
    other.restore();
  });

  it('a pipeline stopped by a provider 402 exits non-zero with the provider text', () => {
    const output = captureOutput();
    const error = new PipelineError(
      'Pipeline pipeline_1 failed: Out of credit with provider "openrouter" (HTTP 402)',
      {},
    );
    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Out of credit');
    output.restore();
  });

  it('an OpenRouter unknown slug points at the slug list, not at aliases', () => {
    const output = captureOutput();
    const error = new ModelNotFoundError(
      'OpenRouter does not recognize the model "deepseek/nope" (HTTP 400).',
    );
    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('ulu models list --provider openrouter');
    expect(output.stderr()).not.toContain('haiku, sonnet, opus');
    output.restore();
  });

  it('a 429 with retryAfter names the wait', () => {
    const output = captureOutput();
    const error = Object.assign(
      new SdkApiError(429, 'Rate limit exceeded', 'RATE_LIMITED'),
      { retryAfter: 42 },
    );
    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Try again in 42 seconds');
    output.restore();
  });

  it('should handle SdkApiError with core-specific hints', () => {
    const output = captureOutput();
    const error = new SdkApiError(401, 'Unauthorized', 'UNAUTHORIZED');

    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('ULUOPS_API_KEY');
    output.restore();
  });

  it('should handle SdkApiError 404 with definition hint', () => {
    const output = captureOutput();
    const error = new SdkApiError(404, 'Not found', 'NOT_FOUND');

    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('definition was not found');
    output.restore();
  });

  it('should handle SdkApiError 503 with service unavailable hint', () => {
    const output = captureOutput();
    const error = new SdkApiError(
      503,
      'Service unavailable',
      'SERVICE_UNAVAILABLE',
    );

    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Service unavailable');
    expect(output.stderr()).toContain('Try again');
    output.restore();
  });

  it('should handle SdkApiError 503 with retry-after value', () => {
    const output = captureOutput();
    const error = new SdkApiError(
      503,
      'Service unavailable',
      'SERVICE_UNAVAILABLE',
      { retryAfter: 15 },
    );

    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Try again in 15 seconds');
    output.restore();
  });

  it('should handle ConfigurationError with auth-related hint when message mentions credentials', () => {
    const output = captureOutput();
    const error = new ConfigurationError('Missing API key');

    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Missing API key');
    expect(output.stderr()).toContain('ANTHROPIC_API_KEY');
    output.restore();
  });

  it('the auth hint names the key the error names, not a fixed ANTHROPIC_API_KEY', () => {
    const output = captureOutput();
    const error = new ConfigurationError(
      'AI provider "openrouter" is not configured. Set the OPENROUTER_API_KEY environment variable or add it to config.ai.providers',
    );
    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    const hint = output.stderr().split('Hint:')[1] ?? '';
    expect(hint).toContain('OPENROUTER_API_KEY');
    expect(hint).not.toContain('ANTHROPIC_API_KEY');
    output.restore();
  });

  it('should handle ConfigurationError with disambiguation hint for ambiguous-name errors', () => {
    const output = captureOutput();
    const error = new ConfigurationError(
      'Multiple definitions named "socrates-explorer" found (agent, command). Specify type explicitly: resolve("socrates-explorer", version, "command")',
    );

    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    const stderr = output.stderr();
    expect(stderr).toContain('Multiple definitions named');
    // The hint must name commands that actually exist — exec run has no
    // --type flag; the typed subcommands are the disambiguation mechanism.
    expect(stderr).toContain('ulu exec agent socrates-explorer -t <target>');
    expect(stderr).toContain('ulu exec command socrates-explorer <target>');
    expect(stderr).not.toContain('exec workflow');
    expect(stderr).not.toContain('exec pipeline');
    expect(stderr).not.toContain('--type');
    expect(stderr).not.toContain('ANTHROPIC_API_KEY');
    output.restore();
  });

  it('should filter ambiguous-name type list to known definition types', () => {
    const output = captureOutput();
    const error = new ConfigurationError(
      'Multiple definitions named "x" found (agent, command, garbage). Specify type explicitly: resolve("x", version, "command")',
    );

    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    const stderr = output.stderr();
    expect(stderr).toContain('ulu exec agent x -t <target>');
    expect(stderr).toContain('ulu exec command x <target>');
    // The raw error line legitimately echoes "garbage" — only the HINT must
    // filter it: no suggested invocation may carry an unknown type.
    expect(stderr).not.toMatch(/ulu exec \S*garbage/);
    output.restore();
  });

  it('should handle ConfigurationError without any hint for unrelated messages', () => {
    const output = captureOutput();
    const error = new ConfigurationError(
      'Invalid definition name: "../etc/passwd"',
    );

    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Invalid definition name');
    expect(output.stderr()).not.toContain('ANTHROPIC_API_KEY');
    expect(output.stderr()).not.toContain('--type');
    output.restore();
  });

  it('should handle ModelNotFoundError', () => {
    const output = captureOutput();
    const error = new ModelNotFoundError('Model "bad-model" not found');

    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('bad-model');
    expect(output.stderr()).toContain('haiku, sonnet, opus');
    output.restore();
  });

  it('should handle PreflightError', () => {
    const output = captureOutput();
    const error = new PreflightError(
      'Target directory not found',
      'target-exists',
    );

    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Pre-flight check');
    expect(output.stderr()).toContain('target-exists');
    output.restore();
  });

  it('should handle PreflightError with details in debug mode', () => {
    const output = captureOutput();
    const error = new PreflightError('Check failed', 'api-key', {
      checked: true,
    });

    expect(() => handleCoreError(error, { json: false, debug: true })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Details:');
    output.restore();
  });

  it('should handle ParseError with debug preview', () => {
    const output = captureOutput();
    const error = new ParseError('Failed to parse JSON', '{"broken');

    expect(() => handleCoreError(error, { json: false, debug: true })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Content preview:');
    expect(output.stderr()).toContain('{"broken');
    output.restore();
  });

  it('should handle ParseError without debug showing hint', () => {
    const output = captureOutput();
    const error = new ParseError('Failed to parse');

    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('--debug');
    output.restore();
  });

  it('should handle SubmissionError with code', () => {
    const output = captureOutput();
    const error = new CoreSubmissionError('Schema invalid', 'SCHEMA_ERROR');

    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Schema invalid');
    expect(output.stderr()).toContain('SCHEMA_ERROR');
    output.restore();
  });

  it('should handle ExecutionError', () => {
    const output = captureOutput();
    const error = new ExecutionError('Agent timed out');

    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Agent timed out');
    expect(output.stderr()).toContain('target path');
    output.restore();
  });

  it('should handle ExecutionError with partial result in debug', () => {
    const output = captureOutput();
    const error = new ExecutionError('Failed mid-execution', { score: 42 });

    expect(() => handleCoreError(error, { json: false, debug: true })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Partial result:');
    output.restore();
  });

  it('should handle WorkflowError', () => {
    const output = captureOutput();
    const error = new WorkflowError('Phase 2 failed');

    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Phase 2 failed');
    output.restore();
  });

  it('should handle PipelineError', () => {
    const output = captureOutput();
    const error = new PipelineError('Pipeline aborted');

    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Pipeline aborted');
    output.restore();
  });

  it('should handle generic UluOpsError', () => {
    const output = captureOutput();
    const error = new UluOpsError('Unknown SDK error');

    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('Unknown SDK error');
    output.restore();
  });

  it('should exit 4 on IntegrityError (yaml) with expected/actual + refusal', () => {
    const output = captureOutput();
    const error = new IntegrityError(
      'pinned hash mismatch',
      'yaml',
      'a',
      '1.0.0',
      'sha256:aaa',
      'sha256:bbb',
    );

    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(4)',
    );
    const err = output.stderr();
    expect(err).toContain('execution refused');
    expect(err).toContain('sha256:aaa');
    expect(err).toContain('sha256:bbb');
    output.restore();
  });

  it('should exit 4 on IntegrityError (unavailable) with a clear hint', () => {
    const output = captureOutput();
    const error = new IntegrityError(
      'no rendered prompt',
      'unavailable',
      'wf',
      '1.0.0',
      'sha256:ccc',
    );

    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(4)',
    );
    expect(output.stderr().toLowerCase()).toContain('omit --prompt-hash');
    output.restore();
  });

  it('should emit IntegrityError as JSON in json mode (still exit 4)', () => {
    const output = captureOutput();
    const error = new IntegrityError(
      'pinned hash mismatch',
      'prompt',
      'a',
      '1.0.0',
      'sha256:aaa',
      'sha256:bbb',
    );

    expect(() => handleCoreError(error, { json: true, debug: false })).toThrow(
      'process.exit(4)',
    );
    expect(output.stderr()).toContain('"kind"');
    output.restore();
  });

  it('should fall through to generic handler for non-SDK errors', () => {
    const output = captureOutput();
    const error = new Error('ECONNREFUSED');

    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('ECONNREFUSED');
    output.restore();
  });

  it('should render upgrade box for SubscriptionRequiredError with definition', () => {
    const output = captureOutput();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const error = new (SubscriptionRequiredError as any)(
      'Subscription required',
      {
        definition: { name: 'code-validator', displayName: 'Code Validator' },
        requiredTier: 'professional',
        currentTier: 'free',
      },
    );

    expect(() => handleCoreError(error, { json: false, debug: false })).toThrow(
      'process.exit(1)',
    );
    expect(output.stderr()).toContain('"Code Validator"');
    expect(output.stderr()).toContain('professional');
    expect(output.stderr()).toContain('Upgrade to');
    expect(output.stderr()).toContain('uluops.ai/upgrade');
    output.restore();
  });

  it('should output JSON for SubscriptionRequiredError in json mode', () => {
    const output = captureOutput();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const error = new (SubscriptionRequiredError as any)(
      'Subscription required',
      {
        requiredTier: 'pro',
        currentTier: 'free',
      },
    );

    expect(() => handleCoreError(error, { json: true, debug: false })).toThrow(
      'process.exit(1)',
    );
    const parsed = JSON.parse(output.stderr());
    expect(parsed.requiredTier).toBe('pro');
    expect(parsed.currentTier).toBe('free');
    output.restore();
  });
});

describe('org routing (spec §3.4 / D13): --org reaches the clients through the SDK resolver', () => {
  const mockedResolve = vi.mocked(resolveWorkspaceOrg);
  beforeEach(() => {
    mockedOpsClient.mockClear();
    mockedUluOpsClient.mockClear();
    mockedResolve.mockReset();
    vi.mocked(loadOpsConfig).mockReturnValue({
      baseUrl: 'http://localhost:3100',
      credentials: { apiKey: 'ulr_my-key' },
    } as never);
  });

  it('createOpsContext: the resolver is asked with the flag, cwd and env, and its answer becomes orgSlug', () => {
    mockedResolve.mockReturnValue({ org: 'acme', source: 'explicit' });
    const ctx = createOpsContext({ org: 'acme' });
    expect(mockedResolve).toHaveBeenCalledWith({
      explicit: 'acme',
      cwd: process.cwd(),
      env: process.env,
    });
    expect(mockedOpsClient).toHaveBeenCalledWith(
      expect.objectContaining({ orgSlug: 'acme' }),
    );
    expect(ctx.org).toBe('acme');
    expect(ctx.orgSource).toBe('explicit');
    expect(ctx.baseUrl).toBe('http://localhost:3100');
  });

  it('createOpsContext: a workspace answer flows the same way (the CLI does not re-derive it)', () => {
    mockedResolve.mockReturnValue({
      org: 'ulu-labs',
      source: 'workspace',
      path: '/w/.uluops.json',
    });
    const ctx = createOpsContext({});
    expect(mockedOpsClient).toHaveBeenCalledWith(
      expect.objectContaining({ orgSlug: 'ulu-labs' }),
    );
    expect(ctx.orgSource).toBe('workspace');
  });

  it('createOpsContext: personal → orgSlug undefined (control: the key is not set to a value)', () => {
    mockedResolve.mockReturnValue({ org: undefined, source: 'personal' });
    const ctx = createOpsContext({});
    const cfg = mockedOpsClient.mock.calls[0]![0] as Record<string, unknown>;
    expect(cfg.orgSlug).toBeUndefined();
    expect(ctx.org).toBeUndefined();
  });

  it("createOpsContext: a malformed/forbidden workspace file is a loud exit with the resolver's message", () => {
    mockedResolve.mockImplementation(() => {
      throw new Error(
        'Refusing .uluops.json at /w/.uluops.json: it may carry only "org"',
      );
    });
    expect(() => createOpsContext({})).toThrow('process.exit(1)');
  });

  it('createCoreContext (ulu exec): the resolved org is handed to core as orgSlug; absent when personal', () => {
    mockedResolve.mockReturnValue({ org: 'ulu-labs', source: 'env' });
    createCoreContext({ org: undefined, tracking: true });
    expect(mockedUluOpsClient).toHaveBeenCalledWith(
      expect.objectContaining({ orgSlug: 'ulu-labs' }),
    );
    mockedUluOpsClient.mockClear();
    mockedResolve.mockReturnValue({ org: undefined, source: 'personal' });
    createCoreContext({ tracking: true });
    const cfg = mockedUluOpsClient.mock.calls[0]![0] as Record<string, unknown>;
    expect('orgSlug' in cfg).toBe(false);
  });
});

describe('org routing for registry commands (ulu def/versions/forks/deps/models/…)', () => {
  // Until 0.33.0 createRegistryContext never resolved an org: --org, .uluops.json and
  // ULUOPS_ORG_SLUG were inert for every registry command, so a definition write ignored the org
  // the README says it acts in (consumer-validate, docs-validator, 2026-10-04). registry-sdk 0.58
  // sends the org only on definition writes; reads carry none, so this changes writes only.
  const mockedResolve = vi.mocked(resolveWorkspaceOrg);
  beforeEach(() => {
    mockedRegistryClient.mockClear();
    mockedResolve.mockReset();
    vi.mocked(loadOpsConfig).mockReturnValue({
      baseUrl: 'http://localhost:3100',
      debug: false,
      credentials: {},
    } as never);
    vi.mocked(loadRegistryConfig).mockReturnValue({
      baseUrl: 'http://localhost:3200',
      authBaseUrl: 'http://localhost:3100',
      debug: false,
      credentials: { apiKey: 'ulr_test-key' },
    } as never);
  });

  it('the resolved org (flag, workspace or env) becomes the client orgSlug', () => {
    mockedResolve.mockReturnValue({ org: 'acme', source: 'explicit' });
    createRegistryContext({ org: 'acme' });
    expect(mockedResolve).toHaveBeenCalledWith({
      explicit: 'acme',
      cwd: process.cwd(),
      env: process.env,
    });
    expect(mockedRegistryClient).toHaveBeenCalledWith(
      expect.objectContaining({ orgSlug: 'acme' }),
    );
  });

  it('CONTROL — personal: no orgSlug key on the client config', () => {
    mockedResolve.mockReturnValue({ org: undefined, source: 'personal' });
    createRegistryContext({});
    const cfg = mockedRegistryClient.mock.calls[0]![0] as Record<
      string,
      unknown
    >;
    expect('orgSlug' in cfg).toBe(false);
  });
});

describe('handleOpsError — re-home refusals (review fold, 2026-09-15)', () => {
  it('402 PROJECT_LIMIT gets a cap hint, not the "Subscription required" box (dx-validator)', () => {
    const output = captureOutput();
    expect(() =>
      handleOpsError(
        new OpsApiError(
          402,
          'Target org "ulu-labs" is at its project cap',
          'PROJECT_LIMIT',
        ),
        { json: false, debug: false },
      ),
    ).toThrow('process.exit(1)');
    expect(output.stderr()).toContain('reached its project limit');
    expect(output.stderr()).not.toContain('Subscription required');
    output.restore();
    const box = captureOutput();
    expect(() =>
      handleOpsError(new OpsApiError(402, 'tier', 'SUBSCRIPTION_REQUIRED'), {
        json: false,
        debug: false,
      }),
    ).toThrow('process.exit(1)');
    expect(box.stderr()).toContain('Subscription required');
    box.restore();
  });

  it('409 reasons get their hint (they were gated to 400 only); 410 names the target org; 403 org codes explain --org', () => {
    const cases: Array<[OpsApiError, RegExp]> = [
      [
        new OpsApiError(409, 'name taken', 'CONFLICT', {
          reason: 'name_collision',
        }),
        /already exists in the target org/,
      ],
      [
        new OpsApiError(409, 'reserved', 'CONFLICT', {
          reason: 'rehomed_away_conflict',
        }),
        /reserved this name/,
      ],
      [
        new OpsApiError(410, 'moved', 'PROJECT_REHOMED', {
          project_id: 'p',
          target_org: { id: 't', slug: 'acme-successor' },
        }),
        /--org acme-successor/,
      ],
      [
        new OpsApiError(403, 'no', 'INSUFFICIENT_ORG_ROLE'),
        /Do NOT retry without --org/,
      ],
      [new OpsApiError(403, 'no', 'ORG_ACCESS_DENIED'), /TARGET \(--to\)/],
      [new OpsApiError(403, 'no', 'SESSION_REQUIRED'), /ulu auth login/],
    ];
    for (const [err, re] of cases) {
      const output = captureOutput();
      expect(() => handleOpsError(err, { json: false, debug: false })).toThrow(
        'process.exit(1)',
      );
      expect(output.stderr()).toMatch(re);
      output.restore();
    }
  });

  // OD-AT (tier-rate-limits spec 0.3.18 §2, row A-cli). The SDK takes credentials
  // from --api-key, then ULUOPS_API_KEY, then the stored profile, so `ulu auth
  // login` alone leaves a flag or env key in charge. The hint is one static text
  // whatever the key's source, never echoes argv, and is absent under --json.
  it('SESSION_REQUIRED names login, --api-key, env -u ULUOPS_API_KEY and the consequence; never echoes argv; no hint under --json', () => {
    const secret = 'uluops_sk_ARGV_CANARY_7f3e';
    const argv = process.argv;
    process.argv = [...argv, '--api-key', secret];
    try {
      const err = new OpsApiError(
        403,
        'This action requires a signed-in session. Sign in and retry without an API key.',
        'SESSION_REQUIRED',
      );

      const human = captureOutput();
      expect(() => handleOpsError(err, { json: false, debug: false })).toThrow(
        'process.exit(1)',
      );
      const text = human.stderr() + human.stdout();
      human.restore();
      expect(text).toContain('ulu auth login');
      expect(text).toContain('--api-key');
      expect(text).toContain('env -u ULUOPS_API_KEY');
      expect(text).toContain('Remove-Item Env:ULUOPS_API_KEY');
      expect(text).toMatch(
        /If you are changing your password: it ends every session and deletes every API key, the one in ULUOPS_API_KEY included/,
      );
      // `ulu auth login` has no two-factor path (run #24 P6): the hint must not dead-end there.
      expect(text).toMatch(/two-factor sign-in.*sign in on the web/);
      // The conditional cases come before the steps, one per line: readers stop at the first
      // command (consumer-validate: bored-observer B-1, dx-validator 1).
      const hint = text.slice(text.indexOf('Hint:'));
      const at = (s: string): number => hint.indexOf(s);
      expect(at('Two-factor accounts')).toBeGreaterThan(-1);
      expect(at('Two-factor accounts')).toBeLessThan(
        at('Otherwise: run "ulu auth login"'),
      );
      expect(at('If you are changing your password')).toBeLessThan(
        at('Otherwise: run "ulu auth login"'),
      );
      // A .env file refills an unset ULUOPS_API_KEY (sdk-core loadEnvFiles, override:false), so the
      // hint names it (consumer-validate: wittgenstein CGC-2; shown live 2026-11-15).
      expect(hint).toMatch(/\.\/\.env or ~\/\.uluops\/\.env refills it/);
      expect(
        hint.split('\n').filter((l) => l.trim().length > 0).length,
      ).toBeGreaterThanOrEqual(4);
      expect(text).not.toContain(secret);

      const json = captureOutput();
      expect(() => handleOpsError(err, { json: true, debug: false })).toThrow(
        'process.exit(1)',
      );
      const jsonText = json.stderr() + json.stdout();
      json.restore();
      expect(jsonText).toContain('Sign in and retry without an API key.');
      expect(jsonText).not.toContain('Hint');
      expect(jsonText).not.toContain('env -u');
      expect(jsonText).not.toContain(secret);
    } finally {
      process.argv = argv;
    }
  });
});
