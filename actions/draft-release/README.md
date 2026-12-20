# Find the GitHub draft release for an execution

Use this action to get the release ID for
[upload-release-assets](../upload-release-assets/README.md). Beepboop must
already have a draft for the execution. A dispatched operation normally gets
one when its `publications` include `github-release:OWNER/REPO`.

## Usage

In a dispatched job, pass the workflow's `beepboop_execution_id` input.
The action calls [begin](../begin/README.md) using GitHub OIDC, so the job
needs `id-token: write` even when you supply a repository token.

```yaml
permissions:
  id-token: write
steps:
  - uses: kjanat/beepboop/actions/draft-release@v1
    id: draft
    with:
      execution-id: ${{ inputs.beepboop_execution_id }}
```

The action reads the release by its recorded ID and checks the draft status,
tag and upload URL. It leaves the release unchanged. Run this step before
[publish-release](../publish-release/README.md). A missing or already published
draft fails the lookup.

## Inputs

For a Beepboop dispatch, supply the execution ID unless an earlier `begin`
step already set it in this job. You can reuse a repository token from
[token](../token/README.md).

| Input          | Required | Default                       | Description                                                                                                           |
| -------------- | -------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `token`        | No       | Requested from Beepboop       | Repository token with `contents: read`.                                                                               |
| `execution-id` | No       | `BEEPBOOP_EXECUTION_ID`       | ID from dispatch or an earlier `begin` step. With neither, `begin` matches the workflow and ref in the `main` stream. |
| `service`      | No       | `https://beepboop.kjanat.dev` | HTTPS origin of the Beepboop service.                                                                                 |

## Outputs

| Output         | Description                                                                                   |
| -------------- | --------------------------------------------------------------------------------------------- |
| `execution-id` | Beepboop execution that owns the draft.                                                       |
| `release-id`   | Numeric GitHub release ID. Pass `${{ steps.draft.outputs.release-id }}` to the upload action. |
| `upload-url`   | GitHub's upload URL template for this release.                                                |
