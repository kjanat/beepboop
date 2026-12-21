# Start a release from GitHub Actions

Use `actions/start` to request a version bump or an exact release version.
Starting a release also authorizes publication of the prepared revision.
Beepboop runs the configured preparation, checks, publication, binary builds,
tags and GitHub release. A version PR may still need a merge, and failed
checks can stop the release.

## Usage

Save this workflow as `.github/workflows/start-release.yml`. In
`.github/beepboop.json`, include
`{ "via": "action", "workflow": "start-release.yml" }` in the selected
stream's `startFrom` array. The filename must match.

```yaml
name: Start release
on:
  workflow_dispatch:
    inputs:
      version:
        description: "patch, minor, major or an exact version such as 1.2.3"
        type: string
        required: true
jobs:
  start:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
    steps:
      - uses: kjanat/beepboop/actions/start@v1
        id: start
        with:
          version: ${{ inputs.version }}
```

Run the workflow manually on the default branch. The action uses GitHub
OIDC, so the job needs `id-token: write`. It needs no checkout. If the branch
moves after dispatch, start a new run at the current head.

## Inputs

| Name      | Required | Default | Description                                                     |
| --------- | -------- | ------- | --------------------------------------------------------------- |
| `version` | Yes      | None    | `patch`, `minor`, `major` or an exact semantic version.         |
| `stream`  | No       | `main`  | Release stream that permits this workflow to start releases.    |
| `service` | No       | Empty   | HTTPS service origin. Empty uses `https://beepboop.kjanat.dev`. |

## Outputs

| Name     | Description                                                                                                |
| -------- | ---------------------------------------------------------------------------------------------------------- |
| `result` | JSON snapshot of the started execution. Read its ID with `${{ fromJSON(steps.start.outputs.result).id }}`. |

The action returns when Beepboop accepts the start. Follow progress in the
Beepboop dashboard. In the workflow that builds or publishes the release, use
[`actions/begin`](../begin/README.md) to register the run and get its source commit.
