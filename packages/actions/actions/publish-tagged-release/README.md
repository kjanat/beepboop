# Publish a tagged GitHub release

Use this action in a job that runs on a version tag and builds or downloads
release assets.
It publishes the existing tag with a repository-scoped Beepboop App token.
It does not start a Beepboop release execution or create a tag.

The job needs `id-token: write`. A run that the owner starts on the tag does
not need a tracked execution. A run that Beepboop starts must first register
with `actions/begin`. Run it in the same job, so that a rerun of only this job
also registers its new attempt. Beepboop issues the repository token only for
the registered run and attempt, when its operation lists the GitHub release
under `publications` and the release that created the tag has succeeded.
The annotated tag must still point to the commit being released.

The runner needs Bash 4.4 or newer and the GitHub CLI, as provided by
GitHub-hosted Ubuntu runners.

```yaml
permissions:
  contents: read
  id-token: write
steps:
  - uses: actions/checkout@v7
    with:
      persist-credentials: false
  - uses: actions/download-artifact@v8
    with:
      path: build
      merge-multiple: true
  - uses: kjanat/beepboop/actions/publish-tagged-release@v1
    with:
      changelog: CHANGELOG.md
      asset-directory: build
      prerelease: ${{ contains(github.ref_name, '-pre') }}
```

When you set `changelog`, the action uses the `## [<tag>]` section. Without one
it uses the section of the version in the tag, such as `## [1.2.3]` for the tag
`tool-v1.2.3`. It fails if both are absent or empty. GitHub shows every line break
of release notes, so the action puts each wrapped paragraph on one line.
Alternatively, set `notes-file` to a file
your job generates or omit both inputs to use GitHub's generated notes.
The title defaults to the tag. Set `title` to override it.
GitHub decides which stable release to mark Latest unless you set `latest`.
Prereleases are never marked Latest.

Set `draft: true` to create a draft release instead of publishing it. The
draft uses the existing workflow tag, your notes and any assets, and stays
unpublished until a maintainer reviews and publishes it. With `draft` omitted
or `false`, the release is published immediately. `draft` does not start a
Beepboop execution or create or move a tag.

When you set `asset-directory`, the action sends the visible regular files
directly in that directory. An empty directory, subdirectory or symlink is an
error. Put only the intended release assets there. Omit it for a release with
no assets.

Each run attempts a single create. If it fails, the action exits without
trying to modify an existing release.
Use [publish-release](../publish-release/README.md) to publish a
release that belongs to a tracked Beepboop execution.

## Inputs

All inputs are optional. With no inputs, the action publishes the tag with
GitHub-generated release notes and no uploaded assets.

| Input             | Purpose                                                                   |
| ----------------- | ------------------------------------------------------------------------- |
| `changelog`       | Path to a Keep a Changelog file with an entry for the tag or its version. |
| `notes-file`      | Path to a release notes file. Use without `changelog`.                    |
| `asset-directory` | Directory of files to attach. Asset paths cannot contain `#`.             |
| `title`           | Release title. Defaults to the tag name.                                  |
| `draft`           | Set to `true` to leave the release unpublished. Defaults to `false`.      |
| `prerelease`      | Mark a prerelease. Defaults to `false`.                                   |
| `latest`          | Use `auto` (default), `true` or `false`. A prerelease cannot use `true`.  |
| `service`         | Beepboop service origin. Defaults to `https://beepboop.kjanat.dev`.       |

The action declares no step outputs.
