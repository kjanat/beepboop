# Register a workflow job with a Beepboop execution

Run `actions/begin` in each job that participates in a release operation.
It registers the GitHub Actions run and returns the planned source commit,
release metadata and publication links. To request a new release, use
[`actions/start`](../start/README.md).

## Usage

For a workflow dispatched by Beepboop, pass the supplied execution ID to
`begin`. Grant `id-token: write` for GitHub OIDC. This example also grants
`contents: read` for checkout and uses [`actions/publish`](../publish/README.md)
to publish the planned packages.

```yaml
name: Publish packages
run-name: ${{ inputs.beepboop_title || github.workflow }}
on:
  workflow_dispatch:
    inputs:
      beepboop_execution_id:
        type: string
        required: true
      beepboop_title:
        type: string
        required: false
jobs:
  publish:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
      contents: read
    steps:
      - uses: kjanat/beepboop/actions/begin@v1
        id: begin
        with:
          execution-id: ${{ inputs.beepboop_execution_id }}
      - uses: actions/checkout@v7
        with:
          ref: ${{ fromJSON(steps.begin.outputs.context).sourceSha }}
          persist-credentials: false
      - uses: kjanat/beepboop/actions/publish@v1
```

Run `begin` before checkout and build from `context.sourceSha`. The branch
may have moved since Beepboop planned the execution. If your own tooling
publishes the packages, send its results with
[`actions/report`](../report/README.md) after publication.

A workflow that builds from the version tag is started on that tag. Set the
`ref` of its operation to a tag pattern such as `refs/tags/v*` and `needs` to
`["release"]`, and remove the workflow's own `push` trigger for tags.

An explicit `execution-id` takes precedence over `BEEPBOOP_EXECUTION_ID`.

## Inputs

| Name           | Required | Default                                         | Description                                                      |
| -------------- | -------- | ----------------------------------------------- | ---------------------------------------------------------------- |
| `execution-id` | Yes      | `BEEPBOOP_EXECUTION_ID` if set, otherwise empty | Execution that this run belongs to.                              |
| `stream`       | No       | `main`                                          | Stream that this job belongs to. Setup reads it to find the job. |
| `operation`    | No       | Empty                                           | Operation that this job runs. Setup reads it to find the job.    |
| `service`      | No       | Empty                                           | HTTPS service origin. Empty uses `https://beepboop.kjanat.dev`.  |

## Outputs

| Name               | Description                                                                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `execution-id`     | Execution ID. The action also sets `BEEPBOOP_EXECUTION_ID` for later steps in this job.                                                                |
| `context`          | JSON metadata including `sourceSha`, `stream`, `operation` and `contextFile`. The file contains the full response in the runner's temporary directory. |
| `publication-url`  | Planned destination URL for a single publication, otherwise empty.                                                                                     |
| `publication-urls` | JSON object mapping publication IDs to destination URLs. Empty (`{}`) when no public pages are known.                                                  |

The URLs are available before publication finishes. Use
`${{ steps.begin.outputs.publication-url }}` as a GitHub environment URL
for a single destination. For multiple destinations, select the publication
by ID from `fromJSON(steps.begin.outputs.publication-urls)`.
