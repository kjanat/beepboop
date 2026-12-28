# Apply and submit a release preparation plan

Use `actions/prepare` in a Beepboop-dispatched preparation job. The job needs
`contents: read` for checkout and `id-token: write` for `begin` and submission.
The action uses Git and Bun. It sets up Bun if necessary.

## Usage

Run [begin](../begin/README.md), then check out its `sourceSha` in the same
job. Use `apply` and `submit` around your project's lockfile updates and
checks. This example assumes an npm project with a tracked `package-lock.json`.

```yaml
name: Prepare release
run-name: ${{ inputs.beepboop_title || github.workflow }}
on:
  workflow_dispatch:
    inputs:
      beepboop_execution_id:
        description: Beepboop preparation execution ID
        required: true
        type: string
      beepboop_title:
        type: string
        required: false
permissions:
  contents: read
  id-token: write
jobs:
  prepare:
    runs-on: ubuntu-latest
    steps:
      - uses: kjanat/beepboop/actions/begin@v1
        id: begin
        with:
          execution-id: ${{ inputs.beepboop_execution_id }}
      - uses: actions/checkout@v7
        with:
          ref: ${{ fromJSON(steps.begin.outputs.context).sourceSha }}
          persist-credentials: false
      - uses: kjanat/beepboop/actions/prepare@v1
        with:
          context: ${{ steps.begin.outputs.context }}
          mode: apply
      - run: |
          npm install --package-lock-only
          npm ci
          npm test
      - uses: kjanat/beepboop/actions/prepare@v1
        id: prepare
        with:
          context: ${{ steps.begin.outputs.context }}
          mode: submit
```

Use `mode: combined` to apply and submit in one step when the plan needs no
intervening generators or checks. The action verifies the checked-out commit
and compares each planned file with its original contents before editing.
Submission includes the planned files, planned lockfiles, and other changed
tracked files. Beepboop validates the manifests and requires each planned lockfile.
It rejects changes to files outside the plan. Accepted changes land in a
version pull request or a direct commit according to the stream setting.

## Recover from a failed apply

If `apply` fails, including during `combined`, stop before running generators or
submitting files. The action verifies all edits first, then replaces files one
at a time. A failure can leave earlier files updated. Retry the job with a
fresh checkout of the same `sourceSha` so every file matches the reviewed input.

## Inputs

| Input     | Required | Default                       | Meaning                                                                    |
| --------- | -------- | ----------------------------- | -------------------------------------------------------------------------- |
| `context` | Yes      |                               | The `context` output of `begin`, including its runner-local `contextFile`. |
| `mode`    | Yes      |                               | `apply`, `submit`, or `combined`.                                          |
| `service` | No       | `https://beepboop.kjanat.dev` | Beepboop HTTPS origin. Use the same origin for `begin` and `prepare`.      |

## Output

| Output   | Meaning                                                                                                                 |
| -------- | ----------------------------------------------------------------------------------------------------------------------- |
| `result` | JSON from `submit` or `combined`, with `kind`, `url`, and `head` for a commit or pull request, or `{"unchanged":true}`. |

See [begin](../begin/README.md) for the execution context and
[release planning](https://github.com/kjanat/beepboop/blob/master/docs/release-planning.md)
for how Beepboop prepares a pull request or direct commit.
