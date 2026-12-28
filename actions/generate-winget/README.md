# Generate WinGet manifests

Generate the version, installer and default-locale YAML files for a Windows
release. Run this step after preparing the installer checksums, release notes
and UTC release date. The action writes files on the runner. It does not
submit a pull request to `winget-pkgs`.

## Usage

These steps use the [example configuration](https://github.com/kjanat/beepboop/blob/master/examples/winget/package.json)
and the checksums and release notes already in the workspace.
The second step saves the manifests as a workflow artifact.

```yaml
- uses: kjanat/beepboop/actions/generate-winget@v1
  id: winget
  with:
    config: examples/winget/package.json
    version: "1.2.3"
    checksums: dist/SHA256SUMS
    release-notes: dist/release-notes.md
    release-date: "2026-11-19"
    out: dist/winget
- uses: actions/upload-artifact@v7
  with:
    name: winget-manifests
    path: ${{ steps.winget.outputs.directory }}
    if-no-files-found: error
```

The generator requires no GitHub token permissions, OIDC or Beepboop
`service` input. Give the job `contents: read` if it uses `actions/checkout`
to fetch the configuration. The action runs in Bash and uses Bun from
`PATH`, installing the latest Bun when needed.

## Inputs

| Input           | Required | Default      | Description                                      |
| --------------- | -------- | ------------ | ------------------------------------------------ |
| `config`        | Yes      | —            | WinGet package metadata JSON file.               |
| `version`       | Yes      | —            | Stable `MAJOR.MINOR.PATCH` without a `v` prefix. |
| `tag`           | No       | `v<version>` | Release tag used in URL templates.               |
| `checksums`     | Yes      | —            | SHA-256 checksums file for the release assets.   |
| `release-notes` | Yes      | —            | Markdown file containing the release notes.      |
| `release-date`  | Yes      | —            | UTC release date in `YYYY-MM-DD` format.         |
| `out`           | Yes      | —            | Output directory, created if missing.            |

## Outputs

| Output      | Value                                                                     |
| ----------- | ------------------------------------------------------------------------- |
| `directory` | Absolute path to the output directory.                                    |
| `files`     | JSON array of absolute paths in version, installer, default-locale order. |

For a package identifier of `Example.Tool` and the default locale `en-US`, the
files are `Example.Tool.yaml`, `Example.Tool.installer.yaml` and
`Example.Tool.locale.en-US.yaml`. Use a fresh directory. An existing filename
stops the action, and files written earlier in the step remain on disk.

## Preparing the release files

List each installer’s architecture, asset filename and HTTPS URL in `config`.
Templates accept `{version}` and `{tag}`. Installer URLs also accept `{asset}`.
The generator converts Markdown notes to plain text and shortens notes over
10,000 characters with a link to the full release. It checks all three
manifests against its WinGet 1.12.0 field schemas before writing them.

Each nonempty checksum line must contain a 64-digit hexadecimal SHA-256
digest, two spaces and the exact asset filename. A space followed by `*`
also works in place of the two spaces. Malformed lines, duplicate filenames
and missing digests fail generation. The action reads the supplied hashes
without downloading the assets.

See the [configuration guide](https://github.com/kjanat/beepboop/blob/master/docs/winget.md)
or generate a [Scoop manifest](../generate-scoop/README.md) from the same release.
