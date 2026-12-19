# Open or update a pull request from workflow changes

Use `actions/pull-request` after a workflow edits files in its checkout. The
action commits the selected changes as the Beepboop App and opens or updates
a pull request. The job needs `contents: read` for checkout and
`id-token: write` to request an App token with contents and pull requests
write access. The App must be installed. The
[token action](../token/README.md) describes which runs qualify. The action
uses Git and Bun and sets up Bun if necessary.

## Usage

Reserve a branch for this automation and share the same concurrency group
across every workflow that writes it.

```yaml
name: Refresh formatting
on: workflow_dispatch
permissions:
  contents: read
  id-token: write
concurrency:
  group: beepboop-pr-${{ github.repository }}-autofix-formatting
  cancel-in-progress: false
jobs:
  format:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - run: ./scripts/format.sh
      - uses: kjanat/beepboop/actions/pull-request@v1
        id: pull-request
        with:
          branch: autofix/formatting
          title: Apply automated formatting
          body: Formatting changes from the workflow.
```

## Inputs

| Input                   | Required | Default                        | Meaning                                                        |
| ----------------------- | -------- | ------------------------------ | -------------------------------------------------------------- |
| `branch`                | Yes      |                                | Branch reserved exclusively for this automation.               |
| `allow-existing-branch` | No       | `false`                        | Adopt an existing branch. Future runs may replace its commit.  |
| `title`                 | Yes      |                                | Pull request title.                                            |
| `body`                  | No       | Empty                          | Pull request body.                                             |
| `labels`                | No       | Empty                          | Existing labels to add, one per line.                          |
| `assignees`             | No       | Empty                          | GitHub usernames to assign, one per line.                      |
| `commit-message`        | No       | `title`                        | Commit message. The action appends a branch ownership trailer. |
| `base`                  | No       | Checked-out or workflow branch | Target branch. Supply it when neither branch can be inferred.  |
| `add-paths`             | No       | All checkout changes           | Git pathspecs to commit, one per line.                         |
| `service`               | No       | `https://beepboop.kjanat.dev`  | Beepboop HTTPS origin.                                         |

## Outputs

| Output                   | Meaning                                         |
| ------------------------ | ----------------------------------------------- |
| `pull-request-number`    | Pull request number.                            |
| `pull-request-url`       | Pull request URL.                               |
| `pull-request-change`    | `created`, `updated`, or `none`.                |
| `pull-request-head-sha`  | Current head commit of the pull request branch. |
| `pull-request-operation` | Deprecated alias for `pull-request-change`.     |

A clean checkout returns `none` and empty number, URL, and SHA outputs. It
leaves any existing pull request alone.

## Branch and checkout behavior

The action stages files in a temporary Git index and leaves your local
staging intact. It creates a GitHub-signed commit on top of the checked-out
commit, then updates the automation branch. Each update checks that the
branch head still matches the one the action read. An identical rerun can
reuse the existing commit. A later retry can finish an update if GitHub
accepted the branch write before a pull request operation failed.

The action refuses an existing branch with an open pull request against a
different base. Use `allow-existing-branch: "true"` only when taking exclusive
ownership of the branch. On an eligible `pull_request` run, check out the
head branch with `ref: ${{ github.head_ref }}`. The default pull request merge
checkout is refused. Use at most 500 changed paths, 10 MiB per blob and
50 MiB of blob contents in total.

See [Pull request from a workflow](https://github.com/kjanat/beepboop/blob/master/docs/automation.md#pull-request-from-a-workflow)
for the branch reconciliation details.
