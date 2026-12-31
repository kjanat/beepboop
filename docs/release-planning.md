# Independent releases and platform planning

In **Prepare a release**, select the packages, versions and workflows. After
preparation, open **Choose release commit** on the version PR. You can release
the prepared commit without merging. After a merge you can also select the
merge commit. Starting a release does not merge the PR.

`POST /api/releases/plan-set` previews multiple version groups against one repository
revision. It uses the administrator authentication required by the release API.
Select a stream configured with `versionScope: "per-package"`.

```json
{
  "repositoryId": 123,
  "stream": "tools",
  "plan": {
    "groups": [
      { "id": "cli", "packages": ["npm:cli"], "version": { "bump": "patch" } },
      { "id": "core", "packages": ["npm:core"], "version": { "bump": "minor" } }
    ],
    "operations": [
      {
        "id": "windows-x64",
        "group": "cli",
        "platform": { "os": "windows", "arch": "x64" },
        "outputs": [{ "id": "archive", "kind": "archive" }]
      },
      {
        "id": "winget",
        "group": "cli",
        "inputs": [{ "operation": "windows-x64", "output": "archive" }],
        "outputs": [{ "id": "manifests", "kind": "manifest" }]
      }
    ]
  }
}
```

The response includes the source SHA, resolved group versions, combined manifest
edits, publication order, and operations in dependency order. Inputs identify a
producer and one of its declared outputs; these automatically become dependencies.
Explicit `needs` adds ordering without an artifact input. Platform descriptors
accept `os`, `arch`, and optional `abi`; they do not select or provision runners.

All versions resolve from the same input revision. Changes to shared files are
combined, including internal dependency updates. Shared workspace version sources
must stay in the same group. Duplicate selections, unknown packages or outputs,
cycles, and packages outside the configured stream are rejected.

To prepare the combined changes, send the same request to
`POST /api/releases/prepare-set`, adding `sourceSha` and `planId` from the preview
response alongside `repositoryId`, `stream`, and `plan`. A revision or plan
mismatch is rejected. The fingerprint covers the resolved versions, edits,
operation graph, configuration, and preset revisions. Single-release preparation
also requires its preview's `sourceSha` and `planId`; the dashboard supplies them.
`POST /api/releases/prepare` takes `"start"`. With `"start": false` it
prepares the release, and `release.publishWhen` decides when it publishes.
`"force": true` overrides `"start": false`.
`"start": true` or `"force": true` starts the release, and is refused when the
preview answered `"starts": false`. Without `start` or `force` the release
starts when the preview answered `"starts": true`. A start for a version
that was prepared without one starts that preparation, and a start for a
version whose preparation failed or was cancelled restarts it.
The response is a preparation execution. Its immutable plan includes all groups
and the operation graph. With `prepare.workflow`, the repository workflow applies
the plan. Otherwise, Beepboop creates the version PR or commit through the GitHub API.
Beepboop updates local versions in `Cargo.lock`, `package-lock.json`, `bun.lock`
and `uv.lock` without running package managers. It updates workspace specifiers
in `pnpm-lock.yaml` and `yarn.lock` when their local targets stay the same.
A lockfile that records no changed version stays untouched. Registry versions
and integrity hashes stay tied to their original artifacts.
`preparationResult` carries the `url` of the PR or commit, its `head` commit,
and a `kind` of `via-version-pr` or `via-direct-commit`.

Managed preparation journals the proposed commit before publishing its branch.
After interruption it resumes that exact commit. A changed branch or closed PR
requires review. It never replaces a changed branch or opens another PR after
the original was closed. Changes that need dependency resolution still require a preparation workflow.

For workflow preparation, check out `context.sourceSha`. Use `actions/prepare`
with `mode: combined` to apply and submit the plan in one step. If the repository
needs lockfile generation or checks, run them between `mode: apply` and
`mode: submit`. Both forms support single-version and release-set plans.
The submission includes every lockfile, even when regeneration leaves its
contents unchanged. Only planned edits and existing lockfiles are accepted.

Workflow submissions use the same commit checkpoint and interruption recovery as
direct preparation. A changed submission is rejected after it has been journaled.
Preparation is successful only after the PR result is recorded and the workflow
completes successfully. Starting a release set verifies all submitted generated
files against the selected commit as well as the planned version edits.

Send the preparation ID to `POST /api/releases/set-targets` to get the prepared
commit (`head`) and, when available, the merge commit (`merged`). Pass your choice
to `POST /api/releases/start-set`.

```json
{
  "preparationId": "<execution ID returned by prepare-set>",
  "sourceSha": "<prepared or merged commit SHA>"
}
```

Each planned operation ID must match a configured operation in the stream.
Operations receive their group's version and the selected SHA. Configured
workflow dependencies are combined with the plan's dependencies; the plan cannot
remove a release gate. Include every configured dependency in the plan, including
`release` where required. Release stays blocked until `publishWhen` publishes it.

For a merge commit, Beepboop verifies the PR head, base branch and merge result. The target must contain every planned file edit and package version.
It then journals the complete operation graph atomically before dispatch. Repeating
`start-set` returns the same execution IDs; a different target is rejected.

Required publication IDs must belong to exactly one group, either through that
group's packages or its operations' `publications` declarations. Release events
are emitted per group after those publications succeed. Report IDs use
`<manager>:<name>`, and npm/Cargo publication versions must match their execution's
version.

Consumers can filter subscriptions by `sourceStream`, `sourceGroup`, and
`publication`. These refer to the upstream release; `stream` still selects the
destination stream. For example, `sourceGroup: "cli"` and `publication: "npm:cli"`
prevent a CLI wrapper from reacting to a different package group's release.
The publication filter requires a successful result in the release event.

## Workflow output contracts

Configured workflow operations can already exchange verified artifacts. For
example, this stream builds a Windows archive before generating WinGet manifests:

```json
{
  "streams": {
    "main": {
      "workflows": {
        "windows-arm64": {
          "file": "build.yml",
          "platform": { "os": "windows", "arch": "arm64" },
          "outputs": [{ "id": "windows-arm64-zip", "kind": "archive" }]
        },
        "winget": {
          "file": "winget.yml",
          "artifactInputs": [
            { "operation": "windows-arm64", "output": "windows-arm64-zip" }
          ],
          "outputs": [{ "id": "winget-manifests", "kind": "manifest" }]
        }
      }
    }
  }
}
```

Upload each output as a GitHub Actions artifact whose name equals its declared
output ID. Report its `id`, `runId`, `name`, `digest` (the `sha256:` digest), and
`expiresAt` through the report action. Beepboop binds the report to the authenticated producer run and validates its
identity, digest format, expiry, and output declarations. The successful upload
receipt supplies the artifact identity. A successful workflow with a missing output
stays blocked. Reporting a changed identity or two artifacts for one output fails.

`artifactInputs` adds producer operations to `needs` automatically. Before dispatch
and registration, Beepboop requires the producer to have succeeded against the same
repository, stream, event, configuration revision, and source revision. The begin
action returns a compact `context` with release metadata and a `contextFile`
path. Read that runner-local JSON file for `resolvedInputs`, which contains the
exact producer execution, version, platform, and reported artifact identity. Download that artifact by its ID and run;
do not search for the newest artifact with a matching name. Expired artifacts block
consumption.

The `platform` field describes an output's target. The repository workflow still
selects its runner and build commands. Output `kind` declares the expected format;
The producer reports the artifact container identity and digest returned by its
upload. Beepboop records that receipt without another GitHub request.

## Go major versions

A Go module path names its major version from `/v2` on. When a release takes a
module to a later major, the version PR also moves the module: the `module` line,
imports, package identities in `.github/beepboop.json` and workflows, and other
files that name the module, such as a README. `@v2.4.0` behind the path becomes
the new version. The module drops its `retract` lines, because Go refuses them on
another major path. Companion modules that the release tags move too.

The old path stays at its last release. Changelogs, `go.sum`, `vendor` and
`node_modules` stay as they are, and so do files over 1 MiB. A module in the
repository that requires a published version of the moved module stays on that
version. The preview names it. A module that takes the code from the repository
with `replace` moves along.

For a module without a major in its path, `github.com/owner/repository` is also the
address of the repository. Beepboop changes only imports, `go.mod`, `go` commands,
versions behind `@`, linker flags, package identities, documentation links and quoted
module names in `.github`. Beepboop refuses the release when the module has its own
directory per major, such as `v2/go.mod`, or when `prepare.strategy: "workflow"`
delegates the preparation. Move the module yourself in those cases.

Beepboop needs the `workflows` permission to change a workflow file.

## Additional version files

Declare additional version carriers under a stream's `versionFiles`:

```json
{
  "streams": {
    "main": {
      "versionFiles": [
        { "path": "extension.json", "format": "json", "key": ["version"] },
        { "path": "extension.yaml", "format": "yaml", "key": ["release", "version"] },
        { "path": "extension.toml", "format": "toml", "key": ["extension", "version"] },
        { "path": "version.txt", "format": "text", "prefix": "VERSION=\"", "suffix": "\"" }
      ]
    }
  }
}
```

For release sets with multiple groups, add `group` to each rule. For text and
structured version edits, `template` defaults to `{version}`. For example,
`v{version}` adds a tag prefix. Use `{major}`, `{minor}`, or `{patch}` to write
individual numeric SemVer components without prerelease or build metadata.
For example, `v{major}.{minor}` formats `2.10.3-rc.1` as `v2.10`. Single-version
plans use the implicit group `release`. Streams that take their version from tags
can use these files without a Cargo or npm package.

JSON, YAML and TOML rules select existing string values. Use strings for property
names and numbers for array indexes in `key`. For example, `["build", 1, "tool.version"]`
selects the quoted key `"tool.version"` in the second TOML `[[build]]` table.
TOML edits preserve comments but can change the edited value's quote style.
YAML anchors, explicit tags, and block scalars are rejected to avoid changing
other fields indirectly.
Text rules replace every occurrence between the literal `prefix` and its
following `suffix`. At least one occurrence must exist, and each prefix must
have a following suffix.

Add `{ "path": "CHANGELOG.md", "format": "keep-a-changelog" }` to rotate a
Keep a Changelog file. The file needs a top-level `## [Unreleased]` section,
a previous dated release heading, and an `[Unreleased]` reference linking
from the previous version tag to `HEAD` on GitHub. The rule moves any notes into
a new release section dated on the UTC planning day, leaves an empty Unreleased
section, and adds a comparison for the new version. It derives the repository
URL and tag prefix from the existing comparison. If a release uses a newer
source commit, its publishing job moves new Unreleased notes into the existing
version section and continues from the corrected commit.

For formatting-tolerant matches or versions mentioned throughout a text file,
use `pattern` instead of `prefix` and `suffix`. The regular expression must
capture the text to replace in a named `version` group. Every match is updated;
the rest of each match stays unchanged. For example:

```json
{ "path": "README.md", "format": "text", "pattern": "\\bfujo\\s*=\\s*\"(?<version>[^\"\\r\\n]+)\"" }
```

This selects `fujo = "0.2.0"` with any amount of whitespace around `=`. A plain
text file can select version mentions with
`"pattern": "\\bversion\\s+(?<version>[0-9]+\\.[0-9]+\\.[0-9]+)"`.
Patterns use [RE2 syntax](https://github.com/google/re2/wiki/Syntax) with multiline
and Unicode matching, and scan every occurrence. Matching uses RE2 compiled to WebAssembly to avoid
backtracking CPU exhaustion. Patterns are limited to 4096 characters; backreferences
and lookaround are rejected. Named captures use `(?<version>...)`. Captures must be nonempty and must not overlap;
patterns that find no matches fail preparation. Choose enough context to select
only the versions belonging to this release.

Edits preserve surrounding content and comments. Paths must identify existing
regular files inside the repository; symbolic links are rejected during snapshot
loading. Duplicate rules and conflicts with ecosystem version edits fail instead
of silently overwriting a different version. For text rules, conflict checks
cover every selected occurrence, including changes to the number of matches.
Rules become part of the immutable preparation plan. Version-only edits use the same lockfile planning as package releases.
A change that needs new dependency resolutions requires a preparation workflow.

### Large version files

Use the same rules for large UTF-8 files. For example, a parser can store
its minor version as an integer.

```json
{
  "path": "src/parser.c",
  "format": "text",
  "pattern": "^ +\\.minor_version = (?<version>[0-9]+),$",
  "template": "{minor}"
}
```

Beepboop reads large files by immutable Git blob ID and checks their size,
UTF-8 encoding and Git identity. Each source and result can be up to 4 MiB.
A snapshot can read up to 8 MiB of files larger than 1 MiB in total.

For large text files used only by anchored, line-local rules like the one above,
the Worker scans blocks and retains a window around the changes. If the result
changes length, Git needs that length before hashing, so the Worker streams the
pinned blob a second time. The scanner counts UTF-16 code
units, as JavaScript strings do. It falls back to the bounded whole-document
editor for other patterns, lines that do not fit a 16,384-unit block, or
changes spanning more than the 65,536-unit window.

For files of at least 32 KiB, the plan records a UTF-8 byte offset, removal
length, original size and both Git blob IDs. Small replacements stay inline.
Replacements of at least 32 KiB, or smaller ones that would overflow the
512 KiB edit list, go into [private R2 storage](deployment.md#retain-preparation-artifacts)
when preparation starts. The journal records the size and SHA-256 digest.
The source commit pins the original blobs and file modes. Preview shows an
excerpt without creating R2 or Git objects.

With `prepare.strategy` set to `managed`, an optional workflow can use
`actions/prepare` in `apply` mode, refresh lockfiles, then run `submit`. The
action stages the changes on disk and verifies the source and result before
replacing checkout files. Submit reports Git IDs for planned splices. Only
lockfiles selected for regeneration may supply their own changes. The action
compares them on disk and streams large replacements to R2 through the Worker
using the workflow identity and execution ID. The Worker verifies uploaded
bytes before accepting the submission. Before any upload, the coordinator reserves
the path, digest and size against the preparation's 8 MiB artifact budget,
including planned replacements. Within a workflow attempt, retries must upload the
same bytes for that path. Before submission, a newly bound attempt may
regenerate different bytes within the remaining budget. Earlier reservations
still count because an interrupted upload may finish later. The JSON request limit remains 1 MiB.

Version PRs with compact edits use [Ply](https://github.com/ivarvong/ply/tree/19912563f540228593df0c489082e5e2508e21e4)
to send a thin pack with blob and tree deltas. Bun pins the MIT-licensed source
archive by commit and integrity hash. `patches/ply.patch` selects its TypeScript
entry point and reconciles stream types with the Worker declarations. No dependency
build script is required. GitHub API calls still handle rules and pull requests.

The push uses the expected ref and a checkpointed commit ID. A retry checks the
remote ref first, rebuilds an absent commit deterministically and refuses a
different branch head. Smart HTTP commits are unsigned. Direct version commits
and PR branches requiring signatures use GitHub's commit API instead, which
requires materializing one result at a time. The Worker verifies each uploaded
blob ID and sends the tree endpoint only the IDs for these large files.

## Durable release coordination

Starting a new release set creates one Cloudflare Workflow instance, identified
by `release-<preparation ID>`. Its named operation steps follow the reviewed
release graph. GitHub Actions continues to own builds, matrices, packaging, and
publishing; Cloudflare Workflows waits for operation progress and publishing.
Independent operations in the same release set may run together. Dependencies
still require successful producer operations, and another release cannot take
over a stream with an active run.
The Executions page groups all operations, versions, and results under the
monorepo release, with links to individual operations and GitHub runs.

The existing Durable Object journal owns dispatch intent, repository concurrency,
publish checks, and publication verification. The Cloudflare Workflow calls it
through RPC. An interrupted or retried step reconciles the stored intent before
contacting GitHub again. An ambiguous dispatch is never automatically dispatched
a second time. Operations managed by this Workflow are excluded from the legacy
alarm dispatcher; existing releases continue on their original path.

Signed GitHub webhooks, publish actions, and reports persist wake-up notifications in
the journal before delivery to the Workflow. Event payloads cannot publish or
complete an operation: each resumed step reads authoritative execution state.
An hourly reconciliation handles missed notifications and delayed publications.
Failed GitHub runs wait for the existing **Retry failed jobs** action. **Check
coordination** wakes a waiting release or restarts an interrupted Cloudflare
instance; completed operations remain in the journal and are not dispatched again.

D1 keeps the dashboard records after Cloudflare's completed-instance retention
expires. This is not an unlimited Workflow history: Cloudflare's plan-specific
step and retention limits still apply. Coordination failures are exposed in the
release overview. The `RELEASE_WORKFLOW` binding and `ReleaseWorkflow` entrypoint
are deployed with the Astro Worker through the existing Cloudflare Builds path.
No separate dashboard setup or manual production migration is required.

This integrates the existing workflow-dispatch contract. Repository workflows
currently still declare `beepboop_execution_id` and use the begin/report Actions
when their outputs require Beepboop verification; adopting Workflows does not by
itself translate arbitrary existing workflow inputs or preparation outputs.

## Version tags and moving aliases

Set `refs.phase` to `version` on the release workflow:

```json
{ "phase": "version", "prefix": "rshellcheck-v", "signed": true }
```

`kind` picks the Git tag. `signed` only exists for annotated tags:

| Setting               | Tag                                                   |
| --------------------- | ----------------------------------------------------- |
| `kind: "annotated"`   | a tag object with a message, the default for versions |
| `kind: "lightweight"` | only a name for a commit, the default for aliases     |
| `signed` left out     | signed whenever the signing service is available      |
| `signed: true`        | the release stops when the tag cannot be signed       |
| `signed: false`       | never signed                                          |

The service publishes the version and companion module tags together.
Distribution releases require signing and immutable Releases. The
distribution commit becomes the target for both phases.

For a separate aliases workflow, include the release and any required registry
operations in its dependencies. Use the same version prefix in both phases.
For example, the following `refs` policy looks up `rshellcheck-v3.0.0` for
a release of 3.0.0. If the approved commit has `"version": "0.12.0"` in
`tools/oracle.json`, the service points `upstream-0.12.0` at that commit.

```json
{
  "phase": "aliases",
  "prefix": "rshellcheck-v",
  "promotionJob": "Promote all stable registry aliases",
  "aliases": [
    {
      "prefix": "upstream-",
      "metadata": { "path": "tools/oracle.json", "format": "json", "key": ["version"] },
      "kind": "lightweight"
    }
  ]
}
```

For an observed workflow, set `mode` to `observe` and `needs` to `["release"]`
on the workflow binding. The `promotionJob` field names the GitHub job that must
succeed before the alias request. Use the job's display name. Run that job
only for a full registry promotion. In a subsequent job with
`contents: read` and `id-token: write`, register a tag push with
`actions/begin` for the observed operation. An owner can also resume
the full promotion by dispatching the approved workflow on the release
tag. In both cases, send `{"kind":"aliases"}` to
`POST /api/workflow/promote-refs` with a GitHub OIDC bearer token whose
audience is the service origin. Fail the job on a non-success response.
The service reads the immutable release and the job results for that run
attempt before it moves any alias.

`metadata` uses the same selectors as `versionFiles`. Supply a repository-relative
`path` and a `format`. For JSON, YAML and TOML, use a `key` array of property names
and numeric array indexes. For example, `{"path":"tools.toml","format":"toml","key":["tools",0,"version"]}`
reads the first tool's version. The compact form
`{"file":"tools/oracle.json","key":"version"}` still selects a top-level JSON field.

For text, use a literal `prefix` and `suffix` or an RE2 `pattern` with a named
`version` capture. Exactly one match must supply a stable semantic version.
Selectors only read files, so they omit `group` and `template`. A changelog
rotation cannot select a version.

Beepboop reads the file at the approved release commit and checks the same
selector at the current alias target and any newer stable releases. It refuses
to move an alias outside its series or roll a series back. Prereleases leave
aliases untouched.

With these aliases, releasing 3.0.0 moves the lightweight tags `v3` and `v3.0`:

```json
{ "phase": "aliases", "aliases": ["major", "minor"] }
```

To sign only `cli/v3`, write that alias out:

```json
{
  "phase": "aliases",
  "aliases": [{ "series": "major", "prefix": "cli/v", "kind": "annotated" }, "minor"]
}
```
