# Upload files to a GitHub draft release

Attach build outputs to the current execution's draft. Run this step after
[draft-release](../draft-release/README.md) and before
[publish-release](../publish-release/README.md). The action checks that
`release-id` matches the execution's draft and that the tag still matches.

## Usage

Build or download the files into the job's workspace first. Both steps call
[begin](../begin/README.md) through GitHub OIDC, so the job needs
`id-token: write` even if you supply a token for the upload.

```yaml
permissions:
  id-token: write
steps:
  - uses: kjanat/beepboop/actions/draft-release@v1
    id: draft
    with:
      execution-id: ${{ inputs.beepboop_execution_id }}
  - uses: kjanat/beepboop/actions/upload-release-assets@v1
    with:
      execution-id: ${{ steps.draft.outputs.execution-id }}
      release-id: ${{ steps.draft.outputs.release-id }}
      assets: |
        asset,label
        dist/tool-linux-amd64.tar.gz,Linux x86-64
        dist/tool-darwin-arm64.tar.gz,macOS Apple Silicon
```

## Inputs

| Input           | Required       | Default                       | Description                                                                                           |
| --------------- | -------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------- |
| `token`         | No             | Requested from Beepboop       | Repository token with `contents: write`.                                                              |
| `release-id`    | Yes            | None                          | Numeric GitHub draft release ID.                                                                      |
| `assets`        | One of the two | None                          | Inline manifest.                                                                                      |
| `manifest-file` | One of the two | None                          | Workspace-relative path to a manifest file.                                                           |
| `format`        | No             | `auto`                        | Detect the format or set `nl-sv`, `csv`, `tsv`, `json` or `ndjson`.                                   |
| `execution-id`  | No             | `BEEPBOOP_EXECUTION_ID`       | ID from dispatch or `begin`. With neither, `begin` matches the workflow and ref in the `main` stream. |
| `service`       | No             | `https://beepboop.kjanat.dev` | HTTPS origin of the Beepboop service.                                                                 |

## Manifest and retries

Set exactly one of `assets` and `manifest-file`. All paths must name regular
files inside the workspace, relative to its root. With `auto`, the action
checks the manifest extension first (`.jsonl` also means NDJSON), then the
content. Use `nl-sv` for one literal path per line, including paths with commas.

CSV and TSV accept a header or use the column order `asset,sha256,label,name`.
JSON takes an array of objects with the same keys. NDJSON takes one object per
line. Only `asset` is required. Set `label` for the display text and `name` for
the download filename, which defaults to the local basename. Names must be unique.

Supply `sha256` as 64 hexadecimal digits, optionally prefixed with `sha256:`.
The action checks these values before uploading and verifies GitHub's size and
digest for each file. A retry reuses matching files and can update their labels.
Different bytes under the same name fail the step. If an empty `starter` asset
persists, confirm the previous uploader has stopped before removing the asset
by the ID in the error and retrying.

The action leaves the release in draft and sets no outputs.
