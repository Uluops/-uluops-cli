/**
 * `ulu artifact describe` (0.48.0; effectiveness-analytics spec v0.4.3 §4.2, D57; checklist P3-8).
 *
 * Prints one run-artifact object, built by the shared `@uluops/sdk-core/artifacts` functions:
 * the canonical `repo`, the repo-relative `path`, the `hash` at this moment, and `revisionOf`.
 * It is what prompt-driven writers (skills, generated commands) paste into `save_run`: a model
 * must never compute a hash or spell a repo itself, and sdk-core has no `bin`, so this command is
 * how those writers reach the one implementation.
 *
 * Run it BEFORE the agent starts. The hash is the revision at spawn (D15): an object described
 * after the review describes a different revision than the one reviewed.
 *
 * Local only: it reads the filesystem and git, and makes no request, so it needs no API key.
 */

import {
  ARTIFACT_KINDS,
  ArtifactDescribeError,
  type ArtifactKind,
  describeArtifact,
} from '@uluops/sdk-core/artifacts';
import type { Command } from 'commander';
import { exitWithError } from '../utils.js';

const ROLES = ['primary', 'context', 'modified'] as const;
const KIND_SOURCES = ['caller', 'harness', 'model'] as const;

/** @internal Exported for unit testing only. */
export interface DescribeOptions {
  kind?: string;
  revisionOf?: string;
  /** `--no-revision`: link no predecessor, even when the versioned-filename convention finds one. */
  revision?: boolean;
  role?: string;
  kindSource?: string;
}

function oneOf<T extends string>(
  value: string | undefined,
  allowed: readonly T[],
  flag: string,
  fallback?: T,
): T {
  if (value === undefined) {
    if (fallback !== undefined) return fallback;
    exitWithError(`${flag} is required: one of ${allowed.join(', ')}`);
  }
  if (!(allowed as readonly string[]).includes(value))
    exitWithError(
      `${flag} must be one of ${allowed.join(', ')} (got '${value}')`,
    );
  return value as T;
}

/**
 * The artifact object for `target`, as `ulu artifact describe` prints it.
 *
 * @internal Exported for unit testing only.
 */
export async function describeTarget(
  target: string,
  options: DescribeOptions,
): Promise<object> {
  const kind = oneOf<ArtifactKind>(options.kind, ARTIFACT_KINDS, '--kind');
  const role = oneOf(options.role, ROLES, '--role', 'primary');
  const kindSource = oneOf(
    options.kindSource,
    KIND_SOURCES,
    '--kind-source',
    'caller',
  );
  if (options.revisionOf !== undefined && options.revision === false)
    exitWithError('--revision-of and --no-revision contradict each other');
  const revisionOf =
    options.revisionOf ?? (options.revision === false ? null : 'convention');
  try {
    return await describeArtifact({
      target,
      kind,
      kindSource,
      role,
      revisionOf,
    });
  } catch (error) {
    if (error instanceof ArtifactDescribeError) exitWithError(error.message);
    throw error;
  }
}

export function registerArtifactCommands(program: Command): void {
  const artifact = program
    .command('artifact')
    .description(
      'Describe what a run reviewed, for the tracker (local; no API key)',
    );

  artifact
    .command('describe <path>')
    .description(
      'Print the run-artifact object for a file or directory: paste it verbatim into save_run',
    )
    .option(
      '--kind <kind>',
      `What the artifact is: ${ARTIFACT_KINDS.join(', ')}`,
    )
    .option(
      '--revision-of <path>',
      'The predecessor, named by you (default: the -vMAJ_MIN_PATCH filename convention)',
    )
    .option(
      '--no-revision',
      'Link no predecessor, even when the filename convention finds one',
    )
    .option(
      '--role <role>',
      `primary (judged), context (read, not judged) or modified (changed by an executor); default primary`,
    )
    .option(
      '--kind-source <source>',
      'Who chose the kind: caller (default), harness or model',
    )
    .addHelpText(
      'after',
      `
Run it BEFORE the agent starts: the hash is the revision at spawn.
The output is the API's camelCase object; save_run accepts it as printed.
A path that does not exist or cannot be read still prints an object, with
"hash": null and a "hashError", and a warning on stderr; the exit code is 0.
Outside git there is no repository root: "repo" is "local:<sha256 of the
parent directory>" and "path" is the target's own name (also for "."). A
local: repo never counts toward the public analytics.

Examples:
  $ ulu artifact describe specs/drafts/x-spec-v0_4_3.md --kind spec
  $ ulu artifact describe . --kind code          # the repository root: path "."
  $ ulu artifact describe src/auth --kind code --role context`,
    )
    .action(async (target: string, options: DescribeOptions) => {
      const decl = (await describeTarget(target, options)) as {
        hash?: string | null;
        hashError?: string | null;
      };
      // A target that cannot be hashed is still an artifact (the tracker accepts it with hashError), so
      // this exits 0. But on a command line it is usually a typo, so say so where a person will see it.
      if (decl.hash == null && decl.hashError)
        process.stderr.write(
          `Warning: ${decl.hashError}: the object has no hash. Check the path before pasting it.\n`,
        );
      process.stdout.write(`${JSON.stringify(decl, null, 2)}\n`);
    });
}
