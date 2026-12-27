# Publish Cargo, npm and PyPI packages in dependency order

`actions/publish` builds each selected package once its dependencies have
published. It records each result in Beepboop's publication ledger. Skip the
[`actions/credentials`](../credentials/README.md) and [`actions/report`](../report/README.md)
steps for these packages.

## Usage

This example uses a workflow configured for Beepboop dispatch. Give the job
`id-token: write` for GitHub OIDC. Run [`actions/begin`](../begin/README.md) first,
then check out the execution's source commit.

```yaml
name: Publish
run-name: ${{ inputs.beepboop_title || github.workflow }}
on:
  workflow_dispatch:
    inputs:
      beepboop_execution_id: { type: string, required: true }
      beepboop_title: { type: string, required: false }
jobs:
  publish:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: kjanat/beepboop/actions/begin@v1
        id: release
        with:
          execution-id: ${{ inputs.beepboop_execution_id }}
      - uses: actions/checkout@v7
        with:
          ref: ${{ fromJSON(steps.release.outputs.context).sourceSha }}
          persist-credentials: false
      - uses: kjanat/beepboop/actions/publish@v1
```

Before the publish step, install the tools and dependencies your build needs.
The action sets up Bun and uses Cargo, npm or `uv` to publish. For generated
npm packages, build the `.tgz` files first and pass their directory as
`npm-tarballs`. The action matches each tarball by package name and version.

## Registry authentication

Store a registry token with its actual permissions and grant the repository
write access to the package. Beepboop selects an eligible, unexpired token
after each npm or Cargo claim. Only that package's publish command receives
the selected token. Two packages in one release can use different tokens
on the same registry.

An explicit `credential-env` mapping for a registry takes precedence.
Otherwise, the runner requests an eligible write token, including for a
first publication. If no write token matches, a bootstrap grant can supply
a token after Beepboop confirms the package name is unpublished. With no
token from Beepboop, the publish command uses the job's existing
authentication, such as trusted publishing.

If you use crates.io trusted publishing without a stored token, run
`rust-lang/crates-io-auth-action@v1` first and pass its output as
`CARGO_REGISTRY_TOKEN` to this step. With a matching Beepboop write grant
and token, `actions/publish` handles authentication itself.

To set an explicit mapping, map variable names to granted aliases, for
example `{"UV_PUBLISH_TOKEN":"pypi-token"}`.

## Inputs

| Name             | Required                   | Default                 | Description                                                                      |
| ---------------- | -------------------------- | ----------------------- | -------------------------------------------------------------------------------- |
| `service`        | No                         | Empty                   | HTTPS service origin. Empty uses `https://beepboop.kjanat.dev`.                  |
| `execution-id`   | If unset by `begin`        | `BEEPBOOP_EXECUTION_ID` | Execution bound to this run.                                                     |
| `credential-env` | No                         | `{}`                    | JSON object mapping environment variables to granted aliases.                    |
| `credentials`    | No                         | Empty                   | Deprecated alias for `credential-env`. A nonempty `credential-env` mapping wins. |
| `npm-tarballs`   | For generated npm packages | Empty                   | Directory of prebuilt npm tarballs.                                              |

## Results

The action checks the package contents and claims each version by digest.
It reuses a version with a matching registry digest and refuses to overwrite a
different one. The step fails if a required package remains unpublished.
It has no step outputs. Check the job log and the execution's publication
ledger for per-package results.

## Standalone npm tarballs

Give the job `id-token: write` and install a recent npm CLI with trusted
publishing support. For example, after downloading the tarball tested by
earlier jobs:

```yaml
- uses: actions/setup-node@v7
  with:
    node-version: "26"
- uses: kjanat/beepboop/actions/publish@v1
  with:
    tarball: dist/widget-1.2.3.tgz
    integrity: ${{ needs.pack.outputs.integrity }}
    dist-tag: latest
```

For an existing public package, register the calling GitHub repository and
workflow as the package's trusted publisher in npm. The job's `id-token: write`
permission only lets it request the OIDC token; it does not configure npm trust.

For a first public publication, set `bootstrap: 'true'`, store an eligible npm
write token in Beepboop, and grant the workflow access to that package. See
[credential setup](../credentials/README.md#authenticate-a-registry-step).
An anonymous 404 can also mean the package is private; this action is for
public packages. Once the first publication succeeds, configure trusted
publishing and remove the bootstrap input and the Beepboop grant. Revoke the
npm token if previously issued access must end immediately.

The action verifies the tarball against the build's integrity output and
publishes with provenance and lifecycle scripts disabled.

An existing version is never republished. Its registry digest and distribution
tag must match. A conflicting immutable version requires a new release version.
With `allow-newer: 'true'`, the requested tag may already point to a newer
version. To publish an older, not-yet-published version without moving that tag
backward, set `backfill-tag` to an explicit alternative. Without it, the action
fails instead of overwriting a newer tag. A missing or older tag on an existing
version fails; it is not moved automatically.

Serialize publication jobs for the same package: npm does not support
conditional dist-tag updates. If npm publish fails, the action fails. A rerun
verifies any version that was published in the meantime.

### Standalone inputs

| Input          | Required | Default  | Description                                         |
| -------------- | -------- | -------- | --------------------------------------------------- |
| `tarball`      | Yes      |          | Path to the tested local tarball.                   |
| `integrity`    | Yes      |          | SHA-512 SRI from the build.                         |
| `dist-tag`     | No       | `latest` | Intended npm dist-tag.                              |
| `backfill-tag` | No       |          | Alternative tag for an older unpublished version.   |
| `allow-newer`  | No       | `false`  | Accept a tag that has advanced.                     |
| `bootstrap`    | No       | `false`  | Allow bootstrap on a registry 404.                  |
| `service`      | No       |          | Override the Beepboop service origin for bootstrap. |

Do not combine `tarball` with an execution ID or `npm-tarballs`.

Outputs: `name`, `version` and `dist-tag`.
