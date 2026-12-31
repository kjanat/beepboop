# Get a GitHub App token for one repository

Use `actions/token` before a step that needs to act as the Beepboop App.
The job needs `id-token: write` to prove its identity with GitHub OIDC.
The App installation must have access to the repository and the requested
permissions. No checkout or stored secret is required.

## Usage

This owner-started workflow gives the GitHub CLI read access to the current
commit. Only the CLI step receives `GH_TOKEN`.

```yaml
on: workflow_dispatch
jobs:
  read-commit:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
    steps:
      - uses: kjanat/beepboop/actions/token@v1
        id: app
        with:
          permission-contents: read
      - run: gh api "repos/$GITHUB_REPOSITORY/commits/$GITHUB_SHA" --jq .sha
        env:
          GH_TOKEN: ${{ steps.app.outputs.token }}
```

By default, the configured owner must have started the run in the calling
repository or Beepboop must have dispatched it. No enrollment is required.
Beepboop refuses `pull_request_target` runs.

For a Beepboop dispatch, run [begin](../begin/README.md) first in the same
job or pass `execution-id` explicitly. Beepboop verifies that the run matches
the active execution. It records each token issuance in the audit log.
Pushes and pull requests made with the App token can trigger other workflows.

## Inputs

Action input and output names use hyphens. The `permissions` JSON object
uses GitHub App API keys. For example, `permission-pull-requests: read`
and `permissions: '{"pull_requests":"read"}'` request the same access.
Use one form for all permissions in a step. An explicit
request replaces the entire default permission set. With both forms omitted,
the default for the calling repository is write access to contents and pull
requests. For another repository the default is read access to contents only.

| Input                      | Required                | Default                              | Description                                                     |
| -------------------------- | ----------------------- | ------------------------------------ | --------------------------------------------------------------- |
| `service`                  | No                      | `https://beepboop.kjanat.dev`        | HTTPS service origin and OIDC audience.                         |
| `repository`               | No                      | Calling repository                   | Target in `owner/name` form.                                    |
| `execution-id`             | For Beepboop dispatches | `BEEPBOOP_EXECUTION_ID` from `begin` | Execution associated with this run.                             |
| `purpose`                  | No                      | Unset                                | `publish-tagged-release` for the special case below.            |
| `permissions`              | No                      | See above                            | JSON object of GitHub App permissions, using underscore names.  |
| `permission-contents`      | No                      | Unset                                | Contents access, `read` or `write`.                             |
| `permission-pull-requests` | No                      | Unset                                | Pull request access, `read` or `write`.                         |
| `permission-issues`        | No                      | Unset                                | Issue access, `read` or `write`.                                |
| `permission-checks`        | No                      | Unset                                | Check access, `read` or `write`.                                |
| `permission-statuses`      | No                      | Unset                                | Commit status access, `read` or `write`.                        |
| `permission-metadata`      | No                      | Unset                                | Repository metadata, `read` or `write` as approved for the App. |
| `permission-workflows`     | No                      | Unset                                | Deprecated. Beepboop rejects workflow write requests.           |

## Outputs

| Output         | Description                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------------- |
| `token`        | Masked installation token for the selected repository.                                                  |
| `bot-login`    | GitHub login of the App bot.                                                                            |
| `bot-id`       | Numeric GitHub user ID of the bot.                                                                      |
| `bot-email`    | Bot's Git commit email address.                                                                         |
| `git-identity` | JSON object with `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME` and `GIT_COMMITTER_EMAIL`. |
| `gitId`        | Deprecated alias for `git-identity`.                                                                    |

For commits, insert the bot identity into the Git step's
`env` with `${{ insert }}: ${{ fromJSON(steps.app.outputs.git-identity || '{}') }}`.
The fallback handles a skipped token step. Release tags use
[publish-refs](../publish-refs/README.md) without a token or Git identity.

## Read another repository

Set `repository` to a target under the same owner and leave `purpose` unset.
Only `contents: read` is allowed. The target must list the caller in
`.github/beepboop-token-readers.json` on its default branch, for example
`["octo/build"]`. Eligible runs are pushes to the caller's default branch,
owner-started manual runs on that branch and pull requests whose head
belongs to the caller.

## Publication purpose

The former `publish-actions` purpose no longer issues tokens. Remove
`permission-workflows: write` and any `workflows` entry in `permissions`.
For a step dedicated to publishing refs, remove the entire token step and
use [publish-refs](../publish-refs/README.md) after `begin`. If another
step still needs the App token, request only its required permissions,
as in the read-only example above.

`publish-tagged-release` requires exactly `contents: write` on a tag.
The owner can start the run, or Beepboop can push a tag for a registered
release workflow. [Publish a tagged release](../publish-tagged-release/README.md)
requests this token automatically.
