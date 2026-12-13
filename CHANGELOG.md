# Changelog

All notable changes to `@uluops/cli` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [0.49.0] - 2026-12-13

### Changed
- **`@uluops/core` 0.60.2 → 0.61.0, `@uluops/sdk-core` 0.23.0 → 0.24.0, `@uluops/ops-sdk` 7.4.2 → 8.0.0 and `@uluops/registry-sdk` 0.64.5 → 0.66.0** (exact pins, together; one sdk-core in the tree).
  - **ops-sdk argument refusals** (its `InputValidationError`: run payloads, ids, org slugs) are an `OpsApiError` in 8.0.0, so they are printed as API errors: text output gains the "Nothing was sent" hint below, and `--json` prints the structured error, pretty-printed (`name: "ClientRefusedError"`, `message`, `statusCode: 400`, `code: "CLIENT_REFUSED"`, and the Zod issues on `errors`) where it printed one line, `{"error":"InputValidationError: <message>"}`. Both go to stderr. Exit code stays 1.
  - **Refusals before sending:** an id or name of `.` or `..`, registry argument checks, a malformed `ULUOPS_API_KEY` or timeout are refused by the SDK before any request, as `ClientRefusedError` (status 400, code `CLIENT_REFUSED`). An id of `..` used to reach a different endpoint one path segment up.
  - **Hint:** such a refusal now prints "Nothing was sent. Fix the value the message names: a command argument (run the command with --help), or a setting such as ULUOPS_API_KEY." It used to get the server-400 hint ("Check the command arguments"), which presented a refusal as the server's answer. Most refusals reaching it are path or argument checks; a malformed key is usually reported earlier, when the client is built. Matched by error name, not code, so a server 400 that carries the code keeps the 400 hint.
  - **`--timeout` above 2147483647** is now refused (sdk-core's message, which names the value but not the flag); before, every request timed out at once.
  - **Writer stamp:** it reads `cli@0.49.0 core@0.61.0 ops-sdk@8.0.0`, so a save's default idempotency key changes across this upgrade, as for any version change.

### Security
- **`cross-spawn` 7.0.6 → 7.1.2** (lockfile; through `glob` → `foreground-child`). GHSA-ghv9-86vm-4v8m and two sibling advisories (command and argument injection on Windows) flag 7.0.0–7.1.0; published after 0.48.1, so `npm audit --audit-level=high` in `prepublishOnly` refused the release. Same fix as core 0.61.0. Still reported, moderate and below the publish gate: `glob` / `minimatch` advisories whose fix is `glob` 15 (a major).

## [0.48.1] - 2026-11-30

### Changed
- **`@uluops/core` 0.60.0 → 0.60.2, `@uluops/sdk-core` 0.21.0 → 0.23.0, `@uluops/ops-sdk` 7.4.0 → 7.4.2 and `@uluops/registry-sdk` 0.64.3 → 0.64.5** (exact pins, together; one sdk-core in the tree).
  - **What the CLI gains:** sdk-core 0.21.1's fix. `ulu artifact describe` and `ulu exec --kind` no longer refuse a target reached through a symlink: on macOS that is everything under `/tmp` and `/var`, and anywhere it is a symlinked checkout. On 0.48.0 that failed with `target '…' is not inside its repository root`. This closes tracker `13cd12d7` for the CLI.
  - **Unchanged:** the 0.22.0 and 0.23.0 changes are to `describeRegistryArtifact` (an `org` and a `previousVersion` option for registry definitions), which the CLI does not call. `ulu artifact describe` output for a file or directory is unchanged, byte for byte.
  - **Writer stamp:** it reads `cli@0.48.1 core@0.60.2 ops-sdk@7.4.2`, so a save's default idempotency key changes across this upgrade, as for any version change.

## [0.48.0] - 2026-11-26

### Added
- **`ulu artifact describe <path> --kind <kind>`** (effectiveness-analytics spec v0.4.3 §4.2, D57; checklist P3-8). Prints the run-artifact object for a file or directory, from `@uluops/sdk-core/artifacts`: the canonical `repo`, the repo-relative `path` (`.` for a repository root, D65), the `hash` now, and `revisionOf` from the versioned-filename convention (`--revision-of` names it, `--no-revision` drops it). It is what prompt-driven writers paste into `save_run`: sdk-core has no `bin`, and a model must not compute a hash. Local only, no API key. Verified live: a pasted object read back from the tracker field-equal, with the same hash.
- **`ulu exec --kind <kind>`** (checklist P3-6). Passes `artifactKind` to core, so each review agent declares the target as its artifact, hashed when it starts. A kind the tracker would refuse is rejected while the flags are parsed, before credentials or the project are resolved.
- `ulu artifact describe` warns on stderr when the target cannot be hashed (usually a typo) and still exits 0, and its help explains `local:` repos outside git. *(Pre-publish dx-validator run, tracker `-uluops-cli` run #29.)*
- **Writer stamp** (D56, D66; checklist P3-9). `ulu runs save` and `ulu runs validate` append `cli@<version>` to the file's `writer`; `ulu exec` sets it on core, so a tracked execution reads `cli@0.48.0 core@0.60.0 ops-sdk@7.4.0`.

### Changed
- **`ulu runs save` sends run artifacts, instance fields and finding references** (`artifacts`, `agents[].stageRole` and the rest, `recommendations[].agentRef` / `.artifact`, `writer`, `purpose`), and `ulu runs details` shows what the tracker stored, through ops-sdk 7.4.0, which dropped every one of them until now.
- **`@uluops/core` 0.59.0 → 0.60.0, `@uluops/ops-sdk` 7.3.1 → 7.4.0, `@uluops/sdk-core` 0.20.0 → 0.21.0, `@uluops/registry-sdk` 0.64.2 → 0.64.3** (exact pins, together: one copy of each in the tree, because sdk-core's error guards are `instanceof` checks).

- **Help text for `runs`, `runs details`, `runs save`, `issues`, `analytics` and `exec --no-tracking` uses the product's nouns (runs, findings, issues, decisions) instead of "validation".** UluOps is no longer described as a validation product, and the CLI's own `--help` still was; `recommendations` is a legacy wire key, not the noun. Printed help only: no flag, command or exit code changes, and `runs validate` / `def validate` (schema dry-runs) keep their names. `--no-tracking` now reads "Do not save the run to the tracker", in `exec --help`, the inherited-options block every `exec` subcommand prints, and the README option table; two README example comments say "run" instead of "validation run". A test walks every command and option description and fails on the word "validation". Source: agent-read surface census 2026-11-20 (`uluops-specifications/brand/marketing/agent-read-surface-census-2026-11-20.md`, E1-E6).

## [0.47.1] - 2026-11-15

### Changed

- **`ulu auth change-password` with an API key is refused from ops-api's next release (`403 SESSION_REQUIRED`), and the hint now says exactly what to do.** `set-password` and `api-keys create`/`rotate` already were. Applies to you if you change passwords or mint keys from the CLI with an API key.
  - **What to do:** `ulu auth login`, then rerun without `--api-key` and with `ULUOPS_API_KEY` unset (`env -u ULUOPS_API_KEY ulu …`; PowerShell `Remove-Item Env:ULUOPS_API_KEY`). The CLI sends `--api-key`, then `ULUOPS_API_KEY`, then the stored profile, so after a login a key in the flag or the environment is still the one used; the old hint ("run `ulu auth login` and retry") resent it.
  - **Two-factor accounts:** `ulu auth login` has no TOTP or passkey step, so the hint sends them to the web instead. A browser login for the CLI (`ulu auth login --web`) is being specified.
  - **The hint** is one static text whatever the key's source, one line per case with the two-factor and password-change cases before the steps, and never echoes the command line (which may hold the key). A password change ends every session and deletes every API key; the hint says so only for that case. `--json` output is unchanged: the server's error, no hint.
  - **A `.env` file refills an unset key.** The CLI loads `./.env` and `~/.uluops/.env` into any variable the shell has not set, so `env -u ULUOPS_API_KEY` does not remove a key kept there; the hint, the README and `reset-password`'s refusal say to remove that line too (shown against production 2026-11-15).
  - **`ulu auth login` on a two-factor account** says the CLI cannot complete two-factor sign-in yet and points to an API key and the web, instead of printing the SDK's "complete it with loginWithTotp(…)", a library method no command offers.
  - **`reset-password`** refusing an API key passed as `--token` now names the same steps. `set-password` and `change-password` `--help` say they need a signed-in session, and `change-password` and `reset-password` `--help` say they end every session and delete every API key, so the warning is there before the action, not only on a refusal.
- **README:** a "Commands that need a signed-in session" section and a `403 SESSION_REQUIRED` row in Error Handling; the credential priority chain is corrected (it listed the stored profile twice and the `.env` file last, though `.env` only fills environment variables the shell has not set) and names `ULUOPS_SESSION_TOKEN`; `ulu auth login`'s limits are stated (no two-factor step; it ends your other sessions; it replaces the stored profile entry). "Which org a command acts in" is a sentence, the resolution order as a list, and one bullet per exception, and the flags have their own heading (the 0.33.0 history sentence is left to its CHANGELOG entry). "Security warnings" is a sentence and one line per notice, and the Features list points to it instead of restating it. The leading-`-` project-name note is a sentence and a list. The `projects rehome` paragraph is one line (what the move does to the old address); its prompt, success line and per-refusal hints already say the rest at the moment they apply. The `orgs audit-feed` paragraph is one sentence. `ulu log`'s "Which project" paragraph and its shared-checkout note are three sentences. "Reading the stream", "Reading `--stat`" and `--orgs` are each one sentence and an example of real output (names replaced), pointing to `ulu log --help` for every line form. "Repairing rejected analysis" opens with two sentences, says how to send the file and what the modes do in two more beside the mode table (the echo-mismatch paragraph is dropped: exit `5` has its row in the exit-codes table), the v0.13.0 `issues history --json` and `deps get` callouts are dropped (the 0.13.0 entry carries them; `--tree` stays in the deps command list and its example), and the Models section says its data comes from models.dev in place of the providers note, and the exec callouts are dropped (tracking and analysis notices, parent-option placement, named project, safety advisories, run completeness, concurrency, integrity pins): the CLI prints each message with its fix when it applies, and `-c`, `--no-safety-warnings`, `--hash`/`--prompt-hash` (exit `4`) and `ULUOPS_MAX_CONCURRENCY` stay in the option and environment tables, and the OpenRouter paragraph is two sentences, privacy first, and Cost, "When OpenRouter refuses" Shell access and Pipeline steps are one sentence each, the legacy-upgrade paragraph is cut to its one caution (a write whose response fails validation may have committed), and the scripted-delete callout, the "pin kind + schemaVersion" paragraph and the maintainers' `--json`-shape steps are dropped (the refusal names `--yes`; the steps live in `src/formatters/json.ts`'s header), and each exit code is one clause, and the `runs update --score` note above it is removed.
- Internal record: tier-rate-limits spec 0.3.18 OD-AT; tracker `tier-rate-limits-spec` run #24 and `-uluops-cli` consumer-validate.

## [0.47.0] - 2026-11-08

### Changed

- **`@uluops/core` 0.58.1 → 0.59.0: a run that could not judge is reported as `INVALID`** (ADL S2b spec v0.3.16, OQ-47a–c). An agent whose own `run` auto-fail fired decides `INVALID` with category `invalid` and a `null` score; a command or workflow with an INVALID child decides `INVALID` (INVALID dominates at every container, ruled 2026-11-08). What `ulu exec` shows for it, with no CLI code change (census 2026-11-08 of every `decisionCategory` and `score` read in `src/`):
  - the pass marker is **✗**: `passMarker` passes only category `positive`;
  - no `Score:` line, and the batch average leaves the agent out: every score display already guards `!= null`;
  - **`--features-list` writes `"score": null`** for an INVALID validator. That field was always a number for validators before; a consumer of the features file that does arithmetic on it must handle `null`. This is the one semantics-without-signature change in this release;
  - **exit codes:** the rule is unchanged, since a verdict is still not an exit code for agents, commands and workflows, and pipeline exit 3 still keys on `FAIL`. But **a pipeline can now reach `FAIL` and exit 3 through an INVALID member**: core's `judgeGate` counts an invalid member as a gate cause at every decision key, `ignore` included. This is how core 0.59.0 behaves. The PDL spec and rules side (tokens, `pdl-rules.ts`, the rendered pipeline commands) is deferred past S2b-5 (spec OQ-49), and that does not change this behaviour.
- **`@uluops/ops-sdk` 7.3.0 → 7.3.1, `@uluops/registry-sdk` 0.64.1 → 0.64.2, `@uluops/sdk-core` 0.19.0 → 0.20.0** (exact). All four now agree on sdk-core 0.20.0, so the install holds one copy (`npm ls @uluops/sdk-core`: `deduped`).

## [0.46.0] - 2026-11-03

> **There is no 0.45.0.** It was published on 2026-11-03 by mistake from `8d60e8e`, an
> intermediate commit with the rejection lines and the ops-sdk/core bumps but none of
> `runs update` repair, `runs validate`'s report or the review fixes below. It was unpublished
> within minutes. npm never reuses a version number, so this release is 0.46.0, and this entry
> covers everything since 0.44.0.


### Added

- **A save that kept the run but rejected some analysis now says so.** Since ops-api R2
  (2026-11-03) the tracker keeps a run whose analysis is partly invalid and rejects the offending
  agent's analysis as a unit, instead of refusing the whole save. After `ulu runs save` and every
  `ulu exec` (agent, command, workflow, pipeline), the cli prints one line per rejection with the
  server's issues under it (at most 5; `--json` has all the server sent), then a closing line:

  ```
  Analysis rejected for agent-h: entry_invalid (1 record, 1 summary)
    records[1].data: analysis blob exceeds 8 levels of nesting
  The run is saved, but not the analysis above: each rejected agent's analysis was dropped whole, including entries the issues do not name. Submitting again creates a second run. Repair it on the same run with `ulu runs update my-proj -n 1 --file <analysis.json>`, sending each rejected agent's complete records and summary and nothing for the other agents (add --preview to see the change first).
  ```

  Before this, both printed a plain success (`Run #N saved successfully`, or the dashboard link),
  so the missing analysis went unnoticed.
  - **Not a tracking failure, and the exit code stays `0`** (Alex, 2026-11-03, after the F1
    ruling that `trackingFailed` means "the run was not saved"). `Run not recorded:` still means
    only that.
  - **Under `--json`, stdout is unchanged (the JSON) and the same lines go to stderr**, so a caller
    reading only `.run` or the decision still sees them. The JSON gains the field
    (`analysisWrite.rejected` on `runs save`, `analysisRejected` on exec) through the bumps below:
    on 0.44.0 ops-sdk 7.1.0 stripped it and core 0.57.0 did not map it.
  - The repair command names the run: on `runs save` from the save's echo; on exec from core
    0.58.1's `trackedRun`, with a pointer to the Dashboard link when the result carries none.
    `ulu runs latest` is not a substitute: on a busy project it can name another run, and an
    analysis update there succeeds and repairs nothing.
  - **A dedup replay** (an identical resubmission) returns the original save's rejections; the
    closing line then says so, and that this input was not applied, instead of reading as a verdict
    on the new input.
  - The `units_omitted` row (the server lists at most 20 rejected units) prints as the count of
    units it stands for, not as "unattributed entries".
  - Agent names, reasons and issues are server text: escape sequences are stripped and newlines
    collapse to a space, so a name cannot forge a second line.

  Spec: `analysis-never-loses-the-run` §3.5, R3.
- **`ulu runs update` repairs analysis.** The `--file` / `--stdin` JSON now takes
  `analysis_records`, `analysis_summary` and `record_write_mode` beside `agents`, with the
  `runs save` field names (snake_case or camelCase), so a rejected agent's analysis can be added to
  the run it belongs to. Before, the file took `agents` only, and the only repair writers were
  ops-mcp `update_run` and ops-sdk `runs.update`. New flags:
  - `--record-mode replace|merge` (default `replace`, as in the SDK and the API). `replace`
    supersedes the named agents' records and retires any of theirs the file leaves out; `merge`
    supersedes only the record ids sent.
  - `--preview`: the server's write plan per agent (create / supersede / retire, with the record ids
    it would retire). Writes nothing. Analysis only: `--score`, `--passed` and `agents` are refused.
  - `--allow-retire`: write a replace update that retires records. Deliberately not `-y/--yes`,
    which elsewhere in this cli means "skip confirmation" and would be appended by reflex (Alex,
    2026-11-03).

  **Every analysis write is previewed first** (one extra read-only request), for two reasons:
  - **A replace write that would retire records is refused**, naming the ids and the cost of each
    way forward, unless `--allow-retire`. With it, the retired ids are printed after the write
    (`Retired (--allow-retire): …`; `retiredRecordIds` in `--json`). A rejected agent has no stored
    rows, so its repair retires nothing and passes. The same command against an agent that has rows
    would otherwise retire its analysis by omission, with nothing on screen saying which.
  - **ops-sdk checks the preview's echoed mode**, so a tracker that ignores `--record-mode` is
    caught before anything is written ("Nothing was written", exit 1). Without the preview, a merge
    on such a server would run as a replace and retire records first.

  Output and errors:
  - An update that carries analysis prints the write's echo (`Analysis (replace): created …
    superseded …`). Its `--json` is a new kind, `run.updateAnalysis` (`{ run, analysisWrite,
    retiredRecordIds }`); `--preview --json` is `run.updatePreview`. A metadata-only update is
    unchanged, including its `run.update` JSON.
  - **The write landed but its echo did not match (`AnalysisEchoMismatchError` from the write):
    exit 5**, a new code. The cli says the update was applied and must not be re-run, and prints the
    SDK's own message beneath (on a merge the server ran as replace, it says records may have been
    retired). A refusal, which wrote nothing, exits 1, so a script that retries on failure can tell
    the two apart.
  - Under `--json`, the refusal and the mismatch are JSON on stderr: `code`
    (`WOULD_RETIRE_RECORDS`, `ANALYSIS_ECHO_MISMATCH`), `applied`, `message`, and the ids or the
    landed run and echo.
  - The analysis caps (100 records, 20 summaries per update) are checked before sending, with a
    sentence naming the limit and the way out (send the rest with `--record-mode merge`) rather than
    a raw validation dump.
- **`ulu runs validate` prints the analysis a save would reject** (`wouldReject[]`), with the
  issues, as `Would reject analysis for <agent>: …` under an `Analysis:` heading (also on stderr
  under `--json`).

### Changed

- **`@uluops/ops-sdk` 7.1.0 → 7.3.0 (exact). `ulu runs save` no longer refuses an input whose
  analysis entries are invalid.** 7.1.0 validated every analysis record and summary client-side and
  threw before sending, so one bad entry cost the whole save. 7.3.0 checks only the envelope (arrays,
  objects, the 100-record and 20-summary caps) and lets the tracker judge each agent, which keeps the
  run and reports the rejection above. An input that used to exit with a validation error now saves.
  (7.2.0 had added the `rejected` field to the response; 7.1.0 stripped it.)
- **`@uluops/core` 0.57.0 → 0.58.1 (exact).** Core's CHANGELOG has the full entries. 0.58.1 adds
  `trackedRun` (`{ runId, runNumber, project }`) on exec results, which is where the exec repair line
  above gets its run. What changes for
  a tracked `ulu exec`: core no longer drops an analysis summary it judges invalid before sending.
  It sends it, and the tracker rejects that agent's analysis, **records included**, where 0.57.0
  dropped only the summary and kept the records. The loss is now visible (the line above) and
  repairable, where before it was silent. Core's repairs (rounding scores, truncating text,
  suffixing repeated record ids) are unchanged.

### Fixed

- **`ulu runs validate` refused input that `ulu runs save` accepts.** Save defaults a missing
  `recommendations` to `[]` (a run with no findings is valid); validate did not, so the dry run
  failed with `recommendations: Invalid input: expected array, received undefined` on an input the
  save it previews would take. Validate now applies the same default. Found live while testing the
  `wouldReject` output.

## [0.44.0] - 2026-11-02

### Changed

- **`@uluops/core` 0.55.0 → 0.57.0 (exact): tracked runs save every agent's analysis, and one
  agent's analysis can no longer lose the whole save.** This spans core 0.56.0, 0.56.1 and 0.57.0;
  core's CHANGELOG has the full entries. No flag or output format changes. **What a tracked `ulu exec`
  run saves does change, with no change to any field's type**, so this entry is the only notice a
  dashboard or query reading those runs gets:
  - **commands, command-ref pipeline stages and workflow steps** save one `agents[]` row per agent the
    command ran, under that agent's own name, version and summary. Before, they saved one row under
    the command's name with no summary and no analysis (core 0.56.0);
  - **every agent in a composite run gets its own analysis summary.** A pipeline or workflow run used
    to save one summary (the first agent's), and agents inside workflow stages were not read at all.
    Each summary carries that agent's own decision vocabulary and category weights, where child
    agents used to save `null` and equal shares (core 0.57.0);
  - **analysis that breaks the tracker's limits is repaired or dropped one entry at a time.** That
    covers non-integer category scores, too many map sections, oversized blobs, snake_case record
    fields and an invented `failureCode`. Before, the API refused the whole save: the run, every agent and every recommendation
    (core 0.56.1, 0.57.0). A repeated record id is saved with a `~2`, `~3`… suffix, and each repair
    prints one warning;
  - a structured answer that fails the output schema gets one repair turn, so such a run can cost one
    more request (core 0.56.0).

  Checked live on 2026-11-02 against the tracker with core 0.57.0: a two-agent pipeline, one agent
  inside a workflow stage, saved two summaries with their own vocabularies and records under both
  agent names (core spec `submission-analysis-fidelity`, V10, tracker `-uluops-core` run #128).

## [0.43.0] - 2026-10-31

### Changed

- **`@uluops/core` 0.54.0 → 0.55.0 (exact): an absent decision at a blocking gate is ERRORED** (PDL
  1.6.0 R-D12; core's CHANGELOG has the full entry). What `ulu exec pipeline` users see change:
  - an agent whose decision core could not read, in a stage gated `abort` or `fail`, makes the stage
    ERRORED whatever its score. Before, the score decided. The run then FAILs, so `exec pipeline`
    exits 3 where it may have exited 0. Behind `warn`, or in a stage with no gate, the score still
    decides;
  - a truncated report is read from its `Decision:` and `Score:` lines, not from a JSON fragment found
    in the cut-off block (D47);
  - **tracked runs:** the saved `allGatesPassed` follows the new rule, a second saved-verdict cutover
    after 0.42.0's;
  - the `agent_unjudgeable` reason names each agent's cause;
  - **an inline-agents stage's `result.decision` (in `--json`) reports the stage's outcome**: `PASS`,
    `WARN`, `FAIL` or `ERROR` for PASSED, WARNED, FAILED or ERRORED. Before, it read `FAIL` whenever any
    agent was negative, even behind a `warn` gate that passed. A script that read it as "did any agent
    object" should read the stage's `agentResults[].decisionCategory`. The run's decision and exit code
    are unchanged by this.

### Fixed

- **`ulu exec command` with a relative target** (core 0.55.0). A command whose preflight checks
  `path: $ARGUMENTS`, such as the registry's `validate`, failed every relative target:
  `ulu exec command validate ./src` reported "Target directory does not exist" for a directory that
  exists, because core checked `<cwd>/src/src`. Absolute targets were unaffected. The error now names
  the path it checked.
- **`ulu exec command` on a command with no `execution` block, or no `model` in it** (core 0.55.0). The
  CDL schema allows both, and core threw `Cannot read properties of undefined (reading 'default')`
  before running the agent. It now runs, on `--model` when given, else the agent's own model.

## [0.42.0] - 2026-10-27

### Changed

- **`@uluops/core` 0.53.1 → 0.54.0 (exact): PDL 1.6.0 pipeline execution.** What `ulu exec pipeline`
  users see change (core's CHANGELOG has the full list):
  - **an `abort` gate skips only its stage's dependents**; independent stages still run and the run
    completes. `fail` is a new blocking mode that continues; `skip` reads as `fail`; a stage with no
    gate never fails the run (it WARNs);
  - **the decision follows the run's `allGatesPassed`**: a negative behind a `warn` gate no longer
    fails the run, an accepted CONDITIONAL does, and a cancelled run reads `FAIL` (it read
    `CANCELLED`);
  - **stage statuses** gain ERRORED (an unjudgeable or crashed agent, a condition that read a failed
    step, a stage in flight at a stop), with `STAGE_ERRORED` warnings in `--json`;
  - **a pipeline whose conditions read step output is refused** unless steps are enabled (nine corpus
    pipelines, `pre-implementation` and `ship` among them), and conditions are validated before the
    run starts. Enable steps for one run with `--allow-steps` (below);
  - **tracked runs**: aborted pipeline runs are now saved (the abort's throw used to skip tracking);
    the saved `allGatesPassed` is computed by the new rule (the cutover for saved verdicts); the raw
    markdown carries a `params:` line; an agent summary over 2,000 characters is cut to fit instead
    of failing the whole save;
  - **agents** get a 100-step budget (was 50) with a wrap-up at 80%, and decisions are read from
    `result.decision` / `decision` / a `Decision:` line by one token rule.
- **`--allow-steps` on `exec pipeline` and `exec run`** runs the pipeline's stage steps (shell commands
  from its definition) for that invocation; it sets the client's `allowStageSteps`, and prints a notice
  on stderr each time (suppressed by `--quiet`). Without it, steps stay off unless
  `ULUOPS_ALLOW_STAGE_STEPS=true` is set. Core 0.54.0 refuses a pipeline whose conditions read step
  output while steps are off, and that refusal (and G5's) now ends with a hint naming the flag. Until
  now the only switch was the environment variable, which enables steps for every run. Same trust
  boundary as before: no command allowlist; pin registry pipelines with `--hash` in CI.
- **`exec pipeline` exits 3 when the run completes with decision `FAIL`** (Alex 2026-10-27; also
  `exec run` when it routes to a pipeline). Core 0.54.0 no longer throws on a gate abort, so without
  this an aborted pipeline would have exited 0 and `ulu exec pipeline ship . && deploy` would have
  gone green. 3 is new: 1 stays usage and execution errors, 2 API/runtime, 4 a refused execution, and
  a stop by deadline or credit still exits 1. **Scripts that test `$? -eq 1` for an aborted pipeline
  see 3.** Agents, commands and workflows keep the rule that a verdict is not an exit code. README
  "Exit codes" is new.

## [0.41.0] - 2026-10-25

### Changed

- **`--threshold-pass` / `--threshold-warn` now gate.** Core 0.53.0 makes `runAgent`'s
  `thresholds` cap the result's `decisionCategory`: below warn → `'negative'`, a positive below pass
  → `'conditional'`. Until now the flags were forwarded and echoed into `threshold`, and nothing
  compared them to the score. A batch run with the flags and a below-threshold score now shows ✗
  where it showed ✓, and `--json` output carries the capped `decisionCategory`. The batch marker
  now follows `decisionCategory` when core supplies one (`passMarker`); it used
  `decision === 'PASS' || category === 'positive'`, which would have kept ✓ on a capped "PASS"
  (tests fail on that expression). The agent's own `decision` string is unchanged. A single-agent saved command
  with `execution.thresholds` changes the same way. Without the flags nothing changes. This is
  why the release is a minor.

### Fixed

- **`@uluops/core` 0.52.0 → 0.53.1, `@uluops/ops-sdk` 7.0.0 → 7.1.0, `@uluops/registry-sdk` 0.63.0 → 0.64.1 (exact).** Both SDKs validated ids with zod 4's RFC-strict `.uuid()`, which refuses ids production stores (the `system` org, two users, issue and run authors, definition lineages); the patches use `z.guid()`. For this CLI that means `ulu exec` no longer risks a save that writes the run and then throws on the server's echo, and registry reads of such ids parse. The three move together: core pins both SDKs exactly, so bumping only the SDKs would install a second copy of each under core. The tree holds one copy of each.
- **`ulu runs latest` on a project with no runs says so.** It printed a raw zod error (`Error: [ { "expected": "object", ... received null } ]`) because ops-sdk 7.0.1's `getLatest` parsed the API's deliberate `null` ("no runs yet") as a malformed response. ops-sdk 7.1.0 throws the documented `NotFoundError` with code `NO_RUNS`, so the command now prints `Latest run not found: project '<p>' has no runs [with workflow type '<w>'] yet` and exits 1, as any not-found does. Under `--json` the error is the standard API-error object (`name`, `message`, `statusCode`, `code: "NO_RUNS"`, `details`). No `--json` success shape changes: a found run prints exactly as before. Core moves to 0.53.1 only to pin ops-sdk 7.1.0, so the tree keeps one copy of each SDK. Live-checked against the tracker on an empty project, a project with a run, and a missing one.
- **`--extended-thinking` no longer claims direct-Anthropic support "from core 0.52.0".** The help text and README said so; core 0.52.x and 0.53.0 have no direct-Anthropic mapping (the planned release number went to the zod-4 migration), so an opt-in there still records `no-mapping`. Both now say "not direct Anthropic yet". No behaviour changes.


- **The build clears `dist/` first, so files from removed sources stop shipping.** `build` was
  plain `tsc`, which writes outputs but never deletes them, and `files` publishes all of `dist/`.
  The `ulu config` command was removed in `a0503ea` (2026-05-27), yet its May build output
  (`dist/commands/config.{js,d.ts}` and their maps) stayed in every local `dist/` and shipped in
  every tarball since, up to 0.40.0. Nothing imported it, so it was dead weight, not a live
  command. `prebuild` now runs `clean` (`rm -rf dist`), the convention four sibling packages use.
  The next tarball loses exactly those four files (diffed against 0.40.0's file list) and nothing
  else. A file planted in `dist/` survived `npm run build` before this change and is removed by it.

## [0.40.0] - 2026-10-25

### Changed

- **zod 4.3.6 → `^4.6.7`, `@uluops/core` 0.51.2 → 0.52.0, `@uluops/ops-sdk` 6.17.0 → 7.0.0, `@uluops/registry-sdk` 0.62.0 → 0.63.0, `@uluops/sdk-core` 0.18.1 → 0.19.0** (exact; zod-4 release train spec v0.2.1, T6). Clears GHSA-mrhx-c7xc-m3w5 (zod < 4.6.6). The libraries now peer-depend on zod, so the installed CLI holds one zod (4.6.7) and one copy each of core, ops-sdk, registry-sdk and sdk-core; `npm audit --omit=dev` reports 0. What changes for a CLI user: validation messages follow zod 4's wording; tool schemas sent to AI providers are unchanged (core 0.52.0 keeps them byte-identical); the hash utilities are byte-identical. See each library's 0.x changelog for the full account.

## [0.39.3] - 2026-10-19

### Changed

- **`@uluops/core` 0.51.1 → 0.51.2** (exact pin). Core 0.51.2 pins `@uluops/ops-sdk` 6.17.0, the same version as this CLI, so the tree now installs **one** ops-sdk instead of two (0.39.2 had 6.17.0 at the root and 6.14.0 nested under core). No visible CLI change.

### Fixed

- **Correction to the 0.39.2 entry below, which is left as written.** It said that with two ops-sdk copies "`handleOpsError`'s `instanceof OpsApiError` matches errors from the CLI's own copy only". **That was wrong.** ops-sdk's `OpsApiError` is a re-export of sdk-core's `SdkApiError` (`@uluops/ops-sdk/dist/errors/errors.js:6`), and sdk-core was a single copy (0.18.1) throughout, so both ops-sdk copies exported the same class. Checked 2026-10-19 by importing `OpsApiError` from both copies in the published 0.39.2 global install: different directories (6.17.0 and 6.14.0), and `a.OpsApiError === b.OpsApiError` is `true`. This CLI checks `instanceof` on no class that ops-sdk defines itself (`AnalysisEchoMismatchError`, `MfaRequiredError`, `UnsupportedContractError`, `InputValidationError`; search `/usr/bin/grep -rn instanceof src`, 2026-10-19), so the duplicate changed no CLI behaviour. The alignment above is still worth having: one copy, and no split the first time this CLI checks one of those ops-sdk-defined classes.

## [0.39.2] - 2026-10-16

### Changed

- **`@uluops/core` 0.51.0 → 0.51.1 and `@uluops/registry-sdk` 0.61.0 → 0.62.0, together** (exact pins). They move in one release because core pins registry-sdk exactly: core 0.51.1 is the release that moves to 0.62.0, so the tree still resolves one registry-sdk copy (`npm ls @uluops/registry-sdk` → 0.62.0, deduped under core) and one sdk-core (0.18.1). The 0.39.1 entry deferred the SDK bump for exactly this reason.
  - **What changes for CLI users: nothing visible.** registry-sdk 0.62.0 stops stripping the render facts (`factoryVersion`, `renderStack`, `resolvedProfile`, `scaffolding`, `declaredOutputShape`); this CLI prints only the rendered markdown, so it does not display them.
  - core 0.51.1's two fixes (a caller-set `providerOptions.openrouter.max_tokens` now sizes the thinking budget; a `null`/`undefined` value is treated as unset) **are not reachable from this CLI**: `ulu exec` passes no `providerOptions` (see `context.ts`). They matter to library callers of core.
  - Unchanged and pre-existing: core 0.51.1 pins `@uluops/ops-sdk` 6.14.0 exactly while this CLI pins 6.17.0, so two ops-sdk copies are installed (as under 0.39.1). `handleOpsError`'s `instanceof OpsApiError` matches errors from the CLI's own copy only.

## [0.39.1] - 2026-10-16

### Changed

- **`--render-profile` help and README describe the declared-only `core`** (definition-factory spec 25 D2; registry-api on factory 0.81.0 since 2026-10-16). The help now says what an omitted profile renders (the registry's stored `uluops-full`) and quotes the factory's `CORE_PROFILE_GLOSS` for `core`. The README example said `uluops-full` was "instead of the lean core profile", which implied `core` was the default. It never was for this CLI: the registry renders its stored `uluops-full` when the flag is omitted. Test: the `def render --help` output contains the gloss and fails against the old text.
- **`@uluops/registry-sdk` stays at 0.61.0 on purpose.** Bumping it to 0.62.0 would nest a second copy: `@uluops/core` 0.51.0 pins 0.61.0 exactly, which puts two SDK class identities in one process, and `instanceof` checks on errors thrown inside core stop matching. This CLI prints only rendered markdown, so it gains nothing from 0.62.0's new render fields. The bump comes with a core release that moves to 0.62.0.

## [0.39.0] - 2026-10-09

### Changed

- **`ulu orgs audit-feed`'s ACTOR column reads `actorKind`** (system-actor-principal spec v0.3.2, Phase 2). Since ops-api's `@uluops/platform` 1.35.0 pin the org purge records the reserved principal `00000000-0000-4000-8000-0000000000a1`; the column printed its prefix, `00000000`. It now shows `system` for any `system:*` kind, `unknown` for `unknown` (a null or unmapped reserved actor), the 8-character id prefix for a user, and — when the server sends no `actorKind` — exactly what it showed before (the prefix, or `system` for null). `--json` already carried the server's envelope; it now includes `actorKind`.
- `@uluops/ops-sdk` 6.14.0 → 6.17.0 (exact): `actorKind` on feed entries and `describeAuditActor`; also brings 6.15.x (read-scoped keys keep `INSUFFICIENT_SCOPE` in typed edit capabilities) and 6.16.0 (actionable project logs, `effectiveDescription` on issue reads). Not all of it is additive: 6.15.x types run edit capabilities with closed enums inside a strict run-read schema, so a server value outside them fails the read — no current server sends one (tracked on `ops-sdk`).

## [0.38.0] - 2026-10-08

### Added

- **`ulu exec --extended-thinking` / `--no-extended-thinking`** on every exec subcommand (`agent`,
  `command`, `workflow`, `pipeline`, `run`), before or after the subcommand. The flag writes the client
  setting (`ai.extendedThinking`), not a per-run value, so it reaches commands, workflows and pipelines
  as well as single agents. Neither flag leaves it unset: `ULUOPS_EXTENDED_THINKING` decides, else off.
  Thinking is billed as output; it works on OpenAI, Google and OpenRouter models. **On direct Anthropic
  models — including the default `sonnet` — it prints "requested but not applied: no-mapping" until
  core 0.52.0**; use an `openrouter:anthropic/…` model for Claude thinking today.
- **A caution when `ULUOPS_EXTENDED_THINKING` or `ULUOPS_THINKING_BUDGET` came from `./.env` or
  `~/.uluops/.env`**, not the shell — such a value is sticky across every run in that directory (or on
  the machine). Core records it as `env` either way; only the CLI can tell (spec OD-21).

### Changed

- **`@uluops/core` 0.50.0 → 0.51.0** and **`@uluops/registry-sdk` 0.58.0 → 0.61.0** (exact pins). Core
  0.51.0 makes extended thinking an explicit opt-in (off by default) and records what each run executed
  under (`runConditions`); registry-sdk 0.61.0 surfaces the `reasoning` capability the registry serves.
  `ulu models get … --json` now shows `capabilities.reasoning` (and its deprecated alias
  `extendedThinking`, now `true`/`false` where it was always missing).
- `ulu models list -c` help names the capabilities the registry filters on: `vision|tools|reasoning`.
  (`-c extendedThinking` still works — the registry treats it as `reasoning` since 2026-10-08.)

### Fixed

- **`ULUOPS_THINKING_BUDGET` is parsed strictly.** `parseInt` read `"8000abc"` as 8000 and `"1.5e4"`
  as 1, silently; now anything but a whole number is ignored with a warning.

## [0.37.0] - 2026-10-07

### Changed

- **`@uluops/core` 0.49.0 → 0.50.0** (exact pin). What a CLI user can see:
  - **When a provider credit refusal (402) stops a pipeline, the agents it cut off are recorded
    `ABORTED`, not as crashes.** They carry no recommendation, so `ulu exec pipeline` with
    tracking on no longer files a critical "Agent X failed" issue for each innocent sibling; the
    agent that received the 402 keeps its crash record. The run still fails and the command still
    exits 1. In the per-agent output an `ABORTED` agent shows `✗` (only a positive verdict shows
    `✓`).
  - **Semantics without signature:** a workflow phase whose every step crashed is no longer
    softened to `warned` by `on_failure: warn`, so such a workflow reads `BLOCK` where it read
    `HOLD`. The exit code does not change — `ulu exec` never gated on the verdict — but anything
    reading the printed or `--json` decision will see the new word.
  - The CLI passes no abort signal and has no cancel, so core's other stop changes (user cancel,
    caller deadline, "crash decides", "finished keeps verdict") have no CLI entry point today.

## [0.36.0] - 2026-10-05

### Added

- **Hint for an OpenRouter data-policy miss.** When no endpoint for the model passes
  `data_collection: 'deny'` (routing step "Filter by Data Policy" — most `:free` models), the
  hint offers another model, or allowing collection for **one command**:
  `OPENROUTER_DATA_COLLECTION=allow ulu exec …`, and says not to export it from a shell profile,
  where it would cover every later run, private code included. The CLI takes no per-request
  provider options, so a one-command env prefix is its narrowest lever.

### Changed

- **`@uluops/core` 0.48.0 → 0.49.0** (exact pin). **Behaviour change: OpenRouter requests now
  deny data-collecting upstreams by default** (`provider.data_collection: 'deny'`). A model that
  only data-collecting upstreams serve now fails instead of running. Opt in with
  `OPENROUTER_DATA_COLLECTION=allow`; while it is in effect, the run's first OpenRouter request
  logs a warning naming it. A misspelled value means deny. `deny` is OpenRouter's per-provider
  policy flag, not zero data retention; the OpenRouter account privacy setting is what enforces
  it.
- README: the OpenRouter paragraph's "data-retention decision of your own" is replaced by the
  deny default and the one-command opt-in.

## [0.35.0] - 2026-10-05

### Changed

- **`@uluops/core` 0.47.0 → 0.48.0** (exact pin), which types OpenRouter's errors and fails a
  pipeline run on a provider credit refusal:
  - **A pipeline stopped by an out-of-credit (402) response now fails**: later stages are
    skipped, running agents are aborted, and `ulu exec pipeline` exits 1 with the provider's
    text. Before, the same run could report a failing stage and continue.
  - **A mistyped provider** (`--model openrouer:x`) is reported as unknown, with the valid
    providers listed, instead of "Set the OPENROUER_API_KEY environment variable".

### Added

- **Hints for the new errors.**
  - **Out of credit (402):** when the provider refused before running (the request's
    `max_tokens` worst case exceeds the balance), the hint says to pass a lower `--max-tokens`
    or add credit; otherwise, to add credit (OpenRouter's credits page) or raise the key's
    limit. It is printed before the generic API-error output, which would otherwise show a 402
    with no hint.
  - **Unknown OpenRouter slug:** points at `ulu models list --provider openrouter` and
    openrouter.ai/models, not at the haiku/sonnet/opus aliases.
  - **Rate limited (429):** names the wait in seconds when the provider says when to retry.

## [0.34.1] - 2026-10-05

### Changed

- **OpenRouter works out of the box: `@openrouter/ai-sdk-provider` is now a dependency of the
  CLI** (exact `2.10.0`, the version `@uluops/core` 0.47.0 is built against). Until now every
  OpenRouter user had to install it themselves, next to the CLI — and the error core printed
  when it was missing said `npm install …` without `-g`, which for a global `ulu` installs it
  where the CLI never looks. Core loads the provider with a dynamic `import()` from its own
  location inside the CLI's `node_modules`, so a package the CLI depends on is found there.
  OpenRouter stays opt-in: nothing reaches it unless `OPENROUTER_API_KEY` is set and an
  `openrouter:` model is selected. Install size grows by about 2.5 MB. A provider installed
  globally for an earlier CLI is no longer used and can be uninstalled. Library users of
  `@uluops/core` still install the provider themselves.

## [0.34.0] - 2026-10-05

### Added

- **The run output shows billed cost and what the total is made of (OpenRouter plan slice 1f).**
  `@uluops/core` 0.47.0 reports a provider-billed figure (`costUsdBilled`), a best-available
  total (`costUsdTotal`) and its basis (`costBasis`). Under Token Usage, agent, command,
  workflow and pipeline output now prints `Cost: $<total> (billed|estimated|mixed)`, plus an
  `Estimated cost` line when the estimate differs from the total. Before this, only the
  registry estimate was printed: a run on a model the catalog does not list (which has a bill
  but no estimate) printed no cost at all, and a billed run printed as "Estimated cost".
  An unpriced run prints `Cost: unknown` rather than nothing; a run that calls no model prints
  no cost. `--json` output carries all four fields. Every `ulu exec` subcommand's `--help`
  explains the cost line and its basis vocabulary.

### Changed

- **`@uluops/core` 0.46.0 → 0.47.0** (exact pin).
- **Cost prints to six decimals, not four.** One OpenRouter request can cost $0.000003, which
  four decimals showed as `$0.0000`. Output parsed by its old `$0.0000` shape changes width.

## [0.33.1] - 2026-10-04

### Fixed

- **A project name starting with `-` gets a usable error.** `ulu log -uluops-cli` — every project
  here is named after its repo — failed with "unknown option '-uluops-cli'" and the command's help,
  nothing saying what to do; quoting doesn't help, since the shell strips the quotes. The error now
  prints the exact command to run instead (`ulu log -- -uluops-cli`) and notes the `--flag=value`
  form. A genuine mistyped option (`-x`, `--stats`) prints as before. Reported on 0.33.0 the day the
  README gained a note on it — the note was not where the user was looking.

## [0.33.0] - 2026-10-04

### Changed

- **`@uluops/core` 0.44.0 → 0.46.0 and `@uluops/registry-sdk` 0.54.0 → 0.58.0 (both exact, moved
  together).** One copy each of core, registry-sdk and sdk-core in the tree; the registry-sdk /
  sdk-core split 0.32.0 tolerated is gone. Moving registry-sdk with core keeps `ulu exec` (which
  resolves through core's registry-sdk) and `ulu def …` on the same read rules.
- **Registry commands now act in the org you set — for writes.** `--org`, `.uluops.json` and
  `ULUOPS_ORG_SLUG` were ignored by every registry command (`ulu def`, `versions`, `forks`, `deps`,
  `models`, …): `createRegistryContext` never resolved an org, so a definition create, update or
  publish landed wherever the API defaulted, despite the README's org rule. They now resolve the
  org the same way the ops commands and `ulu exec` do. With registry-sdk 0.58 the org is sent on
  definition **writes** only; registry **reads** carry no org header and return the marketplace
  view, your org's private definitions included by membership (definition-visibility spec v0.5.1,
  I-3). **What changes for you:** with an org set, `ulu def create/update/publish/deprecate/…` now
  writes into that org. Reads are unchanged — they never carried the org from the CLI. To tell
  same-named rows from different orgs apart, use `namespace` in `--json` output (the table view
  does not show it).
- **`ulu exec` runs on the provider your `--model` names, and the README says so.** The README
  claimed execution was Anthropic-only (issue `b9c5ac1e`); core executes against any provider whose
  `<PROVIDER>_API_KEY` is set. New README section *Providers and shell access*, including
  OpenRouter (experimental): install `@openrouter/ai-sdk-provider@2.10.0` next to the CLI (`-g` for a
  global `ulu`), then `--model openrouter:<slug>`. Verified with a globally installed tarball:
  `openrouter:deepseek/deepseek-v4-flash`, code-validator, PASS 100.

### Fixed

- **`ulu exec agent a b …` exits 1 when an agent fails to execute.** The multi-agent batch printed
  "Failed:" and "0/2 agents completed" and exited 0, so `ulu exec agent a b && deploy` went green
  with nothing run. It now exits 1 when any agent fails to execute, as a single-agent run already
  did. A FAIL verdict is not an execution failure and does not change the exit code.
- **The missing-key hint names the key that is missing.** It always said "Check ULUOPS_API_KEY and
  ANTHROPIC_API_KEY", including under an error that named `OPENROUTER_API_KEY`.
- **`ulu models get` works for model ids containing `/` (registry-sdk 0.58.0).** Every OpenRouter
  model is one (`deepseek/deepseek-v4-flash`); 0.32.0 sent the id in the URL path, the registry's
  edge decoded the slash, and the lookup came back "not found". Checked both ways: 0.32.0 →
  not found, 0.33.0 → the model.

### Security

- **`ULUOPS_ALLOWED_TOOLS=bash` now does what it says (core 0.46.0).** Until this release no agent
  run through `ulu exec` was ever offered a shell, whatever you set (core tracker `38ce9462`). Now
  an agent that declares `Bash`, on Anthropic, OpenAI or OpenRouter, runs model-generated commands
  via `sh -c` — starting in the target directory, not confined to it, no sandbox — when bash is
  allowed. The allowlist matches case-insensitively (`Bash` counts), and it is read from the
  environment, including a `./.env` or `~/.uluops/.env` the CLI loads. Core prints a warning when a
  shell is active and removes API keys and tokens from the shell's environment. The default is
  unchanged: no allowlist, no shell. If you set this long ago, check it is still what you want.

## [0.32.0] - 2026-10-03

### Changed

- **`@uluops/core` 0.43.6 → 0.44.0, `@uluops/ops-sdk` 6.7.0 → 6.14.0, `@uluops/sdk-core` 0.18.0 → 0.18.1 (all exact, moved together, so there is one sdk-core under core and ops-sdk).**
  - Issue reads accept domain issue types instead of throwing (ops-sdk 6.13.0). `ulu issues` on a project holding a `design`- or `architecture`-typed issue used to fail with a `ZodError`.
  - Twelve response fields the SDK used to strip silently now come through (6.14.0, found by the ops-api strip guard, tracker `a6cc132a`).
  - **One split remains, tolerated by design:** `registry-sdk` 0.54.0 keeps its own sdk-core 0.18.0; see core 0.44.0.

### Security

- **GHSA-866g-f22w-33x8 (`@ai-sdk/provider-utils`, high):** fixed by core 0.44.0, which moves the AI SDK stack to patched releases within the same major.
- **`brace-expansion`:** in-range lockfile fix for the recursion and quadratic-expansion DoS advisories. `npm audit --omit=dev` is clean, so the prepublish gate passes again.

## [0.31.2] - 2026-09-24

### Added

- **`ulu analytics reliability` shows a DECLINED column** — the `wontfix` share of an agent's
  issues, a judgment not to act, in neither the false-positive nor the resolution numerator
  and never scored. `--json` output carries it as `declinedRate`. ops-api has emitted it since
  `262bc93` (2026-09-17); `@uluops/ops-sdk` ≤ 6.5.2 stripped it (tracker `aa3ab1ed`).
  Read the FALSE POS column as false-positive ONLY since that date — `wontfix` moved out of
  it, so the number fell and RELIABILITY rose for agents with declined issues, with no CLI
  change (same column, narrower meaning).

### Changed

- **`@uluops/core` 0.43.5 → 0.43.6.** Core now pins the same sdk-core 0.18.0 / registry-sdk
  0.54.0 / ops-sdk 6.7.0 the CLI pinned in 0.31.1, so the install tree holds ONE
  `@uluops/sdk-core` again — 0.31.1 shipped with three (0.18.0 hoisted, core's 0.17.0 and a
  0.15.0 under its registry-sdk nested), i.e. two `SdkApiError` class identities in one process
  and every `instanceof`-based guard silently missing errors minted on the other side. Also
  inherited: scoreless runs no longer submit `averageScore: 0`, client-side truncation leaves a
  correlatable marker recommendation (core 0.43.6 changelog).

### Fixed

- **The `--failure-code` examples taught a code the tracker rejects.** `ulu issues create --help` and
  the README's create example used `SEM-VAL/H` — well-formed but not in the closed set of 28 modes
  (VAL is an EPI mode; modes are domain-bound). Now `SEM-INC/H` in the help text and `SEM-INC/C` in
  the README, the latter chosen to agree with the example's own `--domain SEM` and
  `--severity critical`. Text only; the CLI does not validate the code client-side.

## [0.31.1] - 2026-09-20

### Fixed

- Print the actual version and previous version returned by a legacy definition upgrade, without assuming absent type/name response fields.

### Dependencies

- Pin registry-sdk 0.54.0, ops-sdk 6.7.0 and sdk-core 0.18.0. Require Node.js 20.3 or newer to match the SDKs.

- **`@uluops/ops-sdk` 6.5.0 → 6.5.1.** Behaviour the CLI inherits: `ulu auth logout` now clears the local session so the next call cannot silently re-login with the retained password; concurrent org-scoped calls share one token refresh (per-call views used to each start their own, revoking each other under the API's single-session default); `runs save` with an empty analysis array no longer throws a false echo mismatch after a successful write. No CLI code changes.
- **`ulu --help` top line and the npm `description` now say what the product is** — "the operations layer for agentic work: runs, findings, issues and the definition registry" — instead of "validation tracking and registry management". No command, flag or output changes; this is the agent-read surface the messaging foundation (§4.10) names: a harness that reads `ulu --help` was being taught the retired category. README first paragraph matches (2026-09-16).
- **README**: `ulu log` in the table of contents; `ulu log` / `ulu orgs audit-feed` in the Features list; the global `--base-url <url>` flag documented (it was accepted by every command and mentioned nowhere); `ULUOPS_ORG_SLUG`, `ULUOPS_BASE_URL` and `ULUOPS_REGISTRY_URL` in the environment-variables table; the Node.js requirement stated ahead of the Quick Start; the sdk-core provenance note no longer pins a stale version; "validation tracker" retired from the Features list and the Related Packages table (consumer-validate run #22).

### Fixed

- **`formatExecutionResult` no longer prints `Score: null/100`.** Its score guard was `result.score !== undefined` on a field typed `number | null` (`@uluops/core`'s `ExecutionResult.score`); a legitimately-null score — a fully-scoreless workflow/pipeline, or an all-skipped run — passed the guard (`null !== undefined` is `true`) and rendered a literal `null` in the human-readable output of `ulu exec run|command|workflow|pipeline`. `formatAgentResult` in the same file already used the correct `!= null` guard for the identical field shape. Found via a three-agent spec review of `@uluops/core`'s score-aggregation chain (2026-09-18) that traced the defect class into this consumer.
- **`ulu projects bulk-update-issues` now prints the failed IDs in human mode**, as `ulu issues bulk-update` already did — the API returns `{ updated, failed[] }` and the projects variant dropped `failed` unless `--json` was passed (consumer-validate run #22, dx-validator).
- **`issues create` / `issues edit` `--priority` help text lists `high`** — the runtime enum is `critical, high, suggested, backlog`; the two write commands' help omitted `high` while `issues list` and the README had it.
- **`--file` not-found errors carry the same path hint on every command** — the stdin/file loader used by `runs save --file` printed the bare `File not found`, while `readFileOption()` added the hint.
- **CHANGELOG**: `[Unreleased]` was mid-file (below 0.29.0) and had captured the 2026-09-16 entry; moved to the top.

## [0.31.0] - 2026-09-15

### Added

- **`ulu log [project]`** — the project's second history as a command (ulu log spec v0.1.13 §3.1–§3.6; checklist Phase 4): runs, decisions and regressions interleaved newest first, keyset-paged (`-n`, `--cursor`), windowed (`--since`/`--until`), filtered (`--kind`, `--workflow`, `--agent`, `--include-archived`); `--stat` for the rollup; `--orgs` for the rollup per org with a per-project table. Rendering is §3.4's vocabulary verbatim (D4): `completed` prints **fixed**; `no reason recorded` for a NULL reason; `by agent` only when `source = 'agent'`, nothing for NULL (unattributed, never human); `-` counts with a one-time parenthetical for runs saved before migration 065; the 12-char fingerprint; ASCII only; times `YYYY-MM-DD HH:MM` UTC. **D11 collapse:** within a page, `decision` events sharing `(second, from, to, reason)` render as one line with an issue count at the group's first position, regardless of adjacency; a per-page footer says how many collapsed into how many lines; `--no-collapse` expands; `--json` is never collapsed. Long reasons are cut at 120 chars on the page (`--json` keeps them). `--help` carries the spec's caveats verbatim.
- **Project resolution (D5):** `--project`/`-p` → argument → the `project` key of the nearest `.uluops.json` (the same file the org comes from) → `ULUOPS_PROJECT` → an error naming the file and listing your projects. The resolver is **module-private** in `src/commands/log.ts` — the structural read-only guarantee: no write path can import it, and `ulu exec` is untouched. The reader's refusals stop the ladder with the reader's message; when env answers over a file that names no project, one stderr line says so; a 404 names the org searched and the file the project came from.
- **`--orgs` with a bound key:** an org the key cannot read (`403 ORG_ACCESS_DENIED`) is noted on stderr and skipped; the rest render; `--json` carries only the readable rollups.
- `--json` kinds `log.stream`, `log.stat`, `log.orgs` in `SCHEMA_VERSIONS` (D7); the default shape is byte-identical to `JSON.stringify(data, null, 2)`.

### Dependencies

- `@uluops/ops-sdk` 6.4.1 → **6.5.0** (the four log reads + `readWorkspaceFile`); `@uluops/core` 0.43.4 → **0.43.5** — **not cosmetic.** 0.43.4 exact-pinned ops-sdk 6.4.1, which npm nests under core, so this CLI would have shipped with TWO `.uluops.json` readers: `ulu log` on 6.5.0 reading `project`, `ulu exec` (via core) on 6.4.1 refusing the same file. Proven by calling both readers from this tree on a file carrying `project`; 0.43.5 dedupes to one. The rollout rule the README states follows from the same fact for every other reader on a machine.

## [0.30.0] - 2026-09-15

### Added

- **`ulu projects rehome <name> --to <org> [--reason <text>] [-y]`** — move a project and its whole history into another org (project-org-routing-and-rehome spec §4.1, D14; `ops-sdk` `projects.rehome`). The SOURCE is the org the command is scoped to (`--org`, else the workspace file, else `ULUOPS_ORG_SLUG`, else personal) and the project is looked up there — a work-org project without `--org` is a 404 from the personal org, not a search. The confirmation names both orgs and the source's provenance (the F10 shape `delete` adopted in 0.29.1); the success line prints `source → target` and says the old address is now a `410 PROJECT_REHOMED` tombstone. `--json` emits the `RehomeResponse` (kind `project.rehome`).
- **`ulu orgs audit-feed <slug> [--limit] [--cursor] [--json]`** — the D19 member-visible audit feed (`GET /orgs/:slug/audit-log/global`): today, projects that left the org for someone's personal org. One line per row (`"billing" moved to alexself2 (personal org) — reason`; incoming rows read `arrived from`; the platform-admin path is marked); non-re-home rows fall back to their `details.action` so nothing is dropped silently. Prints the continuation command when there is more. New `orgs` command group — reads only; `--org` does not apply (the org is the argument). `--json` kind `org.auditFeed`.

### Changed

- **A 400 that carries a business `details.reason` is explained, not blamed on the arguments.** The generic hint ("Invalid input. Check the command arguments…") is wrong for a well-formed call the server refused on state, and actively misleading for re-home's `same_org`, which means "already there" (the §4.7 idempotence signal). Known reasons get a sentence (`same_org`, `project_soft_deleted`, `project_has_no_org`); unknown ones are named verbatim; a reason-less 400 keeps the old hint.
- `@uluops/ops-sdk` 6.3.1 → 6.4.1; `@uluops/core` 0.43.2 → 0.43.4 (pin-only releases so the tree carries one ops-sdk).

### Pre-publish review fold (anxiety-reader 84 / code-auditor 95 / dx-validator 86 / docs-validator 85 on the 0.30.0 diff, 2026-09-15)

- **Prompt and success line carry full provenance.** `OpsCliContext.orgProvenance` renders `workspace <path>` (which `.uluops.json` answered — nested checkouts could not tell), `env (shell)` or **`env-file`** when `ULUOPS_ORG_SLUG` arrived via `./.env` / `~/.uluops/.env` (the CLI records whether the variable changed across `loadEnvFiles()`); the resolver's bare `env` read as "my shell" for a value a file in the checkout had set. With `-y` the prompt is skipped, so the success line now repeats base URL + provenance — the record a script keeps.
- **`--to personal` is refused** with the real-slug hint; `--org personal` is a resolver sentinel but `--to personal` went to the wire as a literal slug and 404'd with "check the name".
- **Hints for the whole refusal surface.** The business-`reason` hint fires on 409 as well as 400 (the README promised it for reasons that are 409s); 402 `PROJECT_LIMIT` gets a project-cap hint instead of the "Subscription required" upgrade box (which was keyed on the bare status); 410 `PROJECT_REHOMED` names the target org and the `--org` to re-run with; `INSUFFICIENT_ORG_ROLE` / `ORG_ACCESS_DENIED` / `SESSION_REQUIRED` / `INSUFFICIENT_ROLE` each say what to do and what not to (never "retry without --org"). Lookups use `Object.hasOwn` — `reason` is server text.
- **The `same_org` hint no longer claims a member-path re-run answers it.** It does not: the lookup is in the source org, where the moved project no longer is, so the re-run is a 404. The hint, the `--help` text and the README say which path answers which.
- **`orgs audit-feed` renders another member's free text safely** — `stripAnsi` plus newline flattening on the reason, project name and fallback action (the CLI's own boundary rule, applied at `issues.ts` and skipped here); `--limit` is validated to **1–100** client-side (the API's range; it answers 400 rather than clamping, and the help said "max 200").
- Docs: Global Options no longer claims *every* command sends the org header; the CI destructive-commands callout lists `projects rehome`; the Error Handling table gains the 402/410 rows.

### Notes

- Both commands were run live against the current API build on a prod-copy database from a clean directory (no `.env` in cwd): create → `rehome --to <team>` → `same_org` → reverse move into the personal org → `orgs audit-feed <team>` rendering the move → delete.

## [0.29.1] - 2026-09-13

### Changed

- **Destructive prompts name the org.** `project delete` and `run delete` confirm with the org, its source and the base URL (`… in org ulu-labs (workspace) at https://api.uluops.ai/api/v1?`), the same shape `run save` prints. Two orgs holding the same project name is the premise of org routing, so a prompt naming only the project confirmed the wrong thing (security audit run #187, trust-boundary F10).
- `@uluops/core` 0.43.1 → 0.43.2, `@uluops/ops-sdk` 6.3.0 → 6.3.1. **`@uluops/sdk-core` 0.17.0 is now pinned at the root** so core and ops-sdk share ONE hoisted copy: until now each carried its own nested sdk-core (0.16.0 beside 0.17.0 on 0.29.0), two `SdkApiError` class identities in one process — the trap where an `instanceof` guard in core silently stops matching an error thrown inside ops-sdk. `registry-sdk` keeps its own nested 0.15.0 (it pins it exactly).

## [0.29.0] - 2026-09-13

### Added

- **`--org <slug>` (global)** — the org an invocation acts in, sent as `X-Org-Slug` (project-org-routing-and-rehome spec §3.4). Default when omitted, resolved by `@uluops/ops-sdk`'s `resolveWorkspaceOrg` (D13): the nearest `.uluops.json` above the current directory (`{ "org": "ulu-labs" }`; `{ "org": "personal" }` stops the walk in a personal repo nested under a work tree), else `ULUOPS_ORG_SLUG`, else your personal org. The API never infers an org from a project name, so with none of these set a run files personally even when a work org has a project by that name. A malformed workspace file, or one carrying credentials or a base URL, is a loud exit, not a silently wrong org. **`ulu exec` resolves the same way and hands the org to `@uluops/core`**, so the two writers a CLI user can reach agree.
- **`ulu runs save` prints where the run landed** — `Org: <slug>  (<source>)  ·  <base URL>` — the API's own answer (the echo's `orgSlug`), flagged when it differs from the flag; beside the base URL because an org slug is server-relative (the same `.uluops.json` against dev names a different org or none).

### Changed

- **`@uluops/ops-sdk` 5.21.0 → 6.3.0 (a MAJOR across the 6.0.0 strict-shape flip) and `@uluops/core` ^0.41.0 → 0.43.1 (exact)** — the whole delivery train shares one ops-sdk version so no consumer nests a second copy. Visible effects here: `projects list` and `runs list` unwrap the 6.0.0 `{ data, total }` envelope; `analytics agents` prints `-` for a null pass rate; `formatRun` accepts the write echo. `@uluops/registry-sdk` 0.49.0 still pins `@uluops/sdk-core` 0.15.0 exactly, so that copy stays nested beside the 0.17.0 the others share — this CLI already treats API errors structurally (`ApiErrorLike`) for exactly that reason, so nothing changes in error handling.

## [0.28.0] - 2026-09-10

### Added

- `ulu auth set-password [--password]` — sets a **first** password on the
  authenticated account (`POST /auth/password`, `client.auth.setPassword`, in
  ops-sdk since 5.x but never wired). The case is an account that authenticates
  only by API key or OAuth: it has no password to `change-password` with, and
  `reset-password` is the wrong tool twice over — it wants an emailed token, and a
  successful reset deletes every API key on the account, including the one you
  are holding. Prompts on a TTY when `--password` is omitted. "Password already
  set" is rewritten to point at `change-password`.
- `ulu auth reset-password --token` accepts the **whole link** from the
  forgot-password email as well as the bare token. The email is written for the
  web page (`…/reset-password?token=…`); nothing told a CLI user to lift the
  `token` param out of it. `forgot-password` output now says so.

### Changed

- `ulu auth reset-password` given an API key as `--token` refuses **before any
  request is made** — the key never travels in the unauthenticated reset body —
  and names `set-password` / `change-password`. The server could only say
  "Invalid or expired reset token" (hashed-token lookup), which is true and
  unhelpful.


## [0.27.0] - 2026-08-22

### Added — per-key scope on API keys (platform v1.27.0, ops-sdk 5.21.0)

- `ulu auth api-keys create --scope <read|write>` — mints a scoped key. Omitting
  `--scope` resolves in this order: the `readonly-` name convention (a key named
  `readonly-*` mints `read` unless `--scope write` is given), then an interactive
  prompt, then a non-interactive default of `write` announced out loud (never a
  silent default — spec D9, closes OQ-3).
- `ulu auth api-keys rotate <id>` — mints a replacement key preserving the
  original's name AND scope, then revokes the old one (mint before revoke). Scope
  is immutable and a naive re-mint would re-run the `write` default, so a key
  rotated under incident pressure would otherwise return write-capable (§4.7).
- `ulu auth api-keys list` renders a `SCOPE` column; `--json` carries `scope`
  automatically.
- Requires `@uluops/ops-sdk` 5.21.0 (pin bumped). Not `npm ci`-green until that
  is promoted to npm — reconciled in the per-key-scopes Phase C deploy.

### Changed

- **`@uluops/core` 0.40.0 → 0.41.0.** The old pin was an exact `0.40.0`, a version that only
  ever existed on the local Verdaccio registry and was never published to npmjs — so `npm ci`
  on any machine without Verdaccio could not resolve it. The lockfile additionally carried
  `http://localhost:4873/...` resolved URLs for `@uluops/core` and `@uluops/taxonomy`, which
  survive both removing the project `.npmrc` and reinstalling: npm does not re-resolve a
  dependency whose locked version already satisfies the range. Cleared with an explicit
  `npm install <pkg>@<ver> --registry https://registry.npmjs.org/`, and verified with a jq
  scan of `package-lock.json` (the scan is the gate — not having performed the steps).

- **`isApiErrorLike` now comes from `@uluops/core` instead of a local copy.** `src/context.ts`
  carried its own byte-identical `ApiErrorLike` interface and `isApiErrorLike` function, with
  matching rationale comments, purely because core exposed the guard only on its `./errors`
  subpath. Core 0.41.0 exports it from the package root, so the 32-line duplicate is gone.

  The guard must never be replaced with `instanceof SdkApiError`: the CLI constructs its
  `RegistryClient`/`OpsClient` from `@uluops/registry-sdk` / `@uluops/ops-sdk`, which resolve a
  *different* exact `@uluops/sdk-core` copy, so two `SdkApiError` class objects coexist and the
  `instanceof` is structurally always false for errors those clients throw.

### Fixed

- **`--json` error output no longer crashes when an error has no `toJSON()`.** The local
  interface this CLI removed declared `toJSON(): unknown` as **required**, but the guard behind
  it only ever checked `statusCode` and `message` — so a serializer-less error satisfied the
  type while being unable to honour it, and `error.toJSON()` would throw a `TypeError` *from
  inside the error printer*, replacing a useful diagnostic with a crash. The extension over
  core's minimal contract (`DetailedApiError`) now declares `details` and `toJSON` optional,
  and the call site falls back to the fields known to exist.


## [0.26.1] - 2026-08-19

### Changed

- **`@uluops/registry-sdk` 0.44.0 → 0.49.0** (registry-api ADR-013 activation prerequisite).
  Definition reads now tolerate the drop-aware deep-analysis fields: `deep.errorReason`
  validates as shape rather than a closed enum — the old pin **threw on every read** of a
  definition whose deep analysis errored with a reason it didn't know
  (`unrepresentable_findings` shipped server-side 2026-08-18) — and `deep.droppedFindings`
  survives parsing instead of being strip-mode deleted. The `ulu def get` safety block
  already renders `errorReason` as display text, so unknown reasons print as-is. Latent
  until the registry's deep worker activates; installed copies should be on ≥0.26.1 before
  it does.

## [0.26.0] - 2026-08-17

### Fixed — `ulu auth register` was broken for every user, on every invocation

The command called `client.auth.register()` from `@uluops/ops-sdk`, whose
`RegisterResponseSchema` declared a shape the API has never returned. Every run threw an
unwrapped `ZodError` on a successful HTTP 201, **after the account had already been created
server-side** — so a user saw a stack trace, had no idea the registration had worked, and
would fail again on retry with "email already registered".

Controlled against the published 5.11.0 artifact rather than inferred: its
`RegisterResponseSchema` requires `id`, `email`, `isActive`, `role` and `subscriptionTier`
at the top level, while the API returns `{user, sessionToken, expiresAt}`. `id` alone
guarantees the throw.

Fixed upstream in `@uluops/ops-sdk` 5.17.0, which corrects the schema to match the live
response. No CLI code changed — `src/commands/auth.ts` never read a field off the result, so
the flat→nested type change is source-compatible here.

Verified live against a running API: `ulu auth register --email … --json` now exits 0 and
emits the account.

### Changed — `ulu auth register --json` output shape (BREAKING for scripts parsing it)

The emitted object follows the API's real response and is now nested:

```json
{ "user": { "id": "…", "email": "…", "role": "user", … }, "sessionToken": "…", "expiresAt": "…" }
```

Previously nothing was emitted at all, because the command threw before reaching
`emitJson` — so strictly there is no prior output to break. Flagged as a shape change
anyway for anyone who wrote a parser against the *documented* flat shape and never got to
run it. Read `.user.email` rather than `.email`.

### Changed — `@uluops/ops-sdk` 5.11.0 → 5.17.0 exact

Six minors. Audited the span rather than assuming: the **only** breaking item newer than
5.11.0 is 5.17.0's `RegisterResponse` flat→nested change, which is source-compatible for
this package. Everything else in 5.12.0–5.16.0 is additive.

Also brings `failureMode` on the issue-list query types, so a future `ulu` issue-filtering
flag can offer it. Note the server-side predicate ships in `ops-uluops-api` — against an
older deployment that filter is silently ignored and returns unfiltered results.


## [0.25.1] - 2026-08-03

### Security

- **`brace-expansion` 5.0.7 → 5.0.9** (transitive, via `@uluops/core` → `glob` →
  `minimatch`). Closes two high-severity DoS advisories — unbounded expansion length, and
  unbounded intermediate arrays bypassing the CVE-2026-14257 mitigation. Pre-existing:
  the vulnerable version was already in the lockfile, and the advisories were published
  against it. No API or behaviour change.

### Dependencies

- **`@uluops/ops-sdk` 5.10.0 → 5.11.0.** No CLI behaviour changes — this release exists
  so that issue commands keep working after `ops-uluops-api` deploys migration 075, which
  drops `issues.resolution_run_id`.

  **Install this before that API deploys.** The SDK runtime-parses every response, and
  `resolutionRunId` was a *required* key in its issue schema through 5.10.0. A required
  key the API stops sending throws a `ZodError` rather than surfacing as `null`, so a CLI
  on 0.25.0 fails on **every issue read** — `ulu issues get`, `details`, `list`, `search`,
  `status`, and `note`. 5.11.0 makes the field optional, so it parses both the old and new
  API shapes and is safe to install at any time.

  Refresh a global install with `npm install -g @uluops/cli`.

  The dropped column encoded resolution-by-run, a model the tracker never implemented —
  runs *detect*, humans and agents *resolve*, and no run is in scope at a resolving
  transition. It was `NULL` on every row, so no CLI output changes. `ops-uluops-api`
  tracker `83eeac77`.

## [0.25.0] - 2026-07-21

### Changed

- **Run views render `N/A` when a run has no gate verdict.** `allGatesPassed` is
  `boolean | null` on run reads since `@uluops/ops-sdk` 5.10.0: `null` =
  **NOT_A_GATE** — the run carried no gate-bearing agents (e.g. a
  cognitive-lens-only run), distinct from `false` (a gate ran and failed).
  `ulu runs list` (PASSED column), the single-run key-value view, and
  `ulu runs details` now print `N/A` for null instead of collapsing it to `No`.
  Today's API still emits booleans — output is unchanged until the API's
  NOT_A_GATE emission ships (save-run-decision-semantics spec v0.2.1, Phase C).

### Dependencies

- `@uluops/ops-sdk` 5.8.0 → **5.10.0** (nullable `allGatesPassed` read schemas).
- `@uluops/core` 0.33.0 → **0.34.0** (matching nullable read types on
  `RunSubmissionResponse` / `RunHistoryEntry`).

## [0.24.0] - 2026-07-12

### Added

- **`RISK` column on `ulu def list`** — the safety verdict at the list grain, rendered
  with the same P6 discipline as the detail view: `pending` (not yet scanned — never
  blank), `incomplete` (failed scan or errored deep analysis; a `none` level there is a
  sentinel, not clean), `clean` (trustworthy none), or the level (`medium`/`high`).
  Backed by `@uluops/registry-sdk` 0.44.0's list-grain risk scalars and its new
  `isListVerdictTrustworthy` predicate. `--json` output carries the additive
  `riskLevel`/`scanStatus`/`deepStatus` fields on each list item (non-breaking).

### Changed

- Bump `@uluops/registry-sdk` to `0.44.0` (list-grain risk scalars — the `.strip()`
  gate release; without it the CLI stayed risk-blind during list discovery).

- **`ulu runs save` no longer fabricates zero correlation counts.** The API
  returns `correlation: null` on a dedup replay of a run saved before
  correlation counts were persisted (ops-api migration 065) — the counts were
  never stored and cannot be reconstructed. The human-readable output now
  prints "(counts unavailable — replay of a run saved before correlation
  counts were persisted)" for that case instead of `New issues: 0 /
  Recurring: 0 / Regressions: 0`, which read as a confident (and wrong)
  "nothing correlated". `--json` output is unaffected: it always carried the
  raw `correlation` value, including `null`.

### Dependencies

- Bump `@uluops/core` `0.32.0` → `0.33.0`. Two engine behavior changes surface
  through the CLI (both observed on live pre-publish smoke runs; full detail in
  core's 0.33.0 changelog):
  - **Composites with a low-confidence child no longer report
    `allGatesPassed: true`.** Command/workflow/pipeline results now carry the
    WORST child's extraction confidence; a run whose weakest agent was
    regex-parsed below the trust threshold (0.7) keeps its decision (e.g.
    `PASS`) but reports `allGatesPassed: false` to the tracker. CI jobs gating
    on `allGatesPassed` will see previously-passing regex-parsed runs stop
    passing — intended: a PASS parsed at confidence 0.4 was never trustworthy
    evidence of a pass.
  - **Hard-abort steps gates refuse to run without the shell opt-in.** A
    pipeline stage with `steps:` and `gate.on_failure: abort` now fails the
    run loudly when `allowStageSteps` is disabled (previously the unexecuted
    stage passed through). Remedy is in the error text: set
    `ULUOPS_ALLOW_STAGE_STEPS=true` (or `config.allowStageSteps`), or
    downgrade the gate to `on_failure: warn`. Affects `ulu exec pipeline`
    on pipelines with steps-based preflight gates (e.g. `dao-li`).
  - Also visible in output: `Completeness: PARTIAL` now reflects the new
    coverage markers (`context.evicted`, `usage.provider-metadata-shape-drift`
    is info-only); a crashed parallel agent in a multi-agent command fails the
    command instead of vanishing behind the survivors' average; a scored
    lens-negative (e.g. DISORDERED@82) caps a command at `WARN`; malformed
    local `.agent.yaml` files fail as `ConfigurationError` naming the file
    instead of a raw `TypeError`; short `ulr_` keys fail fast at config time.

- Bump `@uluops/ops-sdk` `5.6.0` → `5.8.0`:
  - `recommendations[].issueStatus` on run details survives the SDK's response
    parse (5.8.0 declares it; older SDKs stripped the unknown key). Each
    recommendation now carries two orthogonal statuses from API 1.69.0:
    `status` = correlation-in-run (`new`/`recurring`/`regression`/`observed`,
    frozen at run time) and `issueStatus` = the linked issue's current
    lifecycle (`open`/`completed`/…) — the latter answers "is the work done?"
    without a follow-up issue lookup.
  - Crosses the 5.7.0 `SaveRunResult.correlation` nullability widening — the
    source of the display fix above.

## [0.23.0] - 2026-07-10

### Added

- **Integrity pins on every exec surface.** `--hash` is now accepted by `exec run`,
  `exec command`, `exec workflow`, and `exec pipeline` (previously `exec agent` only),
  and `--prompt-hash` by `exec run` and `exec command`. Pins verify the resolved
  definition fail-closed before anything executes and refuse with **exit 4** on
  mismatch — closing the gap where the CI-recommended surfaces (`command`, `pipeline`)
  could not pin what they ran (core tracker 1a49ad7a). For workflows/pipelines the
  YAML pin alone fully covers execution; they have no rendered prompt, so
  `--prompt-hash` is deliberately not offered there.

### Fixed

- **Ambiguous-name hint now names commands that exist.** When a name resolves to
  multiple definition types, the hint said "Add one of: `--type pipeline`" — but
  `exec run` has no `--type` flag (it belongs to `exec list`/`describe`), so the
  suggestion was un-followable. The typed subcommands are the disambiguation
  mechanism, and the hint now says so with the actual name filled in
  (`ulu exec pipeline academy-pipeline <target>`), including `exec agent`'s
  `-t` target shape.

- **Deep-analysis errors named at both consumer surfaces** (completes the registry-sdk
  0.43.0 adoption below — `def get` inherits the deep-aware predicate, but `exec agent`
  re-derives locally because core types `riskProfile` as an opaque Record):
  - `ulu def get`: a deep-errored profile prints "Deep analysis failed (reason) — could
    not determine", naming the failing layer instead of the generic sync-scan copy;
    `deep: null` still prints "Deep analysis pending."
  - `exec agent`: new pre-run advisory "Deep safety analysis failed — verdict is
    sync-only" for sync-clean definitions whose deep audit errored. An actual sync risk
    signal outranks the advisory; `--no-safety-warnings` suppresses it as before.

### Dependencies

- Bump `@uluops/registry-sdk` `0.42.0` → `0.43.0` — `isVerdictTrustworthy` is now
  deep-aware: a sync-clean definition whose background deep analysis **errored** no
  longer reads as trustworthy-clean (deep-error laundering, registry-api issue
  06afd6ad). `def get` inherits the fix through the predicate; `exec agent` needs
  the explicit branch above (opaque Record from core). `deep: null` (pending/skipped)
  stays trusted.
- Bump `@uluops/core` `0.30.0` → `0.32.0`:
  - **PDL stage gates enacted** — `gate.on_failure: abort` now hard-stops a pipeline
    (previously parsed but never read; hard build gates silently auto-passed). An
    abort-gated `steps:` stage that cannot execute because `allowStageSteps` is off
    fails the run loudly with the remedy instead of stamping PASS. `exec pipeline`
    surfaces the abort as a failed run; skipped downstream stages report `skipReason:
    'gate_abort' | 'gate_skip' | 'gate_early_exit'`.
  - **Stage output forwarding (0.31.0)** — multi-stage pipelines forward upstream
    results into downstream agents' prompts by default (kill switch:
    `ULUOPS_DISABLE_STAGE_FORWARDING=1`).
  - Integrity pins accepted by every core execution entrypoint (the API surface the
    new CLI flags ride on).

## [0.22.3] - 2026-07-07

### Fixed

- **A failed safety scan no longer renders as "clean"** (perverse-outcome finding P6). A sync
  scan that aborts (parse error, timeout) carries `aggregateRiskLevel: 'none'` as a sentinel
  meaning "could not determine", not a clean verdict. Previously `ulu def get` printed "No
  risk signals." and `ulu exec` stayed silent:
  - `def get` now prints "⚠️  Safety scan incomplete (reason) — could not determine." and a
    deep-analysis `error` status prints "Deep analysis incomplete — could not determine."
  - `exec` emits an incomplete-scan advisory before running (suppressible via
    `--no-safety-warnings`).

  Uses the new `isVerdictTrustworthy` predicate from `@uluops/registry-sdk` (0.42.0).

### Dependencies

- `@uluops/registry-sdk` `0.39.0` → `0.42.0` (safety-verdict trustworthiness surface).
- Bump `@uluops/core` `0.29.1` → `0.30.0` — decision-category threading: custom-vocabulary
  negative verdicts (EXPOSED, BEWITCHED, WDL-remapped BLOCK) now gate pipeline stages,
  commands, and workflow phases via the propagated `decisionCategory` instead of literal
  decision-string comparisons, plus the CWE-345 core-register-remap guard. Additive
  surface (`resolveDecisionCategory`, `ExecutionResult.decisionCategory`); CLI builds and
  463 tests pass unchanged against the new version.

## [0.22.2] - 2026-07-06

### Dependencies

- **Advanced to the sdk-core 0.15.0 coherent set:** `@uluops/core` `0.28.1` →
  `0.28.2`, `@uluops/ops-sdk` `5.4.0` → `5.6.0`, `@uluops/registry-sdk` `0.38.0` →
  `0.39.0`. sdk-core 0.15.0 adds the streaming transport (`requestStream`/`getStream`),
  inherited on the ops/registry low-level clients; the CLI does not consume it, so
  this is a pin-alignment patch — one `sdk-core@0.15.0` across the tree, no
  behavior change.

## [0.22.1] - 2026-07-03

### Dependencies

- **`@uluops/core` 0.27.0 → 0.28.1.** Two tracking-quality fixes land in `ulu exec`:
  - `systemMetrics` in tracked analysis summaries now carries the agent's
    cognitive measurements only (analysis-block `system_metrics`, else
    `domainMetrics`, else `null`) — the execution envelope
    (tokens/model/duration/cost) is no longer merged in; that telemetry
    already travels first-class on `agents[]`. Extraction facts move to
    `epistemicAssessment` (core 0.28.0).
  - Off-vocabulary analysis-record severities (register-style values like
    `structural` or `NOTABLE` from cognitive lens agents) no longer cause the
    SDK to reject the entire tracking save — severities are sanitized onto
    the tracker enum with the original preserved as `data.rawSeverity`
    (core 0.28.1). Previously such runs completed but went unrecorded.

## [0.22.0] - 2026-07-02

Closes the sdk-core 0.14.0 security-observability rollout at the CLI — the top of
the dependency tree — by both adopting the release and surfacing its security
events to the user.

### Added

- **Security-event warnings.** The CLI now wires `onSecurityEvent` into every
  ops/registry/core client it constructs (including the `auth` login/register
  flows) and surfaces events to the user on **stderr** (stdout stays clean for
  `--json` and pipes). A blocked upstream redirect prints a prominent
  possible-MITM warning; a rejected credential (401) and a failed token refresh
  print concise notices. Highest value on best-effort paths (e.g. result
  tracking) where the command itself does not error, so the event would
  otherwise be invisible. Suppressed under `--quiet`; the internal
  `auth_strategy_replaced` event is shown only under `--debug`.

### Dependencies

- **Bump `@uluops/core` 0.25.1 → 0.27.0, `@uluops/ops-sdk` 5.0.0 → 5.4.0,
  `@uluops/registry-sdk` 0.37.0 → 0.38.0.** Puts the entire CLI dependency tree on
  a single `@uluops/sdk-core@0.14.0` (redirect hardening, `baseUrl`
  embedded-credential rejection, sanitized `requestId`). `core@0.27.0` is what
  exposes the `onSecurityEvent` passthrough the CLI now consumes.

## [0.21.3] - 2026-06-28

### Added

- **`def get` now shows `uniqueExecutionCount` alongside `executionCount`.** The registry exposes two execution counts — `executionCount` (total runs) and `uniqueExecutionCount` (distinct actors, gaming-resistant) — and the formatted definition view surfaces both.

### Changed

- **Bumped `@uluops/registry-sdk` `0.36.0` → `0.37.0`** (adds `uniqueExecutionCount` to the definition shapes and `SORT_FIELDS`).

## [0.21.2] - 2026-06-28

### Changed

- **Inherited `ulu exec` options now work at the tail, like `--model`.** `--no-tracking`, `--project`, `--local-definitions`, `--registry-url`, and `--no-safety-warnings` are declared on the `exec` parent, so Commander silently dropped them when placed *after* the subcommand (the natural spot — e.g. `ulu exec agent foo -t . --model … --no-tracking`). The previous behavior detected the misordering and **failed loudly** ("must appear BEFORE the subcommand"); now they are transparently relocated ahead of the subcommand before parse, so either position just works. A token immediately after a subcommand value-taking option (e.g. the model after `--model`) is left in place, so it is never mistaken for a misplaced option. Replaces `guardInheritedOptionOrder` (reject) with `reorderInheritedExecOptions` (accept); help text updated. No behavior change when options are already placed before the subcommand.

### Dependencies

- Bumps `@uluops/core` `0.24.3` → **`0.25.1`**, picking up the fix that stops `total_effective_tokens` double-counting Google thinking tokens (the AI SDK already folds thoughts into `outputTokens`). `ulu exec` now renders correct effective totals for Gemini runs. Verified live against `gemini-3-flash-preview` (`total_effective == input + output`).

## [0.21.1] - 2026-06-24

### Fixed

- **Locally-resolved workflows now run (via `@uluops/core` 0.24.3).** `ulu exec workflow <name> --local-definitions <dir>` previously returned a silent `BLOCK` (score 0, 0 agents): core's local resolution skipped the WDL `steps[]` → `commands[]`/`agentRefs[]` normalization (0.24.2), and command-steps naming a definition published as both an agent and its per-agent command — every cognitive-lens analyst — threw on ambiguous resolution (0.24.3). Bumps `@uluops/core` `0.24.1` → `0.24.3`; no CLI code changes. Validated end-to-end on sonnet (`foundations` BLOCK/0-agents → HOLD/4-agents).

## [0.21.0] - 2026-06-23

### Added

- **Surfaces tracking failures instead of silently dropping them.** When a run executes successfully but recording it to the tracker fails (e.g. a free-tier `402 PROJECT_LIMIT` or `SUBSCRIPTION_REQUIRED`), `ulu exec agent`/`command`/`workflow`/`pipeline` now print a non-alarming `Run not recorded: <message>` line — and, for cap/tier failures carrying an `upgradeUrl`, append ` — upgrade: <url>`. Previously the dashboard link was silently omitted, leaving no signal the run wasn't recorded. Renders the new typed `trackingError` from `@uluops/core`. The run itself still succeeds — this is a notice, not an error.

### Changed

- `runs get-details` agent line renders `—` for scoreless agents (generators, executors) instead of a fabricated `null/100`.

### Dependencies

- **Bumped `@uluops/core` 0.23.0 → 0.24.1** (exact). Adds the typed `trackingError` (`{ code, statusCode, message, requestId, details }`) on agent/execution results that the new tracking-failure render consumes. (0.24.1 fixes the root-level `TrackingError` export that was missing from 0.24.0.)
- **Bumped `@uluops/ops-sdk` 4.0.1 → 5.0.0** (exact). The SDK's response schema now allows nullable `maxScore`; on 4.0.1 a scoreless run (null `max_score`) would throw a ZodError when parsed by `runs get-details` / `runs save`. Completes the score-nullability transition on the CLI's read path (the formatters were already null-aware as of 0.20.0).

## [0.20.0] - 2026-06-22

### Dependencies

- **Bumped `@uluops/core` 0.22.8 → 0.23.0** (exact). Core makes agent `score`/`maxScore` nullable — generators and executors produce artifacts, not scores, and now report `null` instead of a fabricated `0`/`100`. See `@uluops/core@0.23.0` for the full contract.

### Changed

- **The CLI now renders scoreless results honestly.** A generator/executor run no longer prints a fabricated `Score: 0/100` — the score line is omitted (and `--json` shows `score: null`, with `maxScore` absent). Per-category scores render `—` when null. Batch `exec agent` runs **exclude scoreless agents** from the "Average score" rollup (a null is no longer folded in as `0`, which previously dragged the average toward zero).

### Internal

- Followed `@uluops/core`'s `AgentResult` widening (`score`/`maxScore`/category/finding fields → `number | null`): null-guarded the result formatter and the `exec` batch summary; widened the category table column types. No change to scored (validator/analyst/forecaster) output.

## [0.19.2] - 2026-06-17

### Dependencies

- **Bumped `@uluops/ops-sdk` 4.0.0 → 4.0.1** (exact). Pulls in the username slug
  validator fix: `ulu auth update-profile --username <name>` now accepts
  hyphenated slugs like `ulu-labs` (previously rejected client-side by the old
  letter-start, underscore-only pattern). With the ops-api fold-in, setting a
  username via this command also confirms it — clearing the registry publish
  gate from the CLI. 460 tests green against 4.0.1.

## [0.19.1] - 2026-06-16

### Dependencies

- **Bumped `@uluops/ops-sdk` 3.3.0 → 3.4.0** (exact). Pulls in the CWE-20 defensive string-length ceilings on the issue-domain response schemas (`IssueResponseSchema`, `OccurrenceResponseSchema`, `IssueNoteResponseSchema`, `StatusHistoryResponseSchema`): a degenerate or malicious tracker server returning oversized fields now throws a `ZodError` at parse time instead of forcing a large heap allocation on the calling host. The CLI consumes these schemas in `issues history` picker mode and `formatIssue`, so the protection applies transparently to `ulu issues` / `ulu runs` reads. Compliant servers are unaffected. 460 tests green against 3.4.0.

## [0.19.0] - 2026-06-16

### Dependencies

- **Bumped `@uluops/core` 0.22.1 → 0.22.7, `@uluops/registry-sdk` 0.32.1 → 0.35.0, `@uluops/ops-sdk` 3.2.1 → 3.3.0** (all exact). Pulls in the registry-sdk `ResponseValidationError` + safety/`riskProfile`/`RetranslateResult` root exports, and the sdk-core 0.13.0 runtime fixes (`retries: 0` makes one attempt with a typed error; actionable 401 with the server reason preserved; `isApiKey()` enforces minimum length) — all via the upgraded core/SDK chain. 460 tests green against the new versions.

### Added

- **`ulu exec describe ... --version <v>` now fails closed** instead of silently printing the CLI version and exiting 0. Commander's program-level `-V/--version` is an immediate option that fires during parse (before any subcommand action or preAction hook), so a captive CI script that hardcoded `--version` against `describe` got the CLI version string + exit 0 rather than resolving the definition version. A pre-parse argv guard now detects this shadow and errors (exit 2) with a pointer to `--def-version` (or the `<name>@<version>` suffix). Bare `ulu --version` is untouched.
- **`ulu auth whoami --json` now emits the inferred credential source to stderr.** The default `--json` stdout shape stays frozen (adding a field is a breaking change under the JSON Output Stability Contract), but the most-captive population — CI debugging which identity authenticated — gets the source in the same invocation via stderr instead of being forced into a second non-JSON call.

### Changed

- **`auth whoami` credential-source label is now "Credential Source (inferred)"** (was "Credential Source"). The label is re-derived from flags/env by mirroring sdk-core's precedence ladder, not reported by the SDK; the "(inferred)" qualifier makes that honest and prevents the label from reading as an authoritative readout that could silently drift if sdk-core's precedence changes.
- **`exec --report` wording corrected from "mutually exclusive" to "disables tracker submission."** The relationship is asymmetric (report mode silently wins and forces no-tracking, with no hard-error guard even when `--project` is set), not a symmetric mutual-exclusion. README, option help, and the inline comment are reconciled.
- **The "Report mode enabled — tracking disabled" notice now survives `-q`** when tracking intent is explicit (`--project` or `ULUOPS_PROJECT`). Previously `--report --project X -q` (the CI shape) got neither a tracker record nor the disclosure that explains why.
- **`--exec-timeout` help corrected**: removed the unreachable/mislabeled "5m SDK fallback" precedence tier (exec's `--timeout` always provides a 600s/10min default, so the fallback can never be reached). Precedence now reads `--exec-timeout > definition default > --timeout (default 600s/10min)`.
- **`ulu issues history` now ships an examples help block** (`--help`), matching the other `issues` subcommands.

### Fixed

- Picker-mode `--json` output (`ulu issues history --project <slug>`, kind `issue.historyList`) now has a contract-anchor test pinning its bare-array shape and DESC-by-`updatedAt` sort.

### Internal

- Renamed a shadowing `issues` local in the history picker action to `recentIssues` (was shadowing the outer `issues` command builder).
- Test suite 460 cases (was 454): +2 whoami (inferred label + stderr-in-json), +5 `--version` shadow guard, +1 picker-`--json` anchor, report-notice test split into intent/no-intent paths.

## [0.18.4] - 2026-06-16

### Changed

- `runs list`/`details`/`archive`/`update` and `issues list` now declare the project as a required positional (`<project>`) instead of optional (`[project]`), so Commander reports a clear "missing required argument" error instead of falling through to a fallback message.
- Bumped `@uluops/core` to `0.22.1`.

### Fixed

- `exec` misplaced-option correction hint no longer appends a `<value>` placeholder for boolean inherited flags (e.g. `--no-tracking`, `--no-safety-warnings`); the placeholder now appears only for value-taking flags (`--project`, `--local-definitions`).
- `resolveProject` "no project specified" error now points to the positional-argument form instead of a `--project` flag that those commands do not accept.
- `issues list --priority` help and README now list the correct values (`critical`, `high`, `suggested`, `backlog`) — `high` was missing and the unsupported `all` was removed.

### Documentation

- Corrected all `exec` examples (README and command help) for the v0.16.0 argument-order change — parent options (`--project`, `--no-tracking`, `--local-definitions`) now appear before the subcommand.
- Fixed stale help-text examples: `runs details -n`, `runs save --project`, `def list --search`, and `issues close --reason` (removed the nonexistent `--status` flag).
- Documented previously-undocumented surfaces: `--json-envelope`, `ULUOPS_PROJECT`, `ULUOPS_MAX_CONCURRENCY`, `definitions update` options (`--change-type`, `--visibility`, `--display-name`, `--description`), `runs details -n`, `runs archive --before-date`, and `definitions list` filters (`--domain`, `--limit`, `--offset`).
- Clarified that `runs validate` previews against the live tracker and requires auth; added `ANTHROPIC_API_KEY` to the Quick Start at point of use.
- Documented `def get -m/--model`, `definitions create --visibility`, and the `issues list --all` shorthand; added a model-targeted render example.
- Shell-completion setup now uses `eval "$(ulu completion <shell>)"`, matching the tool's own `--help` and generated-script guidance.

## [0.18.3] - 2026-06-15

### Added

- **Run completeness in agent output.** `exec agent` now prints a `Completeness:` badge next to the decision when a run did not fully finish its work (`PARTIAL` / `FAILED`); clean runs are unchanged. This is distinct from the decision — a `PASS · PARTIAL` flags a positive verdict reached on incomplete coverage. With `--debug`, the underlying degradation markers (`budget.forced-wrap-up`, `steps.near-exhaustion`, `extraction.low-confidence`, etc.) and their detail are listed.

### Changed

- Bump `@uluops/core` to `0.22.0` (execution completeness & typed degradation markers). The engine-wide concurrency cap added in core 0.21.1 is tunable via `ULUOPS_MAX_CONCURRENCY` (default 8) — distinct from `exec agent -c/--concurrency`, which caps how many agent definitions run in parallel.

## [0.18.2] - 2026-06-15

### Changed

- Bump `@uluops/core` to `0.21.1` (agent-execution resilience hardening). Two behaviors surface through the CLI:
  - **Global LLM concurrency cap.** `exec` runs now bound total in-flight LLM calls across all fan-out (workflow phases, parallel steps, inline pipeline agents) via a shared limiter in core. Tune with the `ULUOPS_MAX_CONCURRENCY` env var (default 8). This is separate from `exec agent -c/--concurrency`, which caps how many agent definitions the CLI runs in parallel, and from a workflow's per-level `max_parallel`.
  - **maxSteps exhaustion is now explicit.** When an agent hits the `--max-steps` ceiling while still calling tools and returns no output, core throws a typed `MaxStepsExhaustedError` instead of emitting a silent low-confidence failure. The run surfaces a clear error (raise `--max-steps` or narrow the target) rather than a result indistinguishable from a crash.

## [0.18.1] - 2026-06-15

### Changed

- Bump `@uluops/core` to `0.21.0` and `@uluops/registry-sdk` to `0.32.1` — capability-gated structured-output-with-tools (Option C) and non-destructive extraction-confidence handling (Option B). A correctly-parsed decision is no longer overwritten by a low-confidence extraction method.

## [0.18.0] - 2026-06-14

### Added

- **`exec agent --hash` / `--prompt-hash`** — caller-pinned integrity verification. Supply expected `sha256:` hashes from a trusted channel; the resolved definition is verified fail-closed before execution. `--hash` pins the YAML (source + config); `--prompt-hash` pins the rendered prompt and is required (with `--hash`) for full agent executed-prompt integrity. On mismatch the run is **refused with exit code 4** (distinct from 1=usage/config and 2=API/runtime), printing expected-vs-actual. The flags are agent-only; `exec workflow|pipeline` reject `--prompt-hash` (they have no rendered prompt — pin the YAML instead). Requires `@uluops/core@0.20.0`.

### Changed

- Bump `@uluops/core` to `0.20.0` (frozen-artifact execution + caller-pinned verification).

## [0.17.1] - 2026-06-11

### Fixed

- **`exec agent --report` fails closed for multiple agents.** `--report` writes a single human-readable report and is single-agent only; passing multiple agent names with `--report` now errors instead of silently reporting on just one (captive-user run #12, PRA-FRA/H).
- Pin `@uluops/core` to `0.19.0` (per-model context-budget reconciliation).

## [0.17.0] - 2026-06-09

### Fixed

- **Honest error surfacing and flag behavior** (captive-user run #11). Surface underlying error messages instead of opaque failures, document the API base URL and show which credential source is in use, and make `--report` / `--version` / `--timeout` behave as documented.

## [0.16.0] - 2026-06-09

> Minor bump (breaking-for-scripts): `ulu exec` runs that previously tracked
> under a silently-inferred project name now require an explicit/confirmed
> project, and fail closed (exit 1) in non-interactive contexts.

### Changed

- **Inferred project names are now confirmed, not silently used.** When `ulu exec`
  runs with tracking on and no project resolves (`--project` or `ULUOPS_PROJECT`),
  the core SDK previously invented a project name from `basename(resolve(target))`
  — minting phantom tracker projects named `src`, `dist`, the cwd basename, etc.
  A captive automated caller never agreed to that name and couldn't act on the
  stderr-only warning, so it silently polluted the tracker (captive-user
  `PRA-FRA/H`). Now:
  - **At a TTY:** the CLI shows the project the run would be tracked under and
    asks to confirm (`This run will be tracked under inferred project "<name>".
    Proceed? [y/N]`). Confirm → the name is used explicitly; decline → cancel
    (exit 0).
  - **Non-interactive / CI:** there is no one to confirm an unintended name, so
    it **fails closed** — actionable stderr message + **exit 1**, before the model
    call. Pass `--project <name>`, set `ULUOPS_PROJECT`, or `--no-tracking`.
  - **Breaking for scripts** that relied on inference: CI `ulu exec` invocations
    must now name their project explicitly (which they should have been doing —
    inference silently scattered runs across phantom projects).
- **Inherited `exec` options placed after the subcommand are now a loud error.**
  `--project` / `--no-tracking` / `--local-definitions` / `--registry-url` /
  `--no-safety-warnings` are options of `ulu exec`, not the subcommand. Placed
  after the subcommand (`ulu exec agent foo -t . --project x`) Commander silently
  swallowed them, falling through to project inference and tracking under the
  wrong name with no signal (captive-user `PRA-FRA/M`). The CLI now detects this
  and exits 1 with the canonical order (`ulu exec --project <name> <subcommand>
  …`). A bogus flag already errored; a *known* inherited flag no longer slips
  through silently.

### Internal

- Replaced the advisory `warnIfProjectInferred` with `confirmInferredProjectOrExit`
  (reuses the 0.14.0 `confirmOrExit` TTY/non-TTY fail-closed pattern) and added a
  deterministic, parser-independent `guardInheritedOptionOrder` argv scan wired
  via an `exec` `preAction` hook. CLI-only change — no `@uluops/core` change
  required, since the CLI now resolves + confirms the project and passes it
  explicitly, so the SDK's inference fallback is never reached from the CLI.

## [0.15.0] - 2026-06-09

> Minor bump (additive, non-breaking): the default `--json` output shape is
> unchanged byte-for-byte. This release adds an **opt-in** versioned envelope and
> a documented stability contract on top of it.

### Added

- **`--json` Output Stability Contract.** `--json` output shapes are now treated
  as public API: a change to any default shape is breaking and requires a major
  version bump. This addresses a captive-user finding (`EPI-ASS/H`) — in v0.13.0
  the `issues history` and `deps get` `--json` shapes changed silently, breaking
  automated consumers with no way to detect the change. See the new "JSON Output
  Stability Contract" section in the README.
- **Opt-in versioned `--json` envelope.** Set `ULU_JSON_SCHEMA=1` (or pass the
  global `--json-envelope` flag) to wrap every `--json` payload as
  `{ schema, cliVersion, kind, schemaVersion, data }`. Scripts can pin `kind` +
  `schemaVersion` to detect a future shape change instead of failing silently.
  `data` is byte-for-byte identical to the default `--json` payload, so opting in
  changes how you *guard* the output, not how you *read* it. Default `--json`
  output (no env var / flag) is **unchanged**.
- **Per-output `schemaVersion` registry** (`SCHEMA_VERSIONS` in
  `src/formatters/json.ts`) as the single source of truth for output-shape
  versions. The two outputs that already shipped a breaking change in v0.13.0 —
  `issue.history` and `deps.get` — start at `schemaVersion: 2` to record it.
- **Contract-anchor tests** pinning representative `--json` shapes (`deps get`'s
  full envelope, `issues list`'s bare array, `issues history`'s envelope) so a
  future silent shape change fails CI.

### Internal

- All `--json` emission across the CLI now flows through a single `emitJson()`
  chokepoint (`src/formatters/json.ts`), replacing ~100 inline
  `console.log(JSON.stringify(...))` sites. This is the single point where output
  versioning and the stability policy are enforced. Default-mode output is
  byte-for-byte unchanged — proven by the full existing test suite passing with
  zero test edits.
- Extracted CLI version reading into a shared `getCliVersion()` (`src/version.ts`)
  used by both the entry point and the JSON envelope.

## [0.14.0] - 2026-06-09

> Minor bump (not patch): the non-interactive exit-code change below is breaking
> for any script that relied on the old silent exit-0 skip.

### Changed

- **Destructive delete commands now fail closed in non-interactive contexts.**
  `projects delete`, `runs delete`, and `definitions delete` previously printed a
  cancellation message and **exited 0** when run without `--yes` and without an
  interactive TTY (e.g. in CI or when called by an automated agent harness). A
  silent exit-0 skip is indistinguishable from a successful deletion to a captive
  automated caller, so the operation looked done when it had not run. These
  commands now write `Confirmation required, but stdin is not an interactive
  terminal.` to **stderr** and **exit 1** instead. Pass `--yes`/`-y` to proceed
  non-interactively. Interactive behavior is unchanged: at a TTY you are still
  prompted, and answering "no" cancels cleanly with exit 0.
  - **Breaking for scripts** that relied on the old exit-0 skip. Any automation
    that deletes resources must now pass `-y` explicitly (which it should have
    been doing — the old behavior silently no-op'd the deletion).
- **Unified the confirmation protocol across delete commands.** `definitions
  delete` previously used a divergent "To confirm, run again with --yes flag"
  message and never prompted, even at a TTY, while `projects`/`runs` used an
  interactive `[y/N]` prompt. All three now route through a single
  `confirmOrExit` helper, so confirmation behaves identically across resource
  types. `definitions delete` now also prompts interactively at a TTY.

### Internal

- Replaced the `confirmAction` util (which collapsed "user declined" and "no TTY
  available" into the same `false` return) with `confirmOrExit`, which
  distinguishes the two: a deliberate decline at a prompt exits 0; an inability
  to prompt fails closed with a non-zero exit. Added fail-closed test coverage
  for all three delete commands. Suite 418/418 passes.
- Source: captive-user analysis of `@uluops/cli` (tracker run #11, findings
  `cu-a1` PRA-FRA/H and `cu-a2` SEM-COM/H).

## [0.13.2] - 2026-06-08

### Fixed

- **`prepublishOnly` lint step now passes.** The `stripAnsi()` helper added in 0.13.1 used `// eslint-disable-next-line no-control-regex` comments to suppress the control-byte regex warnings, but this package uses **Biome**, not ESLint — the comments had no effect, and `npm run lint` (called by `prepublishOnly`) failed at publish time with 4× `lint/suspicious/noControlCharactersInRegex` errors. Replaced with Biome's `// biome-ignore lint/suspicious/noControlCharactersInRegex: <reason>` syntax per directive, restructured the function with a single chained-replace expression so each suppression sits immediately above its target regex. Caught when running the actual publish chain.

### Internal

- Ran `biome check --write src/` to clear two pre-existing formatter errors in `src/commands/issues.ts` (multi-line wrap of the `renderHistoryEnvelope` `case 'note'` block) and `src/commands/deps.ts` (similar wrap). Pure formatting changes — no semantics. Suite 417/417 still passes.

## [0.13.1] - 2026-06-08

Post-implementation hardening on the 0.13.0 wave. No breaking changes;
all improvements are defensive, doc-fix, or test-strengthening.

### Security

- **ANSI escape stripping on all server-controlled string renders (CWE-116).** New `stripAnsi()` helper in `src/utils.ts` neutralizes terminal injection vectors: CSI sequences (`\x1b[...m`), OSC sequences (`\x1b]...\x07` — title spoofing), and bare control bytes below 0x20. Applied at every `console.log` site that prints SDK-returned `name`, `version`, `context`, `title`, `agentName`, `noteType`, `createdBy`, or `content`. The SDK schemas constrain length but did not strip control bytes; a compromised registry/tracker API could otherwise return `\x1b[2J\x1b[H[SUDO] Password:` and clear the operator's terminal. Compliant servers are unaffected.
- **Bump `@uluops/ops-sdk` 3.2.0 → 3.2.1.** Picks up CWE-20 `.max()` bounds on history event string fields (`agentName`/255, `description`/10k, `reason`/2k, `content`/10k, `createdBy`/200), `Extract<>` → `z.infer<>` constituent event types, and the README envelope-shape fix.
- **Bump `@uluops/registry-sdk` 0.31.0 → 0.31.1.** Picks up CWE-674 pre-parse depth guard on the dependency graph (`MAX_SAFE_GRAPH_DEPTH=50` server-side throws `RangeError`) and CWE-20 `.max()` bounds on `name`/`version`/`context` fields. The CLI also carries a client-side `MAX_RENDER_DEPTH=60` defense-in-depth ceiling in `printTree` for the case where the SDK guard is bypassed (mocked clients, schema changes).

### Changed

- **`ulu issues history` action callback extracted.** The 139-line, 4-deep-nested callback in `issues.ts` was split: the event-rendering loop is now `renderHistoryEnvelope(envelope)` at module scope. Picker and fingerprint-resolution branches stay inline. No behavior change.
- **Exhaustiveness guard added to the `HistoryEvent` switch.** `default: { const _exhaustive: never = event; ... }` ensures `tsc` fails compilation if `@uluops/ops-sdk` adds a 4th event variant — forcing a deliberate decision rather than a silent passthrough.

### Fixed

- **Inline truncation pattern replaced with the existing `truncate()` helper.** Three sites in the event renderer were duplicating `.slice(0, 200) + (length > 200 ? '...' : '')`. Now they use `truncate(stripAnsi(content), MAX_EVENT_DETAIL_DISPLAY)` with a named constant. Closes optimizer STR-EXC/M.
- **Removed redundant `as Dependent[]` cast** in `deps.ts:139` — `dependents` is already typed as `Dependent[]` from `DependentsResponse`.

### Docs

- **README example for `ulu issues history`** now shows all three invocation modes (by UUID, by fingerprint + `--project`, picker mode by `--project` alone). Was previously a single-line bare-UUID example.
- **README example for `ulu deps get`** now shows `--tree` rendering, `--max-depth`, and a `deps dependents` example. Was previously just a one-line listing.
- **README `--json` BREAKING callout** for `ulu issues history` — was only in the CHANGELOG, now also above the Issues section examples.
- **CHANGELOG `[0.13.0]` Dependencies section** updated to reflect the actual shipped pins (3.2.1 / 0.31.1 — not 3.2.0 / 0.31.0 as previously stated). This entry's Security section now also calls out the CWE-20 / CWE-674 chain explicitly.

### Tests

- **MAX_RENDER_DEPTH=60 truncation test** added — builds a 62-deep chain, asserts the truncation marker `"... (truncated at depth 60)"` fires. Without this, a regression removing the depth guard would pass all tests.
- **Mock factory `createIssue()` field rename**: `validator` → `agent`. The SDK schema field is `agent`; pre-r2 the mock shipped an undefined `agent` and a phantom `validator` key. Tests that asserted on agent rendering passed only because they checked counts, not the rendered value.
- **`--full` mock corrected**: occurrences use `agentName` not `validator`; details envelope key is `history` not `statusHistory`. Plus a new assertion (`'code-validator at src/index.ts:42'`) anchors the agent-name rendering.
- **`noteType: 'investigation'` → `'context'`** in the merged-envelope test. The SDK enum only allows `context | resolution | blocker`; the invalid value worked only because the mock client bypasses Zod.

Suite 414 → 417.  Build + typecheck + lint clean.

## [0.13.0] - 2026-06-08

### Added

- **`ulu issues history --project <slug>` (picker mode).** Run with `--project` alone (no positional arg) to list the project's recent issues sorted by last activity, with fingerprint-prefix handles, status, and title. Surfaces a hint for drilling in. Solves the human-discoverability gap — operators no longer need a UUID or full fingerprint in hand to find a starting point. Server returns by priority then recency, so the picker biases toward critical/high issues with recent activity (`--limit` is honored).
- **`ulu issues history <id-or-fingerprint> --project <slug>`.** The positional arg can now be a fingerprint when `--project` is set; the CLI resolves the fingerprint to an issue id via `getByFingerprint` and then fetches history. Matches the existing `by-fingerprint` / `update-by-fingerprint` ergonomics so operators can work from the human-readable handle they already have.

### Changed

- **`ulu issues history <id>` now renders the merged history envelope** introduced by ops-sdk v3.2.0 (live-tests T2 §3.1, Bug A/B/C). The dedicated history endpoint used to return a bare `StatusHistory[]` and silently dropped occurrences + notes; it also destroyed rows on undo, leaving a non-monotonic audit trail. The new envelope merges all three event sources into a single timestamp-sorted stream with a discriminated `type` field (`'occurrence' | 'status' | 'note'`). The CLI now iterates `events[]` and renders:
  - `status` events with an `[undo]` marker for tombstones, a `Reverts: <id>` line when the row reverts an earlier change, and the reason line as before
  - `occurrence` events with agent name, run id, and a truncated description
  - `note` events with note type, author, and a truncated content body
  A `⚠ Truncated to most recent N of M events` warning surfaces when the server applies the 1000-event ceiling.
- **BREAKING (JSON output):** `--json ulu issues history` now emits the `IssueHistoryEnvelope` shape (`{issueId, events, totalEvents, truncated}`) instead of a flat `StatusHistory[]`. Scripts consuming `result[0]` or `Array.isArray(result)` need to switch to `result.events`. The bare-array shape was lossy on F10 (occurrences + notes were dropped on the server side, then undo destroyed status rows) so most real consumers were already getting `[]` before the fix landed.
- **`ulu deps get` / `ulu deps dependents` now render the real envelope shapes** (live-tests T2 §3.5, R12). registry-sdk v0.31.0 fixed both endpoints to return real structured graphs/lists instead of the silent `{}` they used to parse to. The CLI used to defend against the broken contract with `data.nodes ?? data.flat ?? []` fallbacks; that scaffolding is gone. `deps get` now prints a flat indented list by default (each line tagged with its `(depth N)`) and accepts `--tree` to render the recursive graph as an indented tree with `[context]` labels per edge (`[invokes.agent]`, `[stage "Final Checks"]`, `[dependencies.requires]`, etc). `deps dependents` now shows `← context` arrows so operators can see which reference type each consumer uses.
- Removed: the unused `cycleDetected` / `cycles` warning — the registry API never tracked those.

### Dependencies

- `@uluops/ops-sdk` 3.1.2 → 3.2.1 (envelope types: `IssueHistoryEnvelope`, `HistoryEvent`, `TransitionType`; plus 3.2.1's CWE-20 `.max()` string bounds on event fields).
- `@uluops/registry-sdk` 0.30.2 → 0.31.1 (R12 envelope types: `DependencyGraphResponse`, `DependentsResponse`, `Dependent`, `FlatDep`, recursive `DependencyNode`; plus 0.31.1's CWE-674 depth guard + CWE-20 string bounds).

### Internal

- Issues test suite gained 3 new history-renderer cases (merged-event rendering with all 3 event types + undo tombstone, truncation warning, empty envelope). Picker mode added 3 more cases (sorted list, empty project, no-arg error). Deps test suite fully rewritten for R12 envelope shape (5 cases: flat default + tree view + no-deps + populated dependents + no-dependents). Suite 408 → 414.

## [0.12.9] - 2026-06-05

### Changed

- **Ambiguous-name disambiguation hint now uses the actual types from the SDK error message.** Previously the hint suggested `--type <agent|command|workflow|pipeline>` regardless of which types actually matched the name, leaving operators to guess. The hint now parses `(agent, command)` from the SDK's "Multiple definitions named X found" message and emits one concrete `--type <name>` line per match, gated through a known-types whitelist so unexpected tokens in the message are dropped. Operators copy-paste a real flag instead of choosing from four hypotheticals.
- **`ulu exec describe` with no name now lists all definitions** instead of printing commander's `error: missing required argument 'name'`. Operators land on the help page only when they pass `-h`. `--type` is honored as a filter in the no-name case (equivalent to `ulu exec list --type <t>`). Existing behavior with a name is unchanged.

### Internal

- 1 new `extractAmbiguousTypes` test in `test/context.test.ts` covering the type whitelist filtering; 2 new `exec describe` no-name tests in `test/commands/exec.test.ts` (unfiltered list, --type-filtered list). Suite now 408 cases (+3).

## [0.12.8] - 2026-06-05

### Added

- **`ulu exec describe` now accepts `-t/--type` and `-v/--version` flags.** Resolves the longstanding gap where the SDK's "Multiple definitions named X found (agent, command). Specify type explicitly" error was unactionable — the CLI had no way to pass the type through. `ulu exec describe socrates-explorer --type agent` now works. Both flags forward to `client.describe(name, version, type)`, which gained the matching pass-through in `@uluops/core` 0.18.5.

### Fixed

- **`handleCoreError` no longer slaps the auth-credentials hint on every `ConfigurationError`.** The previous behavior printed `Hint: Check ULUOPS_API_KEY and ANTHROPIC_API_KEY environment variables.` after any `ConfigurationError`, including SDK ambiguous-name errors and path-traversal validation errors that have nothing to do with credentials. Replaced with a regex gate (`isAuthRelatedMessage`): the auth hint now appears only when the error message references API keys, credentials, tokens, or auth/authorization/unauthorized/forbidden. Messages matching `/multiple definitions named/i` get a targeted disambiguation hint pointing to `--type`. Unmatched messages get no hint, letting the SDK message speak for itself.

### Changed

- **`@uluops/core` bumped 0.18.4 → 0.18.5** for the `client.describe(name, version?, type?)` signature extension.

### Internal

- 2 new `handleCoreError` tests in `test/context.test.ts` covering the disambiguation-hint branch and the no-hint-for-unrelated-message branch; 1 new test in `test/commands/exec.test.ts` verifying `--type`/`--version` forward to `client.describe`; existing describe test updated for the new three-arg call shape. Suite now 405 cases (+3).

## [0.12.7] - 2026-06-05

### Fixed

- **`ulu exec describe` no longer renders `[object Object]` for array-of-object fields.** `formatKeyValue` in `src/formatters/table.ts` previously fell through to template-string coercion for any array, invoking `Array.prototype.toString()` and stringifying object elements as `[object Object]`. Visible on `calibration_examples` and any future ADL/CDL field shaped as `Array<Record<string, unknown>>`. Arrays of objects now recurse into nested key-value blocks; each entry is printed as a bulleted record with its own indented sub-fields. Primitive-array behavior (`tags`, `tools`, `regions` joined with commas) preserved.
- **Multi-element long-string arrays in `describe` now render as bullets instead of one comma-joined blob.** Affects fields like `downstream_handoff.<target>` where each entry is an independent rationale string. Heuristic: arrays with >1 element AND any element exceeding 40 chars switch to bullet rendering. Short string arrays (tags, tool lists) stay inline.

### Internal

- 4 new `formatKeyValue` tests in `test/formatters/table.test.ts` — array-of-objects rendering, primitive-array inline behavior, multi-element long-string bulleting, and single-element long-string inline fallback. Suite now 402 cases (+4).

## [0.12.5] - 2026-06-02

### Security

- **`~/.uluops` directory now created with `0o700` permissions.** Previously fell through to the OS umask default (typically `0o755`), making the directory listing — which exposes profile names — readable to other users on shared/multi-user systems. The credential file itself was already `0o600` via `writeFileAtomic`, so this closes the listing-side gap. On every credential write the CLI also runs a best-effort `chmodSync(configDir, 0o700)` to tighten any pre-existing directory that was created at the older default; failures (e.g., root-owned dir) are ignored.

### Added

- **`--timeout` now appears in the README Global Options block** with the dual default (`30000` for ops/registry, `600000` for exec) matching the in-CLI `--help` output. Resolves a docs gap left over from when the option existed but was undocumented.
- **4 `stripBom` tests** in `test/utils.test.ts` covering the BOM-stripping branch, the non-BOM pass-through, the empty-string edge, and the position-0-only stripping guarantee.

### Changed

- **Extracted `hasCredentials` helper in `src/context.ts`.** Collapses the three-way duplicated `apiKey || sessionToken || (email && password)` OR-chain at `createOpsContext`, `createRegistryContext`, and `createCoreContext` into a single function with a local `CredentialFields` type. No cross-SDK import; the CLI's credential model stays the CLI's concern. Param of `requireCredentials` renamed from `hasCredentials` to `present` to avoid shadowing.

### Internal

- Test suite now 398 cases (+4).

## [0.12.4] - 2026-06-02

### Added

- **Warning when `--project` is omitted with tracking enabled.** `exec run`, `exec agent`, `exec command`, `exec workflow`, and `exec pipeline` now print a stderr advisory showing the project name the SDK would silently infer from `basename(resolve(target))` and pointing to `--project` or `--no-tracking`. Suppressed under `--quiet`, `--json`, when `ULUOPS_PROJECT` is set, or when the operator passes `--project` explicitly. Surfaces the phantom-project class of bug (`exec agent foo ./src` creating a project literally named `src`) without breaking the one-line ad-hoc invocation pattern. The structural fix lives in `ops-uluops-api` issue `76f1c7e6`.
- **Inherited options now visible on `exec` subcommand help.** `ulu exec agent --help`, `ulu exec pipeline --help`, etc. now list `--project`, `--no-tracking`, `--no-safety-warnings`, `--local-definitions`, `--registry-url` as inherited from the parent `exec` command, plus a pointer to global flags. Previously these were invisible in subcommand help, leading operators to believe tracking and project-scoping weren't available on the subcommand they were looking at.
- **Default exec timeout: 10 minutes.** `createCoreContext` now passes `timeout: 600_000` to `UluOpsClient` when `--timeout` is not specified, overriding the SDK's internal 5-minute fallback with a single predictable CLI-owned ceiling that accounts for model cold-start and long agent execution. Ops/registry HTTP timeout remains 30s. `--timeout` help text updated to reflect both defaults.
- **`zod@4.3.6` added as a direct dependency** (exact pin, matching `@uluops/ops-sdk`'s pin) to back the new `runs update` input schema.

### Changed

- **Type-safety refactor of `exec` action callbacks.** Replaced all `cmdOpts['key'] as string | undefined` casts (and one related `opts.featuresList as string`) with the existing `optString(opts, key)` helper. The helper was already in-file; usage is now uniform across all six action callbacks. Behavior unchanged.
- **`runs update --file/--stdin` JSON input now Zod-validated.** Replaced the unguarded `(await readJsonInput(options)) as { agents?: unknown[] }` assertion with a `safeParse` against a minimal `RunsUpdateJsonInputSchema`. Validates `agents[].name`, `decision`, and numeric ranges before the network round-trip; passes through unknown fields (`.passthrough()`) so the API remains the canonical authority. Invalid input now exits with a clear `Invalid JSON input for runs update: <zod error>` message instead of forwarding malformed payloads.
- **`runPipeline` double assertion removed.** `src/commands/exec.ts` previously cast `ctx.client` through `unknown` to access `runPipeline`. The method has been public on `UluOpsClient` since 0.18.0; the cast (and the dependent `as ExecutionResult` on the formatter call) was stale. Direct call now.

### Fixed

- **README documents `-t/--target` on `exec agent`.** The required option was missing from the "Agent-specific options" table.
- **README documents `def get --rendered` options.** `--target <harness>` and `-o, --output <path>` were undocumented; added to the listing and two example invocations.

### Removed

- **`@uluops/sdk-core` no longer listed as a direct dependency.** Verified unimported in `src/`/`test/`; remains transitively available via `@uluops/ops-sdk` and `@uluops/registry-sdk`.

### Internal

- 20 new tests across `test/utils.test.ts` (writeFileAtomic — 6), `test/commands/exec.test.ts` (`exec pipeline` happy/prompt/JSON/error paths plus `warnIfProjectInferred` 7-case matrix — 11), and `test/commands/runs.test.ts` (Zod validation — 4). Test suite now 394 cases.
- `warnIfProjectInferred` exported as `@internal` for direct unit testing rather than driving it via Commander argv plumbing.

## [0.12.3] - 2026-06-02

### Changed

- **`--report` now implies `--no-tracking`.** Empirical verification of 0.12.2 (`openai:gpt-5.5` and `anthropic:claude-sonnet-4-6` against the CLI source) revealed that the Phase 2 report-mode directive is overruled by AI SDK structured-output enforcement at the API level — OpenAI's strict `json_schema` mode prevents prose emission entirely, and even on Claude the schema-validated extraction path breaks. 0.12.3 resolves this by signaling `reportMode: true` to `@uluops/core@0.18.3`'s new gating logic (which omits the output schema from the AI SDK call), and force-sets `trackResults: false` to preserve the tracker's schema-validated analytics contract. The exclusivity is unconditional. When the operator's terminal is not in quiet mode, a one-line stderr notice prints: `Report mode enabled — tracking disabled. For tracker submission, run without --report.`
- **Bumps `@uluops/core` to `0.18.3` (exact pin).** Required for the `reportMode` plumbing on `ExecutionOptions` / `ResolvedExecutionContext` / `AgentExecutor.execute` and for the `OutputExtractor` discriminator-first regex chain.

### Internal

- Three new tests in `test/commands/exec.test.ts` pin the v0.1.1 contract: `--report` alone forces `reportMode=true`/`trackResults=false`/stderr notice; non-report invocations leave `reportMode` undefined and respect `--no-tracking`; `--report` in quiet mode suppresses the notice without affecting flag mutation.

## [0.12.2] - 2026-06-02

### Added

- **`--report` flag now produces publication-quality reports.** When `--report` is set on `ulu exec agent`, the CLI injects a report-mode directive into the operator prompt steering the agent to compose a human-readable artifact in the form appropriate to its cognitive lens (prose, narrative, structured sections, dialectical passages). Previously `--report` wrote whatever raw findings the agent produced; now the agent knows it is producing a report for human readership. The structured findings (tracker submission, `--features-list` JSON) continue to flow as sibling artifacts, unchanged.
- **`-o, --output <path>` flag on `exec agent`** provides explicit destination override for `--report`, with precedence over the `--report` positional argument and the cwd default.
- **`--report [path]` is now an optional argument.** Called as `--report` (no path), it defaults to `./<agent-name>-report-<YYYYMMDDTHHmmss>.md` in cwd. The prior `--report <path>` form continues to work via Commander's optional-argument semantics.

### Changed

- **Bumps `@uluops/core` to `0.18.2` (exact pin).** Required for the lifted 32 KiB → 512 KiB `rawOutput` truncation cap; publication-quality reports empirically observed at 33–208 KB would otherwise be silently clipped — frequently mid-JSON, which also corrupted analysis-block extraction.

### Internal

- Exported `resolveReportPath`, `applyReportModeDirective`, and `REPORT_MODE_DIRECTIVE` (all marked `@internal`) from `commands/exec.ts` to support unit testing. 11 new tests added in `test/commands/exec.test.ts` pin the path-resolution precedence (`--output` > positional > default), the prompt-composition rules, and the contract between the directive's `\`\`\`json analysis` fence marker and core's `AnalysisSummaryExtractor` regex.

## [0.12.1] - 2026-06-01

### Fixed

- **Install no longer fails on `ETARGET No matching version found for @uluops/ops-sdk@3.0.0`.** `0.12.0` transitively required `@uluops/core@0.18.0`, which had been published with broken pins to `@uluops/ops-sdk@3.0.0` and `@uluops/registry-sdk@0.30.0` — both subsequently unpublished from the registry. This release pulls in `@uluops/core@0.18.1` which repaired those references, unblocking fresh installs.

### Security

- **Bump full UluOps dep chain to today's hardened versions.** `@uluops/sdk-core` 0.11.0 → 0.11.1, `@uluops/ops-sdk` 3.0.3 → 3.0.5, `@uluops/registry-sdk` 0.30.1 → 0.30.2, `@uluops/core` 0.18.0 → 0.18.1. All packages now resolve to a single `@uluops/sdk-core@0.11.1` instance in `node_modules` (no duplicate nested copies), so the sdk-core security hardening — `redirect: 'error'` on all fetch sites, `stripControlChars` in error messages, widened `SENSITIVE_KEYS`, `REDACTED_DETAIL_KEYS` `column` fix, and `sanitizeString` URL-userinfo + bare JWT coverage — applies uniformly across every SDK code path the CLI invokes. See `@uluops/sdk-core` CHANGELOG 0.11.1.

### Supply chain

- **Pin remaining caret deps to exact versions.** `commander`, `ora`, `@biomejs/biome`, `@types/node`, `@vitest/coverage-v8`, `tsx`, `typescript`, `vitest` stripped of caret ranges per the UluOps exact-pinning policy adopted 2026-06-01 in response to the RedHat-class supply-chain attack pattern.

## [0.12.0] - 2026-06-01

### Changed

- Bumps `@uluops/sdk-core` to `0.11.0`, `@uluops/ops-sdk` to `3.0.0`, `@uluops/registry-sdk`
  to `0.30.0`, `@uluops/core` to `0.18.0` (all exact pins). Aligns with the sdk-core
  schema-removal cascade.

### Fixed

- `ulu definitions publish` now correctly destructures the `PublishResult` (registry-sdk
  0.29.0 changed the return type from `Definition` to `{ definition, warnings }`).
  Surfaces non-fatal publish warnings instead of crashing with `Cannot read properties of
  undefined`.
- `ulu forks lineage` was reading `result.chain` and `result.current` (untyped) through
  the typed `ForkLineage` interface, which only declares `{ isFork, fork, source }`.
  Refactored to use the `asFlexibleResponse` cast it already had imported, with explicit
  inner types for the legacy `chain`/`current` shape.

## [0.11.0] - 2026-05-27

### Added

- **`ulu languages` command** (alias: `ulu lang`) — browse definition language schemas. `ulu lang` lists all 4 languages with current versions. `ulu lang adl` shows metadata for a specific language. `ulu lang adl --json` returns full schema content. `ulu lang adl -o schema.json` writes the JSON Schema to a file.

## [0.10.2] - 2026-05-27

### Removed

- **`ulu config` command** — profile-based configuration (`config list`, `config set`, `config get`, `config unset`, `config profiles`, `config use`, `config path`) has been removed. The feature was structurally complete but mostly hollow — only `defaultProject` was consumed at runtime, while `opsBaseUrl`, `registryBaseUrl`, `json`, `quiet`, and `debug` stored in profiles had no effect on CLI behavior. Use environment variables and CLI flags instead.
- **`defaultProject` profile fallback** — `resolveProject` no longer reads `~/.uluops/profiles.json`. Pass `--project <name>` explicitly.

### Fixed

- **Removed stale `models sync` test** — test referenced a subcommand that was removed from the implementation but not the test suite.

## [0.10.1] - 2026-05-27

### Fixed

- **`file:` dependencies replaced with npm version ranges** — `@uluops/core`, `@uluops/ops-sdk`, `@uluops/registry-sdk`, and `@uluops/sdk-core` were using local `file:` references that broke when installed from npm.

## [0.10.0] - 2026-05-27

### Added

- **Risk profile display in `ulu def get`** — definitions with safety scan results now show risk level, signal count, and scanner version in the output.
- **Runtime advisory on `exec agent`** — when executing an agent with elevated risk signals, the CLI displays a warning before execution begins.
- **`--no-safety-warnings` flag on `exec agent`** — suppresses runtime safety advisories for trusted definitions or CI environments.
- **Provenance display** — `ulu def get` now shows authorship provenance metadata (author, co-authors, model attribution) when available.

## [0.8.0] - 2026-05-22

### Added

- **`-o, --output <path>` on `def get --rendered` and `def render`** — write rendered output directly to a file instead of stdout (e.g., `ulu def get agent code-validator --rendered --target codex -o code-validator.toml`).
- **`-c, --concurrency <n>` on `exec agent`** — bounds parallel agent execution (default: 5). Prevents resource exhaustion when running many agents simultaneously.
- **SIGINT/SIGTERM handlers** — Ctrl-C during long-running exec commands now exits cleanly with code 130 instead of leaving orphaned spinners.
- **Default 30s HTTP timeout** — ops and registry clients now default to 30 seconds instead of hanging indefinitely when the API is unresponsive. Override with `--timeout`.
- **Biome linter** — `npm run lint` and `npm run lint:fix` scripts for style consistency enforcement.
- **19 new tests** — `getErrorCode`, `inferDefinitionType`, `resolveDefinitionType`, `resolveProject`, `redact` boundary, `SubscriptionRequiredError` upgrade box rendering. Suite: 349 → 368.

### Changed

- **`--timeout` on `exec agent` renamed to `--exec-timeout`** — disambiguates from the global `--timeout` (HTTP request timeout) to avoid silent overlap where one flag sets both.
- **`readJsonInput` and `stripBom` extracted to `utils.ts`** — I/O utilities previously co-located in `runs.ts` are now shared alongside `readFileOption` and `writeFileAtomic`.
- **Type-safe Commander option reading** — `getMergedOptions` uses per-field `typeof` guards instead of blanket `as ExecOptions`. `buildExecOptions` uses `optString()` helper instead of unguarded `as string` casts.
- **`runs validate` now validates required fields** — same field guards as `runs save` (project, workflowType) applied before API call.

### Fixed

- **EPIPE crash on broken pipe** — piping CLI output to `head`, `less`, or a truncated consumer no longer crashes with `Error: write EPIPE`. The CLI exits cleanly.
- **`writeReportFiles` errors no longer masked** — file I/O failures in `--report`/`--features-list` now show filesystem-specific messages instead of misleading SDK error hints.
- **`getErrorCode()` replaces unguarded `as NodeJS.ErrnoException`** — 3 catch blocks now use safe extraction with `instanceof` + `'code' in error` guard.
- **Stale `render.test.ts` deleted** — test file imported a module removed in v0.5.0.
- **All devDep vulnerabilities resolved** — fresh lockfile eliminates 4 HIGH + 2 MODERATE findings in vitest/vite transitive dependencies.
- **`.env` permissions hardened to 0600** — was world-readable (0644) on disk.

## [0.7.1] - 2026-05-21

### Fixed

- **`--target-model` renamed to `-m, --model`** — natural flag name for model override on `def get --rendered`. Old `--target-model` was unintuitive.

## [0.7.0] - 2026-05-21

### Added

- **Multi-harness rendering** — `ulu def get --rendered` now accepts `--target` to render definitions for different AI harnesses: `claude-code` (default), `opencode`, `codex`, `gemini-cli` (with aliases `claude`, `oc`, `gemini`).
- **Target model override** — `--model` / `-m` sets the model in the rendered output envelope (e.g., `--target opencode --model gpt-5.3-turbo`).

## [0.6.0] - 2026-05-21

### Added

- **Default project fallback** — commands that take a `<project>` argument (`runs list`, `runs latest`, `runs details`, `runs diff`, `runs archive`, `runs update`, `issues list`) now fall back to `defaultProject` from config when the argument is omitted. Set it once with `ulu config set defaultProject <name>`.
- **Interactive auth login** — `ulu auth login` now prompts for email and password when flags are omitted and a terminal is available. Password input is masked.
- **`--all` flag on `issues list`** — issue list now defaults to `--status open`. Use `--all` to show all statuses.
- **Interactive delete confirmations** — `ulu projects delete` and `ulu runs delete` now prompt for y/n confirmation instead of requiring `--yes`. The `--yes` flag still works for CI/scripting.
- **Exec elapsed time feedback** — single-agent `exec agent` runs show elapsed seconds in the spinner every 5s. Parallel agent runs print per-agent results as they complete.
- **Auto-detect stdin** — `ulu runs save` and `ulu runs validate` auto-detect piped input, no `--stdin` flag needed. `cat results.json | ulu runs save` just works.

## [0.5.0] - 2026-05-21

### Added

- **Help after error** — every Commander error now shows the full usage, options, and examples. No more guessing the syntax from `missing required argument 'name'`.
- **Usage examples on all command groups** — `ulu projects`, `ulu runs`, `ulu issues`, `ulu exec`, `ulu def`, `ulu analytics`, `ulu auth`, `ulu config`, `ulu models`, `ulu versions`, `ulu deps`, `ulu forks`, `ulu executions`, `ulu translation`, `ulu completion`, `ulu taxonomy`, and `ulu render` all show examples in `--help` output.
- **Command aliases** — `ulu p` (projects), `ulu r` (runs), `ulu i` (issues), `ulu a` (analytics), `ulu x` (exec). `ulu def` (definitions) already existed.

### Changed

- **Polished subcommand descriptions** — 14 subcommand descriptions rewritten to guide usage (e.g. "Get a definition" → "Get a definition by type, name, and optional version").
- **Dotenv tip noise suppressed** — upgraded `@uluops/sdk-core` to 0.10.1 which passes `quiet: true` to dotenv v17, eliminating the `[dotenv@17.2.4] injecting env ... -- tip: ...` output on every invocation.

### Removed

- **Dead `render.ts`** — orphaned command file that was never registered (render functionality lives in `ulu def render` and `ulu def get --rendered`).

## [0.4.0] - 2026-05-21

### Changed

- **`ulu render` removed** — `render preview` moved to `ulu def render`, `render get` moved to `ulu def get --rendered`. All definition operations now live under one command group.
- **Type auto-detection from filename** — `ulu def validate` and `ulu def render` no longer require the `type` argument. Type is inferred from the filename pattern (e.g., `*.agent.yaml` → agent). Explicit type still accepted.
- **`--rendered` flag on `ulu def get`** — fetches rendered markdown for a published definition. Replaces the old `ulu render get` command.

## [0.3.0] - 2026-05-21

### Added

- **`ulu exec pipeline` subcommand** — execute multi-stage pipelines from the CLI, mirroring the `exec workflow` pattern. Supports `-m`/`--model` and `-p`/`--prompt` flags.

### Dependencies

- `@uluops/core` — requires v0.15.0+ for `runPipeline()` support

## [0.2.1] - 2026-05-21

### Fixed

- **Global install crash** — replaced `file:` dependency references for `@uluops/ops-sdk`, `@uluops/registry-sdk`, and `@uluops/sdk-core` with npm version ranges. Global installs (`npm i -g`) previously failed with `ERR_MODULE_NOT_FOUND` because `file:` paths are unresolvable outside the monorepo.

## [0.2.0] - 2026-05-21

### Added

- **`--prompt` / `-p` flag on all exec subcommands** — pass an operator directive or context to agent runs via `exec run`, `exec agent`, `exec command`, and `exec workflow`. The prompt is threaded into `ExecutionInput.prompt` and appears as a `Directive:` section in the agent's initial message. Especially useful for generator agents that need to know *what* to create.

### Dependencies

- `@uluops/core` — requires v0.13.0+ for `ExecutionInput.prompt` and `runAgent(name, string | ExecutionInput)` support

## [0.1.0] - 2026-02-06

### Added
- Unified `ulu` CLI command wrapping both `@uluops/ops-sdk` and `@uluops/registry-sdk`
- Commander.js-based command framework with global options (`--api-key`, `--profile`, `--json`, `--debug`, `-q`)
- Profile-based configuration system with `~/.uluops/profiles.json` and `~/.uluops/credentials.json`
- **Auth commands**: login, logout, whoami, register, forgot-password, reset-password, change-password, profile, update-profile, sessions list/revoke, api-keys list/create/revoke (14 commands)
- **Project commands**: list, get, create, delete, restore, summary, trends, rename, bulk-update-issues, merge-issues (10 commands)
- **Run commands**: list, get, latest, details, save (from file or stdin), validate (dry run), diff, archive, update, delete (10 commands)
- **Issue commands**: list, get, search, create, update, close, edit, add-note, history, undo, restore, bulk-update, by-fingerprint, update-by-fingerprint (14 commands)
- **Analytics commands**: validators, reliability, hotspots, burndown, velocity, discovery, matrix, resolution, taxonomy, full-taxonomy, trends (11 commands)
- **Admin commands**: stats, users list/get/create/update/deactivate/reactivate/reset-password/bulk-deactivate, sessions list/terminate/terminate-user, keys list/revoke (15 commands)
- **Definition commands**: list, get, create, update, publish, deprecate, validate, delete (8 commands) with `def` alias
- **Version commands**: list, diff (2 commands)
- **Render commands**: get, preview (2 commands)
- **Dependency commands**: get, dependents (2 commands)
- **Fork commands**: list, create, check, lineage (4 commands)
- **Model commands**: list, get, providers, aliases, resolve, sync (6 commands)
- **Execution commands**: record, stats (2 commands)
- **Translation commands**: version, retranslate, upgrade (3 commands)
- **Config commands**: list, get, set, unset, profiles, use, path (7 commands)
- **Completion**: bash, zsh, fish shell completion via Commander tree introspection
- Contextual error handling with actionable hints for 401, 403, 404, 400, 429, and network errors
- `ora` spinner feedback for long-running operations (suppressed with `-q`)
- Output formatters: table, key-value, ops-specific (projects/runs/issues), registry-specific (definitions/models/versions)
- `--json` flag on every command for scripting and CI/CD piping
- Credential priority chain: CLI flag → env vars → session token → profile credentials → `.env` file
- Sensitive value redaction in debug output via `redact()` utility
- Comprehensive README with installation, auth, config, all command groups, examples, and troubleshooting

### Fixed
- Login flow no longer passes email/password to OpsClient constructor, preventing "Session expired" errors on unauthenticated login POST

### Testing
- 253 tests across command integration, context/error handling, formatters, and utilities
- Pure function coverage for utils (29 tests), table formatter (16), ops formatter (19), registry formatter (25)
- Context creation and error handler tests (21 tests)
- Command integration tests for all modules: projects, issues, runs, analytics, auth, admin, definitions, models (79 tests)
