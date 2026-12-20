# Register a workflow job with a Beepboop execution

Run `actions/begin` in each job that participates in a release operation.
It registers the GitHub Actions run and returns the planned source commit,
release metadata and publication links. To request a new release, use
[`actions/start`](../start/README.md).

## Usage

For a workflow dispatched by Beepboop, pass the supplied execution ID to
`begin`. Grant `id-token: write` for GitHub OIDC. This example also grants
`contents: read` for checkout and uses [`actions/publish`](../publish/action.yml)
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

For a workflow with its own trigger, such as a push to a version tag, omit
`execution-id`. Beepboop matches the workflow file and Git ref to an
observed operation in the selected stream. Set `operation` if several match.
Jobs in the same run that register the same stream and operation share the
execution.

An explicit `execution-id` takes precedence over `BEEPBOOP_EXECUTION_ID`.
With either ID, the action sends only that ID to Beepboop and ignores
`stream`, `operation` and `version`.

## Inputs

| Name           | Required                      | Default                                         | Description                                                                    |
| -------------- | ----------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------ |
| `execution-id` | For Beepboop dispatch         | `BEEPBOOP_EXECUTION_ID` if set, otherwise empty | Bind to an existing execution.                                                 |
| `stream`       | No                            | `main`                                          | Stream to search for an observed operation.                                    |
| `operation`    | When several operations match | Empty                                           | Name of the observed operation.                                                |
| `version`      | No                            | Empty                                           | Release version for an observed run. Beepboop can infer it from a version tag. |
| `service`      | No                            | Empty                                           | HTTPS service origin. Empty uses `https://beepboop.kjanat.dev`.                |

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
