# Deploy Beepboop

Beepboop runs on Cloudflare Workers with R2, D1, SQLite Durable Objects and Queues. The
repository includes the configuration for `beepboop.kjanat.dev` and the
**Beepboop by kjanat** GitHub App (App ID `5399528`).

## Configure Cloudflare and login

1. Install dependencies with `bun install --frozen-lockfile`.
2. Create a D1 database and enter its ID in `cloudflare.config.ts`. Create the
   notification queues with `bunx cf queues create --queue-name beepboop-notifications`
   and `bunx cf queues create --queue-name beepboop-notifications-dead-letters`.
3. Create the private `PREPARATION_ARTIFACTS` bucket once per deployment with
   `bunx cf r2 buckets create --name beepboop-preparation-artifacts`. If you choose
   another name, change the R2 binding in `cloudflare.config.ts` to match. Leave
   public access disabled.
4. Set the account, domain, owner ID, OpenAuth issuer/client, and exact
   `ADMIN_SUBJECT` for your deployment.
5. Register the OpenAuth callback URL: `<APPLICATION_ORIGIN>/auth/callback`.
6. Deploy through Cloudflare Workers Builds. The deployment command applies
   pending database migrations and backfills typed projection metadata before uploading
   the Worker. The existing Worker keeps serving until both stages finish successfully.

## Publish the bundled Actions

Deploy the Worker with the `SIGNER` binding and grant the GitHub App
`contents: write` and `workflows: write`. The **Verify and publish Actions**
job runs in the `tag` environment with `contents: read` and `id-token: write`.
It uploads the runtime files and previous branch ID as `actions.json` and
submits the artifact ID and digest through OIDC.
The Worker verifies the run, source, artifact and previous `actions` branch
and computes the version bump from the approved Action manifests. It signs
the distribution commit and version tag. GitHub updates the
branch, version tag and lightweight major and minor aliases atomically.

Worker deployment and this workflow run independently. If the workflow runs
before the new endpoint is live, rerun it after deployment. If the branch
advanced during the build, use a fresh build from the current source. If
the latest version tag and the `actions` branch disagree, inspect the
previous publication before retrying. An unchanged Actions tree needs no
new release.

Before upgrading consumers, confirm that `actions/publish-refs@v1` points
to the new distribution. Older builds still run their Git step and require
their original token input. For workflows pinned to a commit, select the new
distribution commit before removing that input. Setup keeps existing
pins and checks the published `actions/publish-refs/action.yml` at each custom
revision for artifact receipt inputs and an optional or absent token input.
If the metadata is unavailable or still requires a token, setup blocks the
proposal. Update the pin in the workflow or restore metadata access and preview
again.

Pinned Actions can finish with the deprecated `POST /api/workflow/refs-complete`
route. It requires the same workflow identity and run attempt, logs a warning
and returns a `Deprecation` header. The Worker reads the remote refs and
checks the frozen plan before recording confirmation. It never writes Git
objects or refs during confirmation. Current Actions only call
`POST /api/workflow/refs-plan`, which publishes and verifies the entire plan.
They send `Prefer: return=representation` to receive the full evidence.
When an old runner cannot represent a missing branch lease or verify a tag
without a public key, both routes report no remaining Git work with an empty
`changes` list after successful verification. The stored plan stays intact.

For older in-flight plans, the Worker needs a stored object or pinned object ID
for each annotated tag. It can verify a legacy alias against the completed
version dependency. A runner receipt alone cannot establish the tag identity.
If evidence is missing, inspect the remote refs and registry state and obtain
fresh approval for an unpublished operation. Keep published versions intact.

A promotion workflow and its policy must be present when the release is
approved. A full registry retry on a historical tag uses the original workflow
and frozen release policy. To introduce an upstream alias for a release that
predates the policy, publish a new stable patch with the same upstream version
after the migration. Keep the historical tags and approvals intact.

## Roll out compact preparation edits

Before running a preparation that uses compact edits, verify that **Verify and publish Actions**
has published the matching `actions/prepare@v1`. Update any workflow pinned to an older
commit. Its apply and submit steps expect whole files and cannot process splices.

### Retain preparation artifacts

Beepboop stores large replacement text and uploaded lockfiles under
`v1/<repository ID>/<base64url execution ID>/<SHA-256>` in R2. It verifies the
checksum on conditional writes and reads. GitHub retains the original blobs.
The deployment CLI can create the named bucket when provisioning is enabled
and the build identity has R2 creation rights. Otherwise, create it before deploying.

Keep the bucket bound across deployments. Keep it alongside coordinator
backups; do not set bucket-wide expiration.

The Worker scans a page of preparation objects on each scheduled run. Search
Workers Logs for `preparation-artifacts.sweep` to see retained bytes, eligible
objects, the oldest unreferenced upload, missing or wrong-size references,
and cleanup failures. Counts are per page. A coordinator or storage error
does not qualify an object for deletion.

By default the scan reports without deleting anything. To enable retirement,
set `PREPARATION_ARTIFACT_RECOVERY_DAYS` in `cloudflare.config.ts` to the longest
coordinator backup restore window you support, including external backups
(at least 30 days). Beepboop waits a further seven days and removes only
objects no longer referenced by a successful preparation's saved plan, edits
or reservations. It keeps referenced objects, retryable preparations and
prefixes with no confirmed coordinator record. A plan can write to R2 before
it is recorded, so a missing coordinator record is not proof of abandonment.
Leave the setting at `report` if you cannot bound the restore window.

### Roll back a deployment

1. Stop new preparations. Back up the full execution records for pending and
   completed managed and delegated preparations before changing coordinators.
   Check submitted lockfiles as well as planned edits for splices, including
   plans with no push checkpoint yet.
2. Keep the compatible coordinator running until every compact preparation is
   permanently retired or its release has started. Include completed release-set
   preparations awaiting their first start, even if the version PR already merged.
   Release start still reads the stored edits to verify the selected commit.
   An older coordinator interprets the empty inline placeholder as the expected
   contents and cannot verify the result blob ID. If any of these records must
   remain usable, backport the compact reader before downgrading.
3. While preparations are paused, pin each consuming workflow's Beepboop Actions
   to the last compatible distribution commit for the older Worker. A newer
   `prepare` can submit a lockfile splice even for a whole-file plan. Verify the
   pinned Action sends whole files before resuming on the older Worker.
4. If rollback already happened, stop the older coordinator and restore the
   compatible one. Check the records against their backups. The older writer can
   discard `splice` data and the `packed` author and message before GitHub receives
   the commit. Restore affected records from the backup before retrying. Without
   a backup, reconcile the branch and retire the affected preparation before
   starting a new one.

### Recover after a signature rule change

If a pending push never created the branch, retry the preparation. Beepboop
will create and verify a signed replacement before publishing it.

If GitHub already accepted an unsigned commit, Beepboop leaves that branch
untouched. Check for an existing PR and compare the remote head with the
checkpoint. Stop if the PR merged or the branch moved. Otherwise, preserve
the commit under a separate ref, close any unmerged PR and have a maintainer
remove the preparation ref using a lease on the exact checkpoint SHA. Retry
the same preparation with the signature requirement still enabled. If branch
policy prevents removal, leave the ref intact and retire that preparation.

If you closed an existing PR, the first retry recreates the signed ref and
stops with “Reopen it to continue this release.” Verify the replacement head,
reopen the same PR and retry once more to finish. If GitHub cannot reopen the
PR, retire the preparation and start a new one.

## Local development

Run `bun run dev` (or `bun run start`) and open `http://localhost:4321`. Startup applies the D1
migrations and projection backfill locally; it never migrates the deployed database. If you start Astro
directly, first run `bun run db:local`. A missing `ephemeral_documents` table means these
migrations have not run against the local database. To prepare an isolated persistence
directory, run `bun run db:local -- --persist-to /absolute/path/to/state` and use the
same persistence directory for the local Worker. The default is `.wrangler/state`
in the repository.

Development uses `http://localhost:4321` as the application origin, including
login callbacks, mutation origin checks, and security-key registration. The port
is fixed so callback registration cannot silently drift when another process
occupies it. Production continues to use `APPLICATION_ORIGIN` from `cloudflare.config.ts`.

The OpenAuth issuer must allow the exact callback
`http://localhost:4321/auth/callback` for client `beepboop`. Update and deploy the
issuer's registered client configuration through its normal deployment path;
changing this application's configuration cannot register an OAuth callback.
Use localhost consistently rather than switching to an IP address.

The local D1 database is independent of production: repositories, secret values,
and enrolled security keys must be configured locally. For GitHub operations and
encrypted storage, provide the required Worker secrets in local `.dev.vars`
using your secret-management tooling. Do not copy production database contents
into development to bypass setup.

## Configure the GitHub App

Generate the App manifest with `bun run app:manifest`. Review the requested
permissions and events, then install the App on the repositories it will manage.
Use `<APPLICATION_ORIGIN>/webhooks/github` as the webhook URL.

Cargo adoption checks require repository Secrets, Variables and Environments read
permissions. For an existing App, add these permissions in its GitHub settings,
then approve the permission update for each installation. Regenerating the
manifest only changes new Apps. A publishing-check access error identifies an
App installation permission problem separately from missing workflow configuration.

GitHub secret synchronization requires repository Secrets write and/or
Environments write permissions, according to the grant's delivery type.

## Add Worker secrets

Set these in the Worker’s **Settings → Variables and Secrets**:

| Secret                   | Value                                                         |
| ------------------------ | ------------------------------------------------------------- |
| `GITHUB_APP_ID`          | GitHub App ID                                                 |
| `GITHUB_APP_PRIVATE_KEY` | App private key in PKCS8 PEM format                           |
| `GITHUB_WEBHOOK_SECRET`  | App webhook signing secret                                    |
| `VAULT_KEYS`             | JSON map of key IDs to base64-encoded 32-byte encryption keys |

`VAULT_ACTIVE_KEY` selects an entry in `VAULT_KEYS` for new ciphertexts. Older
ciphertexts require their corresponding keys until migrated or deleted.

## Generated types

`bun run types` generates Worker types from `cloudflare.config.ts`; `bun run sync`
runs Astro sync. Install preparation and checking run both commands; development,
build and preview also generate Worker types before starting. The generated
`.cloudflare/types/index.d.ts` is ignored by Git and referenced once through the
base TypeScript configuration. Secret names are declared with `bindings.secret()`; their values stay in Worker secrets or local secret files.
The named Automation Durable Object binding augments the generated `Env` with its RPC type.

Type checking uses TypeScript 7.1 beta with `@astrojs/ts-content-mapper`
registered in the root tsconfig. `bun run check` runs `tsc --noEmit
--runExternalCode` for the server and Astro components, then checks browser
code with its existing DOM tsconfig. The external-code flag enables Astro's
mapper; `astro check` and the separate TypeScript alias are no longer used.

## Deploy and enroll keys

```sh
bun run check
bun run deploy:dry
bun run deploy
```

For Cloudflare Workers Builds, set the deploy command to `bun run deploy`.
The build-command field can stay empty. Both `bun run deploy` and
`bun run deploy:dry` run `bun run test:pinned-actions` after the Astro build.
CI runs the dry deployment. A missing fixture, digest mismatch or test failure
stops deployment before any migration. The production command then applies
pending D1 migrations to the `beepboop` database and drains legacy execution-state
and release-completion metadata in bounded pages before running
`cf deploy --prebuilt` with the build output in `.cloudflare/output/v1/`.
The Worker and existing bindings retain their deployed names. Durable Object lifecycle
declarations describe the two live SQLite classes; already-applied Wrangler migrations are not replayed.
SQL migration or backfill failure stops deployment. Backfill updates use compare-and-swap
checks, resume safely after interruption, and print only final row counts. Request
handlers perform only a bounded tail step and report pending maintenance when
legacy rows remain; they never drain historical metadata during a request.
The database tooling uses an isolated configuration containing only the public D1
binding, does not load local environment files, and disposes its proxy after use.
Both local and remote backfills run through the same Node.js subprocess because
Wrangler remote bindings require Node's transport. The remote connection uses
Wrangler's authenticated Workers preview session. The Builds API token must retain
its Workers deployment access and D1 edit access.
Dependency installation and `astro sync` do not build the Worker. Use the
Astro build rather than bundling the source entrypoint directly: Astro resolves its
virtual modules and emits the output that `cf deploy --prebuilt` consumes.

`bun run deploy:dry` builds Astro and checks the generated Worker with
`cf deploy --prebuilt --dry-run`. It never applies remote migrations, runs the database backfill, or publishes a
Worker. Keep schema migrations compatible with the currently running Worker because
migrations run before its replacement is uploaded.

Sign in to the dashboard and enroll the first physical security key. Enroll a
second key with a touch of the first.

The login uses authorization code with PKCE and a secure HttpOnly cookie. An
expired session requires login again. Storing, revealing, granting, revoking
and synchronizing credentials require a fresh security-key assertion. Authentication proofs expire after one minute and
challenges after two minutes. Key enrollment accepts cross-platform, single-device
authenticators and rejects cloud-synced credentials; manufacturer attestation is
not checked.

## Pinned Actions fixtures and deployment recovery

The checkout includes `test/fixtures/pinned-actions.tar.zst`. The test runner
verifies its SHA-256 digest before unpacking it and runs the published `begin`
clients against a local test server. This check needs no network access to
GitHub. Treat the archived clients as trusted build code. The child process
gets a minimal environment and a private working directory, but it shares the
build filesystem and can access build artifacts.

For a hotfix or rollback, use the fixtures and runner from the same revision.

If the archive is missing or damaged, restore it from that revision in a
known-good checkout or build cache. Run `bun run deploy:dry` and then
`bun run deploy` so the compatibility check still precedes database changes.

To reproduce the archive, use the repository's pinned Bun version, Git,
GNU tar and access to GitHub. Run `bun scripts/test-pinned-actions.ts --regenerate`.
It fetches the exact distribution commits listed in the script and checks the
rebuilt archive against the pinned digest before replacing the local copy.
Review changes to the commit list, archived code and digest together when
adding a snapshot.

### Upgrade registry authentication

Worker deployment and Actions publication run independently. To use regular
write grants for claimed npm packages and crates, deploy the Worker and wait
for **Verify and publish Actions** to finish. Update pinned `actions/publish`
references to a revision that sends `registryToken: true` alongside the
package URL (`purl`). The runner sets this flag automatically. Remove the
npm or Cargo alias mapping from `credential-env` or its deprecated
`credentials` input when switching that registry to write grants. Explicit
registry mappings take precedence. Keep mappings for credentials the job
still uses.

Verify the selected token with a representative publication. The runner
prefers an eligible write token, then first-publication authentication if
the package is unpublished. If the registry rejects a selected token,
replace the token or revoke the grant before retrying the publication.

Older runners omit the flag and read only `bootstrap`. Keep their bootstrap
grants in place for first publications. Even when a regular write grant also
matches, the Worker returns only `bootstrap` after confirming the package
name is unpublished, or an empty object if no bootstrap credential qualifies.
For later releases, those runners still need another authentication method
such as trusted publishing.

The bundled fixture check exercises archived `begin` clients. Check both
publish request formats with `bun run test test/flows/publish-ledger.test.ts -t 'pinned publishers'`.

### Roll back the Worker after credential changes

A Worker rollback reuses the live D1 database. Migrations `0041` and `0042`
add columns for credential policies and the alias used to seal a value.
Migration `0043` records a generation for each name a rename frees up.
It lets the Worker distinguish two credentials with the same name and version.
Applying these migrations is compatible with the previous Worker. Once the
new Worker writes a policy or renames a credential, keep a Worker that knows
how to read and enforce that state. An earlier Worker can fail to open a
renamed value or honor a legacy grant without checking the value's expiry
and registry policy.

Roll forward with a fix after credential changes have been written. When a
rollback is necessary, backport credential policy enforcement, the saved
alias binding and generation checks. Keep the keys for all existing values.
Before restoring traffic, test the candidate against an isolated database
with a renamed credential, an expired credential, and a registry credential
with a legacy grant. Verify that the renamed credential still works for its
authorized consumers and that the expired and registry credentials are
refused by the legacy runtime route. If a policy was bypassed, rotate the
affected credentials at their issuers.

### Rolling back release cancellation

On startup the coordinator indexes active notification holds by event ID
and removes empty stop entries. A failed migration can run again before the
coordinator serves requests. Earlier releases cannot maintain the event
index or track incomplete cancellations.

A coordinator predating **Cancel release** cannot enforce stored stops.
Roll forward with a fix or backport the stop checks to the rollback build.
If a downgrade is unavoidable, first pause scheduled delivery, coordinator
alarms, workflows and webhook processing, block new release requests, and
drain active requests. Check every coordinator for nonempty `release-stopped:`
entries. Do not start an older reader while holds exist or allow mixed
coordinator revisions to process the same queue. Resume processing only
after the active build enforces the holds or operators have explicitly
resumed each stopped release. Never clear stop or notification records
manually to enable a rollback.

## Notifications

Store each Slack Incoming Webhook or HTTPS webhook URL as a secret, then add a
destination on the Notifications page. Each delivery attempt reads the URL from
the vault. Logs and delivery records hold only the HTTP status.
