# Triage issues and pull requests

The action reads `TYPESAFE_API_KEY` through GitHub OIDC and passes it to
`kjanat/actions@triage`. It needs no checkout, GitHub secret, release stream
or Beepboop configuration file.

Store the key and grant it to `.github/workflows/triage.yml`.

```sh
beepboop credentials set TYPESAFE_API_KEY
beepboop credentials grant octo/cli TYPESAFE_API_KEY --workflow triage.yml
```

To cover every current and future repository under `octo`, use `'octo/*'`
in place of `octo/cli`. Only grant the key to workflows you trust. Any
matching job with `id-token: write` can request it.
Use `--ref refs/heads/main` on the grant to restrict it to `main`.
Changing release configuration leaves this workflow grant in effect.

```yaml
name: Triage
on:
  issues: { types: [opened, edited, reopened] }
  pull_request_target: { types: [opened, edited, reopened, synchronize] }
jobs:
  triage:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
      issues: write
      pull-requests: write
    steps:
      - uses: kjanat/beepboop/actions/triage@v1
        with:
          apply: "false"
```

Remove `apply: "false"` to apply changes. To limit the labels considered,
pass a JSON array of existing labels in `labels`. For manual runs, set
`target` to an issue or pull request URL or a reference such as `octo/cli#123`.

Keep `pull_request_target` jobs on trusted workflow code. Never check out or
execute code from the pull request in a job that can read the key.

## Inputs

| Input     | Purpose                                                                                                               |
| --------- | --------------------------------------------------------------------------------------------------------------------- |
| `target`  | Issue or pull request URL or `owner/repo#number`. Defaults to the triggering item. Supply it for `workflow_dispatch`. |
| `labels`  | JSON array of labels to consider. Defaults to all existing labels.                                                    |
| `apply`   | Defaults to `true`. Set to `false` for a preview.                                                                     |
| `service` | Beepboop service origin. Defaults to `https://beepboop.kjanat.dev`.                                                   |

The action declares no step outputs.
