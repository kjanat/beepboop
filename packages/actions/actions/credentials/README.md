# Read granted credentials

Use `actions/credentials` in a trusted GitHub Actions job with
`id-token: write`. A workflow grant works without repository enrollment,
`.github/beepboop.json`, `actions/begin` or a release execution. Choose one
input, `aliases` for general credentials or `registry` for a registry token.

## Read by alias

Store a credential and grant it to `.github/workflows/ci.yml` in one repository.

```sh
beepboop secrets set BUILD_TOKEN
beepboop secrets grant octo/cli BUILD_TOKEN --workflow ci.yml --ref refs/heads/main
```

Pass `aliases` as a JSON array. The action masks the values and returns a
JSON object keyed by alias in the `values` output.

```yaml
on:
  push:
    branches: [main]
jobs:
  build:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: actions/checkout@v7
      - uses: kjanat/beepboop/actions/credentials@v1
        id: credentials
        with:
          aliases: '["BUILD_TOKEN"]'
      - run: ./scripts/build
        env:
          BUILD_TOKEN: ${{ fromJSON(steps.credentials.outputs.values).BUILD_TOKEN }}
```

For all current and future repositories under an owner, use a quoted target
such as `'octo/*'`. Every matching job can request the granted value, even
through another action. Restrict the grant with `--workflow`, `--ref` or
`--environment` as needed. Pull request head runs are ineligible.

For a grant tied to a release operation, run `actions/begin` first or pass
the execution ID in `execution-id`.

## Select a registry token

Store the permissions of an existing token and grant it to one repository.
Registry tokens require a runtime grant for that exact repository.

```sh
beepboop secrets set widget-reader --ecosystem npm --package-access read --packages @octo/widget
beepboop secrets grant octo/cli widget-reader --workflow ci.yml --ref refs/heads/main
```

In a job with `id-token: write`, specify exactly one package or npm
organization. Omit `aliases` and `execution-id`. This example assumes npm
is configured to read `NODE_AUTH_TOKEN`.

```yaml
- uses: kjanat/beepboop/actions/credentials@v1
  id: registry
  with:
    registry: '{"ecosystem":"npm","access":"read","package":"@octo/widget"}'
- run: npm view @octo/widget version
  env:
    NODE_AUTH_TOKEN: ${{ steps.registry.outputs.token }}
```

Use `npm` or `cargo` for the ecosystem. Both support `read` and `write` for
packages. npm also supports `stage`. For an npm organization, use
`organization` in place of `package` and request `read` or `write`.
Organization and package permissions are independent.

The `token` output contains the least privileged matching unexpired token.
The registry enforces the token's native permissions and IP restrictions.
A job that requests read access can still receive a token with write access
if that is the only matching grant.
