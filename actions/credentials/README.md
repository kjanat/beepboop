# Read granted credentials

Use `actions/credentials` in a trusted GitHub Actions job with
`id-token: write`. Beepboop checks the job's OIDC identity and grants.
A workflow grant works without repository enrollment, a configuration
file or a release execution.

If you use [publish](../publish/README.md), skip this step. It selects a
token for each claimed npm package or crate, including later releases.
Use `actions/credentials` when you run a command such as `npm ci` or
`cargo publish` yourself.

## Authenticate a registry step

Store an existing registry token with its actual permissions. Grant the
repository access to a package. Beepboop selects a matching token at run time.

```sh
beepboop credentials set sdk-reader --registry npm --package-access read --packages @octo/sdk
beepboop credentials grant octo/cli --registry npm --package @octo/sdk --access read
```

The action needs no inputs. Insert its `auth` output into the environment of
the step that needs access. This example assumes the project's `.npmrc`
uses `//registry.npmjs.org/:_authToken=${NODE_AUTH_TOKEN}`.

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
        id: beepboop
      - run: npm ci
        env:
          ${{ insert }}: ${{ fromJSON(steps.beepboop.outputs.auth) }}
```

The action masks the tokens and leaves the job environment unchanged.
`auth` includes `NODE_AUTH_TOKEN` and `NPM_TOKEN` for npm and
`CARGO_REGISTRY_TOKEN` for crates.io. To request only one tool's registry, set
`publisher` to `npm`, `cargo` or `bun`. Bun uses `NPM_CONFIG_TOKEN`.

After `actions/begin`, the action uses the current execution's publication
targets. You can also pass `execution-id` explicitly. Without an execution,
Beepboop checks the matching workflow's publication targets or the standalone
grants for the job. The action fails when no registry access matches or a
publication target lacks a grant. For example, `publisher: bun` requests
only npm access and returns only `NPM_CONFIG_TOKEN`.

Each registry needs a single unexpired token covering the requested targets
within the job's grants. The registry enforces the token's native permissions
and IP restrictions. Grants constrain which tokens Beepboop can return.
They cannot narrow the permissions of an issued token.

### Select one target

If two packages need different tokens for the same environment variable,
`actions/publish` handles them in a single step. For separate commands,
you can override automatic selection for one step with
the optional `registry` input. Pass a JSON object with `ecosystem`, `access`
and one `package` or `organization`. Omit `aliases` and `execution-id`.

Use `npm` or `cargo` for the ecosystem. Both support `read` and `write` for
packages. npm also supports `stage`. For an npm organization, use
`organization` in place of `package` and request `read` or `write`.
Organization and package permissions are independent.

## Read by alias

For a general credential, grant the alias to a workflow.

```sh
beepboop credentials set BUILD_TOKEN
beepboop credentials grant octo/cli BUILD_TOKEN --workflow ci.yml --ref refs/heads/main
```

Pass `aliases` as a JSON array to get masked values keyed by alias in the
`values` output.

```yaml
- uses: kjanat/beepboop/actions/credentials@v1
  id: credentials
  with:
    aliases: '["BUILD_TOKEN"]'
- run: ./scripts/build
  env:
    BUILD_TOKEN: ${{ fromJSON(steps.credentials.outputs.values).BUILD_TOKEN }}
```

For all current and future repositories under an owner, use a quoted target
such as `'octo/*'` for general credentials. Every matching job can request
the granted value, even through another action. Restrict the grant with
`--workflow`, `--ref` or `--environment` as needed. Pull request head runs
are ineligible.

A workflow grant has its own scope, including during a release execution.
Removing an alias from a release stream leaves the workflow grant in effect.
Revoke or narrow the workflow grant to change which jobs can read the alias.

## Inputs

All inputs are optional. Omit them to request automatic registry authentication.

| Input          | Purpose                                                                                                    |
| -------------- | ---------------------------------------------------------------------------------------------------------- |
| `execution-id` | Select the execution bound to this run. Defaults to the ID set by [begin](../begin/README.md) in this job. |
| `publisher`    | Limit registry authentication to `npm`, `cargo` or `bun`.                                                  |
| `registry`     | Request one package or npm organization as a JSON object. Use without `execution-id` or `aliases`.         |
| `aliases`      | Request general secrets by name as a JSON array. Use without `registry` or `publisher`.                    |
| `service`      | Beepboop service origin. Defaults to `https://beepboop.kjanat.dev`.                                        |

## Outputs

| Output   | Value                                                             |
| -------- | ----------------------------------------------------------------- |
| `auth`   | JSON object of environment variables for registry authentication. |
| `values` | JSON object of secrets keyed by alias when you request `aliases`. |

Both outputs can contain secrets. Pass them only to the steps that need them.
