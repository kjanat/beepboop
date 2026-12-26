# Publish a tested npm tarball

Use `actions/publish-npm` with a prebuilt tarball in a standalone release
workflow. It needs no Beepboop execution. For a tracked release, use
[`actions/publish`](../publish/README.md) instead.

Give the job `id-token: write` and install a recent npm CLI with trusted
publishing support. For example, after downloading the tarball tested by
earlier jobs:

```yaml
- uses: actions/setup-node@v7
  with:
    node-version: "26"
    registry-url: https://registry.npmjs.org
- uses: kjanat/beepboop/actions/publish-npm@v1
  with:
    tarball: dist/widget-1.2.3.tgz
    integrity: ${{ needs.pack.outputs.integrity }}
    dist-tag: latest
```

The action reads the package name, version and integrity using npm itself,
compares the integrity with the build output, and checks the public npm
registry. It requests a scoped Beepboop credential only if the package does
not exist yet; otherwise publication uses npm trusted publishing. Grant the
workflow write access to the package before the first publication. It publishes
with provenance and ignores lifecycle scripts.

An existing version is never republished. Its registry digest and distribution
tag must match. A conflicting immutable version requires a new release version.
With `allow-newer: 'true'`, the requested tag may already point to a newer
version. To publish an older, not-yet-published version without moving that tag
backward, set `backfill-tag` to an explicit alternative. Without it, the action
fails instead of overwriting a newer tag. A missing or older tag on an existing
version fails; it is not moved automatically.

Serialize publication jobs for the same package: npm does not support
conditional dist-tag updates. If npm publish fails, the action fails. A rerun
verifies any version that was published in the meantime.

## Inputs

| Input          | Required | Default  | Description                                         |
| -------------- | -------- | -------- | --------------------------------------------------- |
| `tarball`      | Yes      |          | Path to the tested local tarball.                   |
| `integrity`    | Yes      |          | SHA-512 SRI from the build.                         |
| `dist-tag`     | No       | `latest` | Intended npm dist-tag.                              |
| `backfill-tag` | No       |          | Alternative tag for an older unpublished version.   |
| `allow-newer`  | No       | `false`  | Accept a tag that has advanced.                     |
| `service`      | No       |          | Override the Beepboop service origin for bootstrap. |

Outputs: `name`, `version` and `dist-tag`.
