# Generate a Scoop manifest

Generate a Scoop JSON manifest after building the Windows archives and
recording their SHA-256 checksums. The action writes one file on the runner.
It does not update a Scoop bucket.

## Usage

These steps use the [example configuration](https://github.com/kjanat/beepboop/blob/master/examples/scoop/manifest.json)
and a checksum file already in the workspace.
The second step saves the manifest as a workflow artifact.

```yaml
- uses: kjanat/beepboop/actions/generate-scoop@v1
  id: scoop
  with:
    config: examples/scoop/manifest.json
    version: "1.2.3"
    checksums: dist/SHA256SUMS
    out: dist/scoop
- uses: actions/upload-artifact@v7
  with:
    name: scoop-manifest
    path: ${{ steps.scoop.outputs.file }}
    if-no-files-found: error
```

The generator requires no GitHub token permissions, OIDC or Beepboop
`service` input. Give the job `contents: read` if it uses `actions/checkout`
to fetch the configuration. The action runs in Bash and uses Bun from
`PATH`, installing the latest Bun when needed.

## Inputs

| Input       | Required | Default      | Description                                      |
| ----------- | -------- | ------------ | ------------------------------------------------ |
| `config`    | Yes      | —            | Scoop manifest metadata JSON file.               |
| `version`   | Yes      | —            | Stable `MAJOR.MINOR.PATCH` without a `v` prefix. |
| `tag`       | No       | `v<version>` | Release tag used in URL templates.               |
| `checksums` | Yes      | —            | SHA-256 checksums file for the release assets.   |
| `out`       | Yes      | —            | Output directory, created if missing.            |

## Outputs

| Output | Value                                 |
| ------ | ------------------------------------- |
| `file` | Absolute path to `<out>/<name>.json`. |

The configuration’s `name` field sets the filename. The action fails if
that file already exists.

## Preparing the release files

Map at least one of `64bit`, `32bit` and `arm64` to an asset filename in
`architecture`. Names can include `{version}`. The HTTPS download URL template
accepts `{tag}`, `{version}` and `{asset}`. In `bin`, use executable paths
relative to the archive root, optionally paired with shim names.

Each nonempty checksum line must contain a 64-digit hexadecimal SHA-256
digest, two spaces and the exact asset filename. A space followed by `*`
also works in place of the two spaces. Malformed lines, duplicate filenames
and missing digests fail generation. The action reads the supplied hashes
without downloading the assets.

See the [configuration guide](https://github.com/kjanat/beepboop/blob/master/docs/homebrew-scoop.md#scoop-manifest)
or generate [WinGet manifests](../generate-winget/README.md) from the same release.
