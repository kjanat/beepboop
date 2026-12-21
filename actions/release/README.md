# Migrate from `actions/release` to `actions/start`

`actions/release` is deprecated. It emits a GitHub Actions warning, forwards
all three inputs to [`actions/start`](../start/README.md) and returns the
same `result` output. Each invocation requests a release and authorizes
publication of the prepared revision.

## Usage and migration

An existing `.github/workflows/start-release.yml` might contain this job.
It must run on the current default branch head via `workflow_dispatch`.
The selected stream's `startFrom` array must allow this workflow filename.
The job uses `id-token: write` for GitHub OIDC and needs no checkout.

```yaml
name: Start release
on: workflow_dispatch
jobs:
  start:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
    steps:
      - uses: kjanat/beepboop/actions/release@v1
        id: start
        with:
          version: patch
```

Replace the existing step in place. Keep your step ID, inputs and workflow
filename so output references and the stream's authorization still work.

```yaml
- uses: kjanat/beepboop/actions/start@v1
  id: start
  with:
    version: patch
```

## Inputs

| Name      | Required | Default | Description                                                     |
| --------- | -------- | ------- | --------------------------------------------------------------- |
| `version` | Yes      | None    | `patch`, `minor`, `major` or an exact semantic version.         |
| `stream`  | No       | `main`  | Release stream that permits this workflow to start releases.    |
| `service` | No       | Empty   | HTTPS service origin. Empty uses `https://beepboop.kjanat.dev`. |

## Outputs

| Name     | Description                                                                |
| -------- | -------------------------------------------------------------------------- |
| `result` | Started execution as JSON. The action returns before the release finishes. |

For a job that runs a release operation, use
[`actions/begin`](../begin/README.md) to register that job.
