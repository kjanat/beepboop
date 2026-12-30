# Publish Cargo, npm, PyPI and NuGet packages in dependency order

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
The action sets up Bun and uses Cargo, npm, `uv` or `dotnet` to publish. For generated
npm packages, build the `.tgz` files first and pass their directory as
`npm-tarballs`. The action matches each tarball by package name and version.

## Registry authentication

Store a registry token with its actual permissions and grant the repository
write access to the package. Beepboop selects an eligible, unexpired token
after each npm or Cargo claim. Only that package's publish command receives
the selected token. Two packages in one release can use different tokens
on the same registry.

An explicit `credential-env` mapping for a registry takes precedence.
With `registry-auth: job`, the remaining packages use the job's existing
authentication. In the default `auto` mode, the runner requests an eligible
write token, including for a first publication. If no write token matches,
a bootstrap grant can supply a token after Beepboop confirms the package
name is unpublished. With no token from Beepboop, the publish command
uses the job's existing authentication, such as trusted publishing.

If you use crates.io trusted publishing without a stored token, run
`rust-lang/crates-io-auth-action@v1` first and pass its output as
`CARGO_REGISTRY_TOKEN` to this step. With a matching Beepboop write grant
and token, `actions/publish` handles authentication itself.

For nuget.org trusted publishing, run `NuGet/login@v1` first and pass its output
as `NUGET_API_KEY` to this step.

To set an explicit mapping, map variable names to granted aliases, for
example `{"UV_PUBLISH_TOKEN":"pypi-token"}`.

## Inputs

| Name             | Required                   | Default                 | Description                                                                      |
| ---------------- | -------------------------- | ----------------------- | -------------------------------------------------------------------------------- |
| `service`        | No                         | Empty                   | HTTPS service origin. Empty uses `https://beepboop.kjanat.dev`.                  |
| `execution-id`   | If unset by `begin`        | `BEEPBOOP_EXECUTION_ID` | Execution bound to this run.                                                     |
| `registry-auth`  | No                         | `auto`                  | Choose `auto` for token selection or `job` for the job's own authentication.     |
| `credential-env` | No                         | `{}`                    | JSON object mapping environment variables to granted aliases.                    |
| `credentials`    | No                         | Empty                   | Deprecated alias for `credential-env`. A nonempty `credential-env` mapping wins. |
| `npm-tarballs`   | For generated npm packages | Empty                   | Directory of prebuilt npm tarballs.                                              |

## Results

The action checks the package contents and claims each version by digest.
It reuses a version with a matching registry digest and refuses to overwrite a
different one. nuget.org signs every package, so a NuGet version that is already
there is reused without comparing digests. The step fails if a required package remains unpublished.
It has no step outputs. Check the job log and the execution's publication
ledger for per-package results.
