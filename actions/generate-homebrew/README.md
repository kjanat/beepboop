# Generate a Homebrew cask

Generate a Ruby cask after building the release assets and recording their
SHA-256 checksums. The action writes one file on the runner. It does not update
a Homebrew tap.

## Usage

These steps use the [example configuration](https://github.com/kjanat/beepboop/blob/master/examples/homebrew/cask.json)
and a checksum file already in the workspace.
The second step saves the cask as a workflow artifact.

```yaml
- uses: kjanat/beepboop/actions/generate-homebrew@v1
  id: cask
  with:
    config: examples/homebrew/cask.json
    version: "1.2.3"
    checksums: dist/SHA256SUMS
    out: dist/homebrew
- uses: actions/upload-artifact@v7
  with:
    name: homebrew-cask
    path: ${{ steps.cask.outputs.file }}
    if-no-files-found: error
```

The generator requires no GitHub token permissions, OIDC or Beepboop
`service` input. Give the job `contents: read` if it uses `actions/checkout`
to fetch the configuration. The action runs in Bash and uses Bun from
`PATH`, installing the latest Bun when needed.

## Inputs

| Input       | Required | Default      | Description                                      |
| ----------- | -------- | ------------ | ------------------------------------------------ |
| `config`    | Yes      | —            | Cask metadata JSON file.                         |
| `version`   | Yes      | —            | Stable `MAJOR.MINOR.PATCH` without a `v` prefix. |
| `tag`       | No       | `v<version>` | Release tag used in the cask URL.                |
| `checksums` | Yes      | —            | SHA-256 checksums file for the release assets.   |
| `out`       | Yes      | —            | Output directory, created if missing.            |

## Outputs

| Output | Value                                |
| ------ | ------------------------------------ |
| `file` | Absolute path to `<out>/<token>.rb`. |

The configuration’s `token` field sets the filename. The action fails if
that file already exists.

## Preparing the release files

For each platform in `config` (`macos`, `linux` or both), provide `arm` and
`intel` asset names. Names can include `{version}`. The HTTPS download URL
template accepts `{tag}`, `{version}` and `{asset}`. A custom tag such as
`tool-v1.2.3` must contain the version so the cask can track future releases.

Each nonempty checksum line must contain a 64-digit hexadecimal SHA-256
digest, two spaces and the exact asset filename. A space followed by `*`
also works in place of the two spaces. Malformed lines, duplicate filenames
and missing digests fail generation. The action reads the supplied hashes
without downloading the assets.

See the [configuration guide](https://github.com/kjanat/beepboop/blob/master/docs/homebrew-scoop.md#homebrew-cask)
or generate a [Scoop manifest](../generate-scoop/README.md) from the same release.
