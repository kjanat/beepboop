# Set up Bun once per job

Beepboop actions that run Bun, including [token](../../token/README.md)
and [begin](../../begin/README.md), call this internal helper automatically.
Use it directly when an earlier step also needs Bun.

## Usage

Run the helper before the first command that uses Bun. It needs Bash and
requires no checkout, Beepboop service connection or GitHub token permissions.

```yaml
on: workflow_dispatch
jobs:
  check-bun:
    runs-on: ubuntu-latest
    permissions: {}
    steps:
      - uses: kjanat/beepboop/actions/deps/bun@v1
        with:
          bun-version: "1.5.0"
      - run: bun --version
```

## Inputs

| Input         | Required | Default  | Description                                                     |
| ------------- | -------- | -------- | --------------------------------------------------------------- |
| `bun-version` | No       | `latest` | Version passed to `oven-sh/setup-bun` if `bun --version` fails. |

## Job environment

The helper reuses any working Bun on `PATH`, even when `bun-version` names a
different version. To require a particular version, install it before the
first Beepboop action in the job.

After verifying `bun --version`, the helper writes `BEEPBOOP_BUN_READY=true`
to `GITHUB_ENV`. Later Beepboop steps in the same job skip the check and
installation while that marker is set. The helper has no action outputs.
