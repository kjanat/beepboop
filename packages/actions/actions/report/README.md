# Report publication results and workflow artifacts

Use `actions/report` after your own publish command or artifact upload.
[`actions/publish`](../publish/action.yml) already reports the packages it handles.

## Usage

Give the job `id-token: write` for GitHub OIDC and run
[`actions/begin`](../begin/README.md) in the same job. This example assumes a
tag-triggered workflow configured in Beepboop, npm trusted publishing and a
package whose version matches the tag. Replace `example-package` in both the
publication ID and the name.

```yaml
name: Publish and report
on:
  push:
    tags: ["v*"]
jobs:
  publish:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: kjanat/beepboop/actions/begin@v1
        id: release
      - uses: actions/checkout@v7
        with:
          ref: ${{ fromJSON(steps.release.outputs.context).sourceSha }}
          persist-credentials: false
      - run: npm publish --access public
        id: upload
      - uses: kjanat/beepboop/actions/report@v1
        id: report
        if: ${{ !cancelled() && steps.upload.outcome != 'skipped' }}
        with:
          publications: >-
            [{"id":"pkg:npm/example-package","manager":"npm","name":"example-package",
            "version":"${{ fromJSON(steps.release.outputs.context).version }}",
            "outcome":"${{ steps.upload.outcome == 'success' && 'succeeded' || 'failed' }}"}]
```

The condition runs the report even if `npm publish` fails. A successful
report means Beepboop accepted the result. A failed publish still fails the job.

## Inputs

| Name           | Required            | Default                 | Description                                                     |
| -------------- | ------------------- | ----------------------- | --------------------------------------------------------------- |
| `service`      | No                  | Empty                   | HTTPS service origin. Empty uses `https://beepboop.kjanat.dev`. |
| `execution-id` | If unset by `begin` | `BEEPBOOP_EXECUTION_ID` | Execution bound to this run and attempt.                        |
| `publications` | No                  | `[]`                    | JSON array of publication results.                              |
| `artifacts`    | No                  | `[]`                    | JSON array describing artifacts already uploaded by this run.   |

Each publication needs `id`, `manager`, `name`, `version` and `outcome`.
The ID must match the manager and package name. Optional fields include
`required` (defaults to `true`), `digest`, `url` and `distTag`. The older
`channel` field is deprecated in favor of `distTag`.

Use `succeeded`, `failed`, `cancelled`, `skipped`, `pending` or `uncertain`
for the outcome. For `rate-limited`, include `retryAfter` as a string.
The action converts the registry's `Retry-After` value, such as `"120"` or
an HTTP date, to an ISO 8601 timestamp.

Each artifact needs its numeric `id`, the current numeric `runId`, a `name`,
a `digest` and a future `expiresAt` timestamp. Use `sha256:` followed by 64
lowercase hexadecimal digits for the digest. For a declared workflow output,
use its ID as the artifact name.

## Outputs

`result` contains the recorded execution as JSON. For example, read its state
with `${{ fromJSON(steps.report.outputs.result).state }}`. Invalid reports,
expired artifacts and mismatched run identities fail the step.
