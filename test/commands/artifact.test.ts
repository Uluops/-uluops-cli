/**
 * `ulu artifact describe` (0.48.0; checklist P3-8). Real git repositories: the command is a thin
 * wrapper over @uluops/sdk-core/artifacts, and what it must get right is the object it prints.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describeTarget } from '../../src/commands/artifact.js';

let repo = '';
beforeAll(() => {
  repo = realpathSync(mkdtempSync(join(tmpdir(), 'cli-artifact-')));
  execFileSync('git', ['-C', repo, 'init', '-q']);
  execFileSync('git', ['-C', repo, 'remote', 'add', 'origin', 'https://github.com/Uluops/Demo.git']);
  mkdirSync(join(repo, 'specs'), { recursive: true });
  writeFileSync(join(repo, 'specs', 'x-spec-v0_1_0.md'), 'one\n');
  writeFileSync(join(repo, 'specs', 'x-spec-v0_2_0.md'), 'two\n');
});
afterAll(() => rmSync(repo, { recursive: true, force: true }));

describe('ulu artifact describe', () => {
  it('prints the canonical object, with the convention predecessor by default', async () => {
    expect(await describeTarget(join(repo, 'specs', 'x-spec-v0_2_0.md'), { kind: 'spec' })).toEqual({
      kind: 'spec', kindSource: 'caller', repo: 'github.com/uluops/demo', path: 'specs/x-spec-v0_2_0.md',
      hash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/), revisionOf: 'specs/x-spec-v0_1_0.md', revisionOfSource: 'convention', role: 'primary',
    });
  });

  it('--no-revision links nothing; --revision-of is the caller\'s; --role and --kind-source pass through', async () => {
    expect(await describeTarget(join(repo, 'specs', 'x-spec-v0_2_0.md'), { kind: 'spec', revision: false })).not.toHaveProperty('revisionOf');
    expect(await describeTarget(join(repo, 'specs', 'x-spec-v0_1_0.md'), { kind: 'spec', revisionOf: join(repo, 'specs', 'x-spec-v0_2_0.md'), role: 'context', kindSource: 'harness' }))
      .toMatchObject({ revisionOf: 'specs/x-spec-v0_2_0.md', revisionOfSource: 'caller', role: 'context', kindSource: 'harness' });
  });

  it('the repository root is path "."', async () => {
    expect(await describeTarget(repo, { kind: 'code' })).toMatchObject({ path: '.', hash: expect.stringMatching(/^tree:/) });
  });

  it('refuses a missing or invalid --kind, a bad --role, and contradictory revision flags', async () => {
    const f = join(repo, 'specs', 'x-spec-v0_2_0.md');
    await expect(describeTarget(f, {})).rejects.toThrow(/process\.exit/);
    await expect(describeTarget(f, { kind: 'unknown' })).rejects.toThrow(/process\.exit/);
    await expect(describeTarget(f, { kind: 'spec', role: 'judge' })).rejects.toThrow(/process\.exit/);
    await expect(describeTarget(f, { kind: 'spec', revisionOf: f, revision: false })).rejects.toThrow(/process\.exit/);
  });
});
