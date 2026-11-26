#!/usr/bin/env node
// Load .env files early so all SDK contexts see them
import { loadEnvFiles } from '@uluops/ops-sdk';
import { Command } from 'commander';
import { registerAnalyticsCommands } from './commands/analytics.js';
import { registerArtifactCommands } from './commands/artifact.js';
// Ops commands
import { registerAuthCommands } from './commands/auth.js';
// Infrastructure commands
import { registerCompletionCommands } from './commands/completion.js';
// Registry commands
import { registerDefinitionCommands } from './commands/definitions.js';
import { registerDepsCommands } from './commands/deps.js';
// Core SDK commands
import {
  guardShadowedVersionFlag,
  registerExecCommands,
  reorderInheritedExecOptions,
} from './commands/exec.js';
import { registerExecutionCommands } from './commands/executions.js';
import { registerForkCommands } from './commands/forks.js';
import { registerIssueCommands } from './commands/issues.js';
import { registerLanguageCommands } from './commands/languages.js';
import { registerLogCommands } from './commands/log.js';
import { registerModelCommands } from './commands/models.js';
import { registerOrgCommands } from './commands/orgs.js';
import { registerProjectCommands } from './commands/projects.js';
import { registerRunCommands } from './commands/runs.js';
import { registerTaxonomyCommands } from './commands/taxonomy.js';
import { registerTranslationCommands } from './commands/translation.js';
import { registerVersionCommands } from './commands/versions.js';
import { dashNameHint } from './dashNameHint.js';
import { markEnvFileThinkingLevers } from './thinkingLevers.js';
import { getCliVersion } from './version.js';

// Record whether ULUOPS_ORG_SLUG came from the SHELL or from an env FILE before
// `loadEnvFiles()` merges ./.env and ~/.uluops/.env into process.env. The org
// resolver labels both `env`; the operator reads that as "my shell", and a
// `.env` in a checkout (or a machine-wide ~/.uluops/.env) setting the SOURCE
// of a project move deserves its own label (anxiety-reader F3, 2026-09-15).
const orgSlugFromShell = process.env.ULUOPS_ORG_SLUG;
// Same snapshot for the extended-thinking levers (thinking-capability-restore OD-21): core reads the
// merged process.env and cannot tell a shell value from a file value, so the CLI says so itself.
const thinkingFromShell = process.env.ULUOPS_EXTENDED_THINKING;
const thinkingBudgetFromShell = process.env.ULUOPS_THINKING_BUDGET;
loadEnvFiles();
if (
  process.env.ULUOPS_ORG_SLUG !== undefined &&
  orgSlugFromShell !== process.env.ULUOPS_ORG_SLUG
) {
  process.env.ULU_ORG_SLUG_FROM_ENV_FILE = '1';
}
markEnvFileThinkingLevers(thinkingFromShell, thinkingBudgetFromShell);

// Handle EPIPE gracefully (e.g., piping to head, or broken pipe)
process.stdout.on('error', (err) => {
  if (err.code === 'EPIPE') process.exit(0);
  throw err;
});
process.stderr.on('error', (err) => {
  if (err.code === 'EPIPE') process.exit(0);
  throw err;
});

// Handle SIGINT/SIGTERM gracefully (e.g., Ctrl-C during long-running exec)
process.on('SIGINT', () => {
  console.error('\nInterrupted');
  process.exit(130);
});
process.on('SIGTERM', () => {
  process.exit(143);
});

// Global unhandled rejection handler (defense-in-depth)
process.on('unhandledRejection', (reason) => {
  // Honor both the --debug flag and ULUOPS_DEBUG env: captive CI that cannot
  // re-run to add the flag can set the env once and still get the stack.
  const debug =
    process.argv.includes('--debug') || process.env.ULUOPS_DEBUG === 'true';
  // Always surface the error message — it is the one actionable line a captive
  // caller (CI, agent harness) gets, and they often cannot reproduce to add
  // --debug. Only the full stack is gated behind debug mode.
  const message = reason instanceof Error ? reason.message : String(reason);
  console.error(`Error: ${message || 'An unexpected error occurred.'}`);
  if (debug && reason instanceof Error && reason.stack) {
    console.error('\nStack trace:', reason.stack);
  } else if (!debug) {
    console.error('Run with --debug (or ULUOPS_DEBUG=true) for more details.');
  }
  process.exit(1);
});

const version = getCliVersion();

// Opt into the versioned --json envelope (additive; default --json shape is
// unchanged). A convenience alias for `ULU_JSON_SCHEMA=1`; emitJson reads the
// env var as the single source of truth, so set it before any command parses.
if (process.argv.includes('--json-envelope')) {
  process.env.ULU_JSON_SCHEMA = '1';
}

const program = new Command();

program
  .name('ulu')
  .description(
    'UluOps CLI — the operations layer for agentic work: runs, findings, issues and the definition registry',
  )
  .version(version, '-V, --version', 'Output the version number')
  .option('--api-key <key>', 'API key (overrides environment variable)')
  .option('--profile <name>', 'Config profile to use', 'default')
  .option('--base-url <url>', 'API base URL')
  .option(
    '--org <slug>',
    'Org to act in (X-Org-Slug). Default: the nearest .uluops.json above cwd, else ULUOPS_ORG_SLUG, else your personal org',
  )
  .option(
    '--timeout <ms>',
    'Request timeout in milliseconds (default: 30000 for ops/registry, 600000 for exec)',
  )
  .option('--json', 'Output in JSON format for scripting')
  .option(
    '--json-envelope',
    'Wrap --json output in a versioned envelope ({ schema, cliVersion, kind, schemaVersion, data }); same as ULU_JSON_SCHEMA=1',
  )
  .option('--debug', 'Enable debug output')
  .option('-q, --quiet', 'Suppress spinners and non-essential output')
  // Set before the subcommands are registered: commander copies output settings into each
  // subcommand at creation. A name starting with "-" (`ulu log -uluops-cli`) is read as an
  // unknown option; say how to pass it, right under the error (src/dashNameHint.ts).
  .configureOutput({
    outputError: (str, write) => {
      write(str);
      const hint = dashNameHint(str, process.argv.slice(2));
      if (hint) write(hint);
    },
  })
  .showHelpAfterError(true);

// Ops commands
registerAuthCommands(program);
registerProjectCommands(program);
registerOrgCommands(program);
registerLogCommands(program);
registerRunCommands(program);
registerIssueCommands(program);
registerAnalyticsCommands(program);

registerTaxonomyCommands(program);

// Registry commands
registerDefinitionCommands(program);
registerVersionCommands(program);
registerDepsCommands(program);
registerForkCommands(program);
registerModelCommands(program);
registerExecutionCommands(program);
registerTranslationCommands(program);
registerLanguageCommands(program);

// Core SDK commands
registerExecCommands(program);
registerArtifactCommands(program);

// Infrastructure commands
registerCompletionCommands(program);

// Default action when no command is provided
program.action(() => {
  program.help();
});

// Catch the `--version` shadow trap before Commander's immediate version
// handler fires during parse (`exec describe ... --version <v>` would otherwise
// silently print the CLI version and exit 0).
guardShadowedVersionFlag();

// Relocate inherited `ulu exec` options placed after the subcommand so they
// work at the tail (like `--model`), then parse.
program.parse(reorderInheritedExecOptions(process.argv));
