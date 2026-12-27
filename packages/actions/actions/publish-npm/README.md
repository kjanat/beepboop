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
- uses: kjanat/beepboop/actions/publish-npm@v1
  with:
    tarball: dist/widget-1.2.3.tgz
    integrity: ${{ needs.pack.outputs.integrity }}
    dist-tag: latest
```

For an existing public package, register the calling GitHub repository and
workflow as the package's trusted publisher in npm. The job's `id-token: write`
permission only lets it request the OIDC token; it does not configure npm trust.

For a first public publication, set `bootstrap: 'true'`, store an eligible npm
write token in Beepboop, and grant the workflow access to that package. See
[credential setup](../credentials/README.md#authenticate-a-registry-step).
An anonymous 404 can also mean the package is private; this action is for
public packages. Once the first publication succeeds, configure trusted
publishing and remove the bootstrap input and the Beepboop grant. Revoke the
npm token if previously issued access must end immediately.

The action verifies the tarball against the build's integrity output and
publishes with provenance and lifecycle scripts disabled.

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
| `bootstrap`    | No       | `false`  | Allow bootstrap on a registry 404.                  |
| `service`      | No       |          | Override the Beepboop service origin for bootstrap. |

Outputs: `name`, `version` and `dist-tag`.
