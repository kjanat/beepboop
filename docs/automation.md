# Automate releases with Beepboop

Use Beepboop to prepare a version, run the GitHub Actions jobs that publish it,
and verify what reached each destination. This guide takes a repository through
setup, its first release, and recovery when a publication needs attention.

## Set up a repository

1. Install the [Beepboop GitHub App](https://github.com/apps/beepboop-by-kjanat)
   on the repository. Approve **Contents: write** and **Workflows: write**
   for the App to publish release refs. Beepboop also needs **Workflows: write**
   to propose changes under `.github/workflows/`.
2. In [Beepboop](https://beepboop.kjanat.dev), select **Inspect**. Beepboop
   reads the default branch and finds packages, workflows, and release tags.
3. Select **Configure releases**. A *release stream* groups packages and jobs
   that ship together. Use a single stream for a project that shares a
   version, and add streams for releases that have separate triggers or
   publication schedules.
4. Preview the changes and open the setup PR. Review the package destinations,
   version files, and workflow steps. When an existing workflow publishes from
   a tag, setup lets Beepboop create the tag and start that workflow on it, and
   replaces the workflow's tag trigger.
5. Merge the setup PR and inspect the repository again. The release
   configuration is now on the default branch in `.github/beepboop.json`.

From a terminal, `beepboop adopt owner/repository` opens or refreshes the same
setup PR. Review the proposal before merging. See
[CLI setup](cli.md#configure-repository-releases) for saved previews and
[release planning](release-planning.md) for independent package versions,
lockfiles, and platform builds.

## Connect a workflow

Beepboop starts every workflow of a release. Configure the workflow file and
ref for each operation in the stream. Give the workflow a `workflow_dispatch`
trigger with a `beepboop_execution_id` input and the job `id-token: write`. Call
[`actions/begin`](../packages/actions/actions/begin/README.md) with that input,
then check out the `sourceSha` returned in its context before building. This
publishes the commit Beepboop planned even if the default branch has advanced.

A workflow that builds from the version tag gets a tag pattern as its `ref`:

```json
"workflows": {
  "binaries": {
    "file": "binaries.yml",
    "ref": "refs/tags/v*",
    "needs": ["release"]
  }
}
```

After the release of 1.2.3, Beepboop starts `binaries.yml` on `v1.2.3`. Remove
the workflow's own `push` trigger for tags, or the tag starts it a second time.

Use [`actions/publish`](../packages/actions/actions/publish/README.md) for
planned Cargo, npm, PyPI, or NuGet publications. A workflow with its own publisher can
send each package result through
[`actions/report`](../packages/actions/actions/report/README.md). Mark the
destinations required for completion with `mustPublish` in the stream.

Call [`actions/publish-refs`](../packages/actions/actions/publish-refs/README.md)
after `begin` to publish the version tags. Beepboop verifies the OIDC request,
creates the configured tag objects and updates all refs in a single transaction.
A distribution can supply built files or an artifact ID and digest. Beepboop
[moves aliases itself](release-planning.md#version-tags-and-moving-aliases)
once the publications they need succeed.
Remove any `actions/token` step used only to push refs, along with its token
and Git identity inputs. Keep credentials needed by other steps.

## Give the workflow access

Configure trusted publishing at the registry, or grant access to the
package and permission the repository needs. For npm and Cargo, store
tokens with their ecosystem, scope, access, and expiry. Beepboop selects an
eligible token when a grant authorizes the publication. `actions/publish`
requests credentials for its planned packages and sets the environment
variables for the publisher. PyPI supports trusted publishing or an explicit
`UV_PUBLISH_TOKEN` credential mapping. For NuGet, setup adds a `NuGet/login` step.
Add a trusted publishing policy on nuget.org, and set the GitHub Actions variable
`NUGET_USER` to your nuget.org user name. An explicit `NUGET_API_KEY` credential
mapping replaces that step.

With an eligible token already stored in Beepboop, grant npm write access to
one package.

```sh
beepboop credentials grant octo/widget --registry npm --package '@octo/widget' --access write
```

For a package that requires a first publication before trusted publishing can
be configured, grant bootstrap access for that package and operation. Use
the release stream that ships the package. This example uses the default
`release` operation in `main`.

```sh
beepboop credentials grant octo/widget --stream main --first-publication npm --package '@octo/widget'
```

See [registry authentication](../packages/actions/actions/publish/README.md#registry-authentication)
for selection order and the [CLI guide](cli.md#secrets) for grant options.

For a workflow credential such as an API key, create an alias and grant it
to a repository or owner. These commands give every current and future
repository under `octo` access to the triage key from `triage.yml`.

```sh
beepboop credentials set TYPESAFE_API_KEY
beepboop credentials grant 'octo/*' TYPESAFE_API_KEY --workflow triage.yml
```

The [triage action](../packages/actions/actions/triage/README.md) fetches that
key during its job. A standalone grant needs no release setup. Its workflow,
ref, and environment filters control where it applies, including inside
releases. Revoke the grant in **Secrets** when that access should end. See
[`actions/credentials`](../packages/actions/actions/credentials/README.md)
for reading aliases or registry credentials in custom steps.

## Start a release

Choose the stream and version in Beepboop. Supply an explicit version for a
first release. Review the planned commit, version changes, packages, and
destinations. The preview shows whether confirming will start publication
or prepare the version. Merge the version PR if the stream requires a
manual merge. Beepboop waits for the required checks.

If a new version uses a custom preparation workflow, use **Prepare release**
to run it. The stream's publication policy determines when the prepared
version ships. Publication can wait for **Publish** in Beepboop, start when
the version PR merges, or start when a signed version commit reaches the
default branch. In a repository checkout,
[`beepboop release 0.1.0 --dry-run`](cli.md#release-preparation-and-execution)
shows the CLI plan without starting it.

Open the execution page to watch each workflow and publication. Use the
links there to confirm the package versions, tags, and GitHub release. A
successful workflow and a verified publication are separate results.

## Automatic retries

When a workflow fails and none of its unsuccessful jobs received a runner,
Beepboop retries the failed jobs after 1, 2, 4, 8, 16 and 32 minutes. Each
delay starts when Beepboop sees the failure. The six retries apply to
one GitHub run across all its jobs. They leave the three automatic retries
for retryable publication failures available.

If GitHub times out or returns a server error, Beepboop checks the run
again before requesting another rerun. A new attempt confirms the pending
request and counts once toward the six retries. A rejected request does
not consume a retry.

A cancelled workflow, a mix of assigned and unassigned failures, or missing
runner evidence does not qualify for a capacity retry. If retries run out,
use **Retry** on the Beepboop execution page so the execution can accept
the new attempt.

## Recover a release

Open the execution that needs attention. Check whether it is waiting for
approval or a check, whether a job failed, and whether a destination already
has the expected version. Fix the failed check, job, or grant before retrying.
If a run ended with an uncertain result, check the registry and reconcile the
execution first so Beepboop can record any publication that already happened.

Retry from the execution page. If the next attempt needs a changed workflow,
review the current workflow and source commit before using the redispatch
option. See the [execution commands](cli.md#release-preparation-and-execution)
and [deployment protection rules](deployment-protection-rules.md) for the
available controls.
