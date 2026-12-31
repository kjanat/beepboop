# Ubiquitous language

This glossary defines the terms used in Beepboop and lists their code references.
Each section names the package that owns the terms. “Do not use” lists names to avoid.
A *deprecated alias* still loads with a warning and maps to the preferred term.

## Kernel

`packages/kernel` holds generic building blocks. It holds no Beepboop term.

- **dependency order** An order of named items in which each item comes after the items it depends
  on.
  - *Code* `dependencyOrder` (`collections/dependency-order.ts`)
- **dependency stages** Groups of named items in which each group depends only on earlier groups.
  - *Code* `dependencyStages` (`collections/dependency-stages.ts`)
- **repository-relative path** A path inside a checkout without an empty, `.`, `..` or `.git`
  segment.
  - *Code* `repositoryRelativePath`, `unsafeRelativePath` (`path/relative-path.ts`)
- **identifier** A name of at most 64 lowercase letters, digits and hyphens that starts with a
  letter.
  - *Code* `identifierPattern` (`schema/ids.ts`)
- **refusal** A typed failure value that a parser or check returns.
  - *Code* `Refusal`, `failWith`, `rejectWith`, `attemptWith` (`errors/refusal.ts`)
- **transient retry** A retry with backoff for an HTTP failure that can succeed later.
  - *Code* `retryTransient`, `TransientBackoff` (`http/retry.ts`)
- **bounded body** A response body that a reader refuses past a size limit.
  - *Code* `BodyTooLarge`, `boundedBytes`, `responseJson` (`http/body.ts`)
- **structural equality** Equality of two values by their fields.
  - *Code* `structurallyEqual` (`collections/structural-equality.ts`)

## Domain

`packages/domain` holds the terms that more than one context shares, the
configuration file model and the schemas of the API contract.

### Configuration and streams

- **configuration** The decoded `.github/beepboop.json` of a repository with its presets applied.
  - *Code* `Configuration`, `configurationSchema` (`configuration/schema.ts`), `configurationPath`
- **stream** A named set of packages, operations and policies that release together. A stream that
  releases is a release stream.
  - *Code* `Stream`, `streamValue` (`configuration/schema.ts`)
  - *Do not use* `release group`, `group`, `channel`
- **stream name** The key of a stream in `streams`, an identifier such as `main`.
  - *Code* `StreamName`, `streamNameSchema`, `defaultStreamName`, `parseStreamName`
    (`stream-name.ts`)
  - *Do not use* plain `string`
- **operation** A named workflow of a stream: a reserved operation or a configured operation.
  - *Code* `Operation`, `operationName`, `parseOperation` (`release-operation.ts`)
  - *Do not use* `stage` for a configured operation, `phase`
- **reserved operation** `prepare` or `release`, the two operations every stream can have.
  - *Code* `ReservedOperation`, `reservedOperations`, `prepareOperation`, `releaseOperation`
  - *Do not use* `promote` (deprecated alias), `publish`
- **prepare** The operation that puts a new version on the default branch through a version PR or a
  direct commit.
  - *Code* `prepareOperation`, `streamPrepareFields`
  - *Do not use* `preparation` for the operation name
- **release** The operation that tags, builds and publishes a version.
  - *Code* `releaseOperation`, `streamReleaseFields`, identifier `releaseStage`
  - *Do not use* `promote` (deprecated alias), `promotion`, `publish` for the operation
- **configured operation** An operation that `streams.<s>.workflows` names, such as `aliases`.
  - *Code* `ConfiguredOperation`, `configuredOperation`, `operations(stream)`
- **workflow binding** The workflow file, ref, inputs, mode and publications that run one operation. Beepboop itself
  runs an operation that moves aliases and has no file.
  - *Code* `WorkflowBinding`, `bindingValue`, `operationSchema`, `RunnerBinding` when there is a file
- **binding mode** `dispatch`: Beepboop starts the workflow. `observe`: the workflow starts itself
  and Beepboop watches it.
  - *Code* `BindingMode`, `bindingModes`, `observeMode`, `dispatchMode`
- **observed workflow** A binding in `observe` mode. Setup names it `observe-<name>`.
  - *Code* `observedWorkflowPrefix`, `observedReleaseWorkflowName` (`observe-release`)
  - *Do not use* `release` for the observed `release.yml` (deprecated alias)
- **binding `needs`** The operations that must succeed before a binding runs.
  - *Code* `binding.needs`
- **binding `required`** Whether a binding must succeed for the stream. It defaults to `true`.
  - *Code* `binding.required`
- **version scope** Which packages share a version: `one-for-stream`, `per-package` or `none`.
  - *Code* `versionScope`, `VersionScope`, `versionScopes` (`setup-terms.ts`)
  - *Do not use* `versioning`, `workspace`, `independent` (deprecated aliases)
- **version lands** How a new version reaches the default branch: `via-version-pr` or
  `via-direct-commit`.
  - *Code* `prepare.versionLands`, `VersionLanding`, `versionLandings`
  - *Do not use* `prepare.bump`, `pr`, `commit` (deprecated aliases), `prepare.version`
- **version PR merge** Who merges the version PR: `manual`, `squash`, `merge` or `rebase`.
  - *Code* `prepare.versionPrMerge`, `VersionPrMerge`, `versionPrMerges`, `autoMergeMethods`
- **publish when** When a version on the default branch publishes: `approved-in-beepboop`,
  `version-pr-merged` or `version-commit-pushed`.
  - *Code* `release.publishWhen`, `PublishWhen`, `publishWhens`, `defaultPublishWhen`
  - *Do not use* `release.approval`, `required`, `merge`, `push` (deprecated aliases)
- **start from** The places besides the dashboard and the CLI that may start a release. Only
  `action` is configurable.
  - *Code* `startFrom` key, `ReleaseStart`, `releaseStarts`, `configurableStarts`
    (`release-start.ts`)
  - *Do not use* `start` (deprecated alias)
- **start origin** Where a release started: `action`, `dashboard` or `cli`.
  - *Code* `StartOrigin`, `startOriginSchema`, `startOriginLabels`
- **must publish** The packages that must publish for a release to count as successful.
  - *Code* `mustPublish`, `mustPublishSentence`
  - *Do not use* `required` (deprecated alias)
- **publication needs** The publications that must finish before each listed publication.
  - *Code* `publicationNeeds`, `publicationNeedsSentence`
  - *Do not use* stream `needs` (deprecated alias)
- **dist tags** The npm dist-tag or OCI tag of a stable and a prerelease version.
  - *Code* `distTags`, `defaultDistTags`
  - *Do not use* `channels` (deprecated alias)
- **existing triggers** What setup does with a workflow's own triggers: `keep-and-report`,
  `replace-with-dispatch` or `keep-and-block-conflicts`.
  - *Code* `setup.existingTriggers`, `ExistingTriggersChoice`, `existingTriggersChoices`
  - *Do not use* `triggers`, `review`, `dispatchOnly`, `preserve` (deprecated aliases)
- **ref policy** The tags that a binding authorizes: `phase: version` for the version tag,
  `phase: aliases` for moving alias tags. The name `phase` is undecided, see
  [Undecided terms](#undecided-terms).
  - *Code* `RefPolicy`, `refPolicy`, `refPolicyValue` (`ref-policy.ts`), `binding.refs`
- **tag prefix** The text before the version in a version tag, such as `v` or `cli-v`.
  - *Code* `tagPrefixPattern`, `validTagPrefix` (`catalog.ts`), `tagPrefix(source)`
    (`version-tags.ts`)
- **version source** Where a package reads its current version: tags with a prefix, or a file with
  an optional key.
  - *Code* `VersionSource`, `versionSourceSchema`, `parseVersionSource` (`version-tags.ts`)
- **version file** A file and pattern that hold a version for managed preparation.
  - *Code* `versionFileSchema`, `versionFieldSchema`, `Re2Pattern` (`version-files.ts`)
- **companion module** A Go module whose version tag Beepboop publishes on the release commit beside
  its own tag.
  - *Code* `companionModules`, `companionModulesSentence`
- **module move** The change of a Go module path to a later major version, such as `/v2` to `/v3`,
  in the edits of the release that needs it.
  - *Code* `ModuleMove`, `moduleMove`, `withModuleMoves`
- **package tag** A tag for one package of a release, such as `svg-data-v1.2.3`, pushed once the
  package published.
  - *Code* `packageTags`, `packageTagsSentence`
- **subscription** A configuration entry that starts an operation of a stream when an automation
  event or a watched package version arrives. Which operations it may start is undecided, see
  [Undecided terms](#undecided-terms).
  - *Code* `Subscription`, `subscriptionSchema`, `subscriptionIssue`
- **preset** A shared configuration that `extends` names, built in as `beepboop:<name>` or read from
  a GitHub repository.
  - *Code* `PresetReference`, `builtinPresetNames`, `parsePresetReference` (`preset.ts`)
- **preset revision** The commit SHA of a GitHub preset or the SHA-1 content digest of a built-in
  preset.
  - *Code* `PresetRevision`, `presetRevisionSchema`, `storedPresetRevisions` (`preset-revision.ts`)
  - *Do not use* bare SHA string
- **deprecated key** A configuration key that loads under its new name and warns with both names.
  - *Code* `DeprecatedKey`, `deprecatedKeys` (`configuration/names.ts`), `previousReleaseStageName`,
    `previousOperationNames`, `legacyStreamKeyOfStreamKey` (`configuration/legacy-names.ts`)

### Versions

- **version** A semantic version.
  - *Code* `SemVer`, `semVer`, `parseSemVer` (`version.ts`), `compareVersions` (`semver.ts`)
- **semantic version increment** `patch`, `minor` or `major`.
  - *Code* `SemanticVersionIncrement`, `semanticVersionIncrements` (`version-request.ts`)
- **bump** A request to raise the current version by an increment or to a prerelease or stable form.
  - *Code* `VersionRequest`, `versionRequest`, `parseVersionRequest`, `nextVersion`
  - *Do not use* `bump` for `versionLands`
- **version tag** A tag that names a version with a tag prefix.
  - *Code* `tagFor`, `parseTag`, `TagPolicy` (`version.ts`), `latestReleaseTag`
- **version PR** The pull request that puts a new version on the default branch.
  - *Code* `releaseOpensVersionPullRequest` (`@/release`), `versionPrMerge`
  - *Do not use* `preparation PR`

### Packages, managers and destinations

- **package** A discovered package of a repository with its manager, name, version source and
  publication.
  - *Code* `Package`, `Inventory` (`inventory.ts`)
  - *Do not use* `artifact` for a package
- **package ID** The versionless package URL of a package, such as `pkg:npm/%40octo/cli`.
  - *Code* `packageId`, `packagePurl`, `parseIdentity`, `parseIdentityUpgradingLegacyTypes`
  - *Do not use* `pkg:generic/pypi/...` (deprecated alias)
- **package reference** A configuration entry that selects packages by package URL or
  `manager:name`.
  - *Code* `packageReference`, `matchesPackage`, `selectorKey`
- **manager** A package ecosystem that Beepboop knows, such as `npm`, `cargo` or `pypi`.
  - *Code* `ManagerName`, `managerNames`, `managerCatalog`, `managerNameSchema` (`catalog.ts`)
  - *Do not use* `registry` for the manager
- **destination** A place a publication goes: a registry, which includes the downstream manifests,
  or the WinGet manifest destination.
  - *Code* `Destination`, `DestinationId`, `destinationIds`, `destinationLabels`
- **registry** A destination that a manager publishes to, such as the npm registry.
  - *Code* `RegistryDestinationId`, `registryDestinationIds`, `registryLabel`
- **downstream manifest** A Homebrew formula or cask, a Scoop manifest or an AUR package. A
  repository manifest sits in a tap or bucket repository.
  - *Code* `DownstreamManifest`, `RepositoryDownstreamManifest`, `downstreamManifestKey`,
    `downstreamManifestFile`
  - *Do not use* `channel`
- **manifest destination** WinGet.
  - *Code* `manifestDestinationIds`, `winget`
- **package publication** Whether a package publishes to its registry or is excluded with a reason.
  - *Code* `PackagePublication`, `exclusionReasons`, `publishable` (`package-publication.ts`)
- **publication outcome** The result of one publication: `pending`, `succeeded`, `failed`,
  `cancelled`, `uncertain` or `skipped`.
  - *Code* `Outcome`, `outcomes` (`publication-outcomes.ts`)

### Executions, actors and audit

- **execution state** One of `pending`, `awaiting-approval`, `blocked`, `ready`, `dispatching`,
  `running`, `verifying`, `succeeded`, `failed`, `cancelled`, `uncertain`.
  - *Code* `ExecutionState`, `executionStates` (`execution-states.ts`)
  - *Do not use* `run state`, `phase`
- **execution state group** A named list of execution states, such as the settled or the retired
  states.
  - *Code* `settledStates`, `retiredStates`, `runningStates`, `activeStates`, `unfinishedStates`,
    `undispatchedStates`, `inFlightStates`, `stoppedStates`, `statesAfterDispatch`,
    `statesAfterApproval`, `statesWaitingForDispatch`, `statesNeedingAttention`
    (`packages/domain/src/execution-state-groups.ts`)
  - *Do not use* inline state lists
- **actor** Who did something: an administrator, a workflow run, a system component, setup, a merge,
  a notification or an action start.
  - *Code* `Actor`, `actorSchema`, `parseActor`, `formatActor` (`audit.ts`, `stored-actor.ts`)
  - *Do not use* actor string
- **stored actor** An actor as stored: an actor object, or the actor text written before actors were
  objects.
  - *Code* `storedActor`, `actorText` (`stored-actor.ts`)
- **run attempt** One attempt of a GitHub workflow run: repository ID, run ID and attempt number.
  - *Code* `RunAttempt`, `runAttemptActor`, `runActor` (`audit.ts`)
  - *Do not use* `attempt` alone
- **audit action** The name of an activity log entry, such as `execution.publish`.
  - *Code* `AuditAction`, `auditActions` (`audit.ts`)
  - *Do not use* `release.*`, `promotion.*`
- **approver** What approved an execution: a start (`startApprover`) or a merge (`mergeApprover`).
  - *Code* `ExecutionApprover`, `executionApprovers` (`execution-approvers.ts`)
  - *Do not use* `approvedBy` literals
- **approval request** The actor and source commit of a request to publish an execution that awaits
  approval.
  - *Code* `approvalRequest` (`execution-state-groups.ts`)
- **approval readiness** Whether an execution can publish now, and what it waits for.
  - *Code* `ApprovalReadiness`, `approvalReadinessSchema` (`approval-readiness.ts`)
- **release gate** A check that stops a release: the commit signature, a check, the commit status or
  the package metadata.
  - *Code* `ReleaseGate`, `releaseGate`, `gateLabel` (`release-gates.ts`)
- **gate finding** A typed reason that a release gate stopped a release, such as `checks-failed`.
  - *Code* `GateFinding`, `gateFindings`, `gateFindingText`
  - *Do not use* reason text parsing
- **gate skip** An administrator's choice to release without one gate.
  - *Code* `GateSkip`, `gateSkip`
- **start refusal** A typed reason that a stream cannot start releases.
  - *Code* `StartRefusal`, `startRefusalMessage` (`start-refusal.ts`)
- **workflow input** A dispatch input that Beepboop sets: the execution ID, the operation and the
  title.
  - *Code* `executionIdInput`, `operationInput`, `titleInput` (`workflow-inputs.ts`)
  - *Do not use* raw `beepboop_*` literals
- **GitHub run state** The status and conclusion of the GitHub workflow run of an execution.
  - *Code* `GitHubRunState`, `githubRunKinds`, `githubJobKinds` (`github-run-state.ts`)
- **change** An entry of the change feed for a projected entity.
  - *Code* `Change`, `projectedEntities`, `changesResponse` (`change-feed.ts`)

### Repositories and setup terms

- **repository** A GitHub repository with the Beepboop App installed.
  - *Code* `RepositoryRecord` (`inventory.ts`), `ReadyRepository`, `readiness` (`repository.ts`)
- **repository name** `owner/name`.
  - *Code* `repositoryNamePattern`, `repositoryNameText` (`repository-name.ts`)
- **installation state** Whether the App installation is active, suspended or gone.
  - *Code* `InstallationState`, `Access`, `installationAccess` (`repository.ts`)
- **enrollment** Whether Beepboop tracks a repository.
  - *Code* `Enrollment` (`repository.ts`)
- **inventory** The packages, workflows, channels and diagnostics that discovery found at one
  commit.
  - *Code* `Inventory`, `Snapshot` (`inventory.ts`)
- **setup branch** `automation/setup` for a first setup PR, `automation/setup-update` after that.
  - *Code* `SetupBranch`, `initialSetupBranch`, `updateBranch`, `isSetupBranch`
    (`setup-branches.ts`)
  - *Do not use* `automation/onboarding` (deprecated alias)
- **setup choices** The answers that a setup preview takes.
  - *Code* `setupChoicesSchema`, `setupChoicesReadableCodec`, `setupChoicesInputCodec`
    (`setup-choices-and-requests.ts`)
- **setup plan** The result of a setup preview: file edits, blockers, notes and the release plan.
  - *Code* `SetupPlan`, `setupPlan` (`setup-plan.ts`)

### Credentials and notifications

- **credential alias** The name of a stored credential, such as `npm-token`.
  - *Code* `credentialAlias`, `credentialAliasPattern` (`credential-names.ts`)
  - *Do not use* credential name
- **grant** Permission to use a credential in workflows or copy it to a GitHub secret.
  - *Code* `CredentialGrant`, `WorkflowGrant`, `Grant` (`credential-grants.ts`)
  - *Do not use* access
- **grant delivery** How a grant hands over the value: `runtime`, `repository` secret or
  `environment` secret.
  - *Code* `GrantDelivery`, `grantDeliveries`
- **secret delivery state** Whether copying a credential version to a GitHub secret `succeeded` or
  `failed`.
  - *Code* `SecretDeliveryState`, `secretDeliveryStates`
- **token purpose** Why a workflow asks for an App token, such as `publish-tagged-release`.
  - *Code* `TokenPurpose`, `tokenPurposes`, `publishActionsPurpose` (`workflow-token-purposes.ts`)
- **notification kind** What a notification destination posts to.
  - *Code* `NotificationKind`, `notificationKinds`, `notificationKindLabels`
    (`notification-kinds.ts`)
- **watched package** A registry package whose new versions notify destinations, written
  `registry:name`.
  - *Code* `WatchedPackageReference`, `parseWatchedPackage`, `watchedRegistries`
    (`watched-registries.ts`)

## Release

`packages/release` owns executions, release planning, release sets and release
gate evaluation.

### Execution

- **execution** Beepboop's record of one operation of one stream at one source commit and its state.
  - *Code* `Execution`, `ExecutionIn`, `ExecutionCommonFields` (`domain/execution/types.ts`)
  - *Do not use* `run`, `release run`, `job`
- **execution ID** The ID of an execution.
  - *Code* `ExecutionId`, `executionIdentifier` (`packages/domain/src/execution-id.ts`)
- **execution store** The D1 table of stored executions and the reads that decode them.
  - *Code* `ExecutionStore` (`adapters/d1/execution-store.ts`)
  - *Do not use* raw execution SQL outside the store
- **preparation execution** An execution of the `prepare` operation.
  - *Code* `executionLabel` (`src/server/views/tone.ts`)
  - *Do not use* preparation run
- **release execution** An execution of the `release` operation.
  - *Code* `executionLabel`
  - *Do not use* release run, promotion
- **execution trigger** What created an execution: a plan, a release, an observed run, a backfill, a
  schedule, a release set, a subscription, or a stored key in no known shape (`legacy`).
  - *Code* `ExecutionTrigger`, `executionTriggerKey`, `parseExecutionTrigger`
    (`domain/execution/trigger.ts`)
  - *Do not use* `eventId`
- **transition** A function that returns a new execution in another state.
  - *Code* `inState`, `dispatchingSince`, `cancelledBy`, `supersededBy`, `redispatched`,
    `deferredForRateLimit` (`domain/execution/execution.ts`, `transitions.ts`)
  - *Do not use* mutating an execution
- **supersede** Cancel an older undispatched execution for a newer one of the same stream.
  - *Code* `supersededBy`, `concurrency: supersede-pending`
- **redispatch** Run the workflow of a failed or cancelled release execution again.
  - *Code* `redispatched`, `RedispatchCause`, `RedispatchTarget`, `redispatchCauseText`
- **restart** Start a stopped release of the same version again.
  - *Code* `ReleaseRestart`, `restartedRelease`
- **recovery action** `retry`, `reconcile`, `redispatch`, `redispatch-anyway` or `redispatch-retag`
  for a failed or cancelled execution. The dashboard labels `reconcile` **Sync with GitHub**.
  - *Code* `RecoveryAction`, `recoveryActions` (`packages/domain/src/recovery-actions.ts`),
    `recoveryActionLabels` (`packages/contract/src/views.ts`), request field `recovery`
  - *Do not use* `action` for the request field
- **approval mode** How a publish request treats gates: `immediate`, `queue` or `force`.
  - *Code* `ApprovalMode`, `approvalModes`, `approvalModeOfPublishRequest`
    (`domain/execution/approval-mode.ts`)
  - *Do not use* `force` and `queue` booleans
- **publish** Let an execution that awaits approval continue to its publications.
  - *Code* `admittedToPublish`, audit action `execution.publish`, `beepboop executions publish`
  - *Do not use* `approve`, `promote`
- **publish kind** Whether a paced publication is a `new` package or an `update`.
  - *Code* `PublishKind`, `publishKinds` (`packages/publication/src/domain/publish-kinds.ts`),
    `execution.publishKind`
  - *Do not use* `reservation` (deprecated alias)
- **run title** The title of the GitHub workflow run of an execution.
  - *Code* `runTitle`, `expectedRunTitle`, `titleInput`
- **reported publication** A publication that a workflow run reported for an execution.
  - *Code* `withPublications`, `mergePublications`, `validatePublicationIdentity`

### Planning

- **release plan** The version, packages and file edits of one release of a stream.
  - *Code* `ReleasePlan` (`_tag: 'Release'`), `planRelease`, `planReleaseFiles`
    (`domain/planning/managers.ts`)
  - *Do not use* `adoption`
- **preparation** The work that puts a release plan on the default branch: `Managed` by Beepboop or
  `Delegated` to a workflow.
  - *Code* `Preparation`, `ManagedPreparation`, `DelegatedPreparation`, `PreparationPlan`
  - *Do not use* `plan`, `prepared`, `managed` fields
- **preparation result** The version PR or the direct commit that a preparation produced.
  - *Code* `PreparationResult` (`kind: pull-request` or `commit`), `preparationResultFields`
    (`kind: via-version-pr` or `via-direct-commit`)
- **preparation route** What a preparation goes through: a `workflow`, the `manifests` or version
  `files`.
  - *Code* `PreparationRoute` (`domain/capability.ts`)
- **release capability** What a stream can do: observe releases, release, prepare, or nothing.
  - *Code* `ReleaseCapability`, `releaseCapability`, `capabilitySentence`
- **release beginning** How a release request begins: restart a stopped release, release without
  preparation, or a delegated or managed preparation.
  - *Code* `ReleaseBeginning`, `releaseBeginning` (`domain/planning/release-request.ts`)
- **backfill** Run a configured operation for a release that already published.
  - *Code* trigger `backfill`, `BackfillRefusal`, `beepboop executions backfill`

### Release sets

- **release set** Several groups of packages of one stream that release at one source commit, each
  group with its own version.
  - *Code* `ReleaseSetPlan` (`_tag: 'ReleaseSet'`), `planReleaseSet` (`domain/planning/plan.ts`),
    `compileReleaseSet` (`domain/release-set.ts`)
- **planned group** A group of packages in a release set that shares one version.
  - *Code* `PlannedGroup`, `plannedGroup` (`packages/domain/src/release-set-request.ts`),
    `execution.releaseSet.group`
  - *Do not use* `release group` for a stream
- **planned operation** One operation of a release set, for one group or one package.
  - *Code* `PlannedOperation`, `plannedOperation`, `ReleaseSetMember` (`domain/release-set.ts`)
  - *Do not use* `ReleaseOperation`
- **release set workflow** The Cloudflare Workflow that drives the executions of a release set.
  - *Code* `releaseSetWorkflowId`
  - *Do not use* `release-${id}`

### Gates

- **gate outcome** The state of one release gate on one commit.
  - *Code* `GateOutcome`, `mergedOutcomes` (`domain/gate-evaluation.ts`)
- **commit gate findings** The gate findings of a commit and whether its checks can rerun.
  - *Code* `CommitGates`, `CommitGateFindings`, `commitGateFindings`
- **stopped by gates** An execution that its gate findings stopped.
  - *Code* `stoppedByGateFindings`, `stoppedByGates` (`packages/domain/src/release-gates.ts`)

## Terms with one meaning per context

- **release** The reserved operation that tags, builds and publishes a version.
  - *Owning context* Domain (`releaseOperation`)
- **release** One version of a stream that its executions publish, as the dashboard and
  `beepboop release` show it.
  - *Owning context* Release (`ReleaseHistory`, `ReleaseReference`)
- **GitHub release** A release object on GitHub with a tag, notes and assets.
  - *Owning context* GitHub (`releases.ts`, `release-resources.ts`), Release (`github-release.ts`)
- **release set** Several planned groups of one stream that release at one source commit.
  - *Owning context* Release (`ReleaseSetPlan`)
- **release workflow** The workflow file that runs the `release` operation. Setup names its job
  `release`.
  - *Owning context* Setup (`generatedJobNames`)
- **release set Workflow** The Cloudflare Workflow that drives a release set. Its deployed class
  name is `ReleaseWorkflow`.
  - *Owning context* Application layer (`ReleaseSetWorkflow`,
    `src/server/durable/release-set-workflow.ts`)
- **run** A GitHub workflow run, with a run ID and run attempts.
  - *Owning context* GitHub (`workflow-runs.ts`, `run-state.ts`), Domain (`RunAttempt`)
- **execution** Beepboop's record of one operation of one stream at one source commit.
  - *Owning context* Release (`Execution`)
- **operation** A named workflow of a stream.
  - *Owning context* Domain (`Operation`)
- **downstream manifest** A Homebrew formula or cask, a Scoop manifest or an AUR package that a
  release updates.
  - *Owning context* Domain (`DownstreamManifest`), Publication (`registries/channels.ts`)
- **start origin** Where a release started: `action`, `dashboard` or `cli`.
  - *Owning context* Domain (`StartOrigin`)
- **release cadence** A release cadence that discovery infers for a stream: `stable`, `prerelease`,
  `nightly`, `snapshot`.
  - *Owning context* Discovery (`ReleaseCadence`)
- **dist tag** The npm dist-tag or OCI tag of a publication.
  - *Owning context* Domain (`distTags`), Publication (`Publication.distTag`)
- **group** A planned group of a release set.
  - *Owning context* Release (`PlannedGroup`)
- **group** A command group of the CLI, such as `executions`.
  - *Owning context* CLI (dreamcli `group`)
- **phase** The `version` or `aliases` part of a ref policy. Undecided, see
  [Undecided terms](#undecided-terms).
  - *Owning context* Domain (`RefPolicy.phase`)
- **publication order** The publication order of a discovered release target, a number.
  - *Owning context* Discovery (`Target.order`)
- **required** A binding that must succeed (`binding.required`).
  - *Owning context* Domain (`WorkflowBinding`)
- **required publication** A publication of a package in `mustPublish`.
  - *Owning context* Release (`Publication.required`)
- **needs** The operations that must succeed before a binding runs (`binding.needs`).
  - *Owning context* Domain (`WorkflowBinding`)
- **publication needs** The publications that must finish before a publication (`publicationNeeds`).
  - *Owning context* Domain (`Stream`)
- **bump** A version request, such as `patch` or `prerelease`.
  - *Owning context* Domain (`VersionRequest`)
- **legacy version landing** `pr` or `commit`, the earlier spelling of `versionLands` that
  `prepare.bump` and `--bump` accept.
  - *Owning context* Domain (`LegacyVersionLanding`)
- **secret** A GitHub Actions secret that a grant delivers a credential to. Undecided, see
  [Undecided terms](#undecided-terms).
  - *Owning context* Credentials (`SecretGrant`, `secretName`)
- **credential** A stored value with versions, named by its alias.
  - *Owning context* Credentials
- **token** A GitHub App installation token, a workflow OIDC token, or a CLI session token.
  - *Owning context* GitHub, Auth
- **service key** The key of an Effect service. A package service uses
  `beepboopbot/<package>/<Name>` after the `@beepboopbot/*` package scope, such as
  `beepboopbot/kernel/TransientBackoff`. An app service uses `beepboop/<area>/<Name>`, such as
  `beepboop/automation/ReleaseSetWorkflowLauncher`.
  - *Owning context* Every package, Application layer

## Publication

`packages/publication` publishes packages, verifies them on their registries and
records publications in the ledger.

- **publication** One package version that an execution publishes or reported, with its outcome.
  - *Code* `Publication` (`domain/publication.ts`)
  - *Do not use* artifact
- **required publication** A publication of a package that the stream must publish.
  - *Code* `Publication.required`, `LedgerRecord.required`
- **dist tag** The npm dist-tag or OCI tag that a publication sets.
  - *Code* `Publication.distTag`, `LedgerRecord.distTag`
  - *Do not use* `channel` (deprecated alias)
- **publication ledger** The per-execution record of each paced or claimed publication and its
  attempts.
  - *Code* `Ledger`, `LedgerRecord`, `LedgerStatus`, `LedgerAttempt`, `ledgerSchema` (`ledger.ts`)
- **ledger status** `planned`, `claimed`, `uploaded`, `published`, `reused`, `rate-limited`,
  `failed-retryable` or `failed-permanent`.
  - *Code* `LedgerStatus`
- **claim** A workflow run's hold on one ledger record until its lease ends.
  - *Code* `claim`, `runHolder`, `leaseDuration`
- **publish kind** `new` for the first version of a package, `update` for a later one.
  - *Code* `PublishKind`, `publishKinds` (`domain/publish-kinds.ts`), `publishKindOf`
  - *Do not use* `reservation` (deprecated alias)
- **publish budget** The burst and interval that a registry allows per publish kind.
  - *Code* `publishBudgets`, `reserveSlot`, `deferSlot`, `PublishPacing`, `PublishBudgetClient`
    (`publish-pace.ts`)
- **paced manager** A manager whose publications go through a publish budget. Only `cargo` is paced.
  - *Code* `PacedManager`, `paced`
- **publish slot reservation** A budget slot that a paced publication holds under its ID.
  - *Code* `PublishPacing.reserve`, Durable Object key `reservation:<kind>:<id>`
- **verification** A registry lookup that confirms the name, version, digest and dist tag of a
  publication.
  - *Code* `verifyPublication`, `verifyRegistry`, `VerificationOutcome`, `CheckOutcome`
    (`registries/`)
- **registry adapter** The code that looks up and verifies publications of one manager.
  - *Code* `Manager`, `ManagerRegistry`, `managerRegistry` (`registries/registry.ts`, `builtins.ts`)
- **manifest check** A lookup of the latest version in a downstream manifest.
  - *Code* `checkDownstreamManifest`, `DownstreamManifestOutcome`
- **publish runner** The `actions/publish` program that publishes the selected packages of a release
  workflow.
  - *Code* `publishPackages`, `Runner`, `RunnerFailure` (`runner/publish.ts`)
- **distribution file** A release asset that a downstream manifest or WinGet manifest points at.
  - *Code* `DistributionFile`, `DistributionArtifact`
- **WinGet submission** A pull request to `microsoft/winget-pkgs`: pending, open, merged, closed or
  failed.
  - *Code* `WinGetSubmission`, `winGetSubmissionStates`, `winGetSubmissionSchema`
    (`packages/domain/src/winget-submission.ts`), `parseSubmission` (`winget/submission.ts`)
- **trusted publisher** A registry setting that lets a workflow publish without a stored token.
  - *Code* `TrustedPublisherCheck`, `trustedPublisher` (`setup/crates.ts`)

## Discovery

`packages/discovery` reads a repository at one commit and infers its packages,
workflows and stream proposals.

- **snapshot** The files of a repository at one commit that discovery reads.
  - *Code* `Snapshot` (`packages/domain/src/inventory.ts`)
- **inventory** The packages, workflows, channels and diagnostics that discovery produced.
  - *Code* `Inventory`
- **release graph** The workflows, jobs and step effects of a repository and what they publish.
  - *Code* `domain/release-graph/graph.ts`, `workflows.ts`
- **step effect** What one workflow step does: publish to a destination, create or publish a GitHub
  release, move an alias.
  - *Code* `StepEffect` (`domain/release-graph/workflows.ts`)
- **stream proposal** A stream that discovery suggests, with its trigger, workflows, cadences,
  version group and targets.
  - *Code* `StreamProposal` (`domain/release-graph/graph.ts`)
- **release target** A destination that a stream proposal publishes to, with its packages and
  publication order.
  - *Code* `Target`
- **version group** The packages of a stream proposal that share one version source.
  - *Code* `VersionGroup`
  - *Do not use* `release group`
- **release cadence** A release cadence of a stream proposal: `stable`, `prerelease`, `nightly` or
  `snapshot`.
  - *Code* `ReleaseCadence`, `StreamProposal.cadences`
  - *Do not use* `channel`
- **entry role** What a workflow does in a stream proposal: `entry`, `called`, `recovery`,
  `cadence`, `initiator` or `maintenance`.
  - *Code* `EntryRole`
- **observed destination** A destination that a workflow publishes to and that Beepboop can only
  observe.
  - *Code* `ObservedDestination`
- **Beepboop action role** The Beepboop action that a step uses: `begin`, `prepare`, `report`,
  `publish`, `release`, `start` or `token`.
  - *Code* `actionRole` (`domain/workflow-analysis/beepboop-action.ts`)

## Setup

`packages/setup` turns a discovered repository into setup choices, previews the
setup plan and writes the setup PR. `packages/domain` holds the setup terms
that the contract and the configuration share.

- **setup** Inspecting a repository, proposing its configuration and workflows, and opening a setup
  PR.
  - *Code* `packages/setup`, `beepboop repositories adopt`
  - *Do not use* `onboarding`, `adoption`
- **adopt** The CLI command that runs setup from a terminal. `setup` is its alias.
  - *Code* `adoptCommand`, `adopt` (`packages/cli/src/commands/adopt/index.ts`)
- **setup choices** The answers that a setup preview takes, in the names and values of
  `.github/beepboop.json`.
  - *Code* `setupChoicesSchema`, `setupChoicesReadableCodec`, `setupChoicesInputCodec`
  - *Do not use* `versioning`, `approval`, `start`, `bump`, `required`, `needs`, `triggers`
    (deprecated aliases)
- **inferred choices** The setup choices that setup derives from the repository.
  - *Code* `inferredChoices`, `inferredSetupFromRepository` (`draft.ts`)
- **setup preview** A setup plan for given choices, with nothing written.
  - *Code* `previewSetup`, route `setupPreview`
- **setup apply** Opening or refreshing the setup PR from a reviewed preview.
  - *Code* route `setupApply`
- **setup plan** The file edits, blockers, notes and release plan text of a setup preview.
  - *Code* `SetupPlan` (`packages/domain/src/setup-plan.ts`), `releasePlanMarkdownLines`,
    `actionReleaseOffer`
  - *Do not use* `adoption`, `actionRelease` (deprecated aliases)
- **proposed configuration** The `.github/beepboop.json` that a setup PR writes.
  - *Code* `proposedConfiguration`
- **setup PR** The pull request on a setup branch that writes the configuration and the generated
  workflows.
  - *Code* `pullRequestText`, `PullRequestBranchPolicy`
  - *Do not use* onboarding PR
- **format setup PR** A setup PR that only rewrites `.github/beepboop.json` to the current names.
  - *Code* `setup-proposal-maintenance.ts` (`src/automation`)
- **setup document** The saved setup choices, edits and options of a repository.
  - *Code* `SetupDocumentStore`, `setupDocumentSchema`, D1 table `setup_documents`
  - *Do not use* `onboarding` (table before migration 0034)
- **setup edit** A requested change to a saved setup.
  - *Code* `SetupEdit` (`types.ts`), `PendingSetupEditStore`
- **previously generated setup edits** The file edits of the last setup proposal.
  - *Code* `previouslyGeneratedSetupEdits`
- **setup option** A per-stream choice saved in setup and checked in the setup PR, such as
  `publishWhen` or a binary target.
  - *Code* `SetupOption`, `setupOptionSchema`, `savedSetupOptionsCodec` (`types.ts`)
  - *Do not use* `versioning`, `approval`, `start`, `bump`, `triggers` kinds (deprecated aliases)
- **workflow source** Where a workflow choice comes from: the version PR without a preparation job,
  a job in the release workflow, a generated file or an existing file.
  - *Code* `WorkflowSource` (`editing/workflow-source.ts`)
- **release workflow** The workflow that runs the `release` operation. Setup names its generated job
  `release`.
  - *Code* `generatedJobNames`, `deprecatedGeneratedReleaseJob` (`workflows/generated-job-names.ts`)
  - *Do not use* `publish` job (deprecated alias)
- **action release offer** The release of a GitHub Action that setup offers for a repository with
  `action.yml`.
  - *Code* `actionReleaseOffer`, `actionReleaseWorkflowFile`, `actionAliasesWorkflowFile`
  - *Do not use* `actionRelease` (deprecated alias)
- **legacy version landing** `pr` or `commit`, the earlier spelling of `versionLands`.
  `prepare.bump`, `--bump` and saved setup options accept it.
  - *Code* `LegacyVersionLanding`, `legacyVersionLandings`, `versionLandingOfLegacyBump`
    (`packages/domain/src/setup-terms.ts`)
  - *Do not use* `versionLandingRoute`
- **publishing check** A check that a release workflow can publish: environments, secrets, variables
  and trusted publishers.
  - *Code* `PublishingCheck`, `GitHubActionsSettings`
  - *Do not use* `releases`, `releasing`
- **stream credential requests** The credential grants that a stream asks for at setup preview and
  at the setup PR merge.
  - *Code* `streamCredentialRequests` (`stream-credential-requests.ts`)
- **reconcile setup proposal** Update an open setup PR after discovery ran again.
  - *Code* `reconcileSetupProposalAfterDiscovery`

## Auth

`packages/auth` signs administrators and workflows in.

- **administrator** The GitHub account of `OWNER_ID`, signed in to the dashboard or the CLI.
  - *Code* `administrator` (`admin.ts`), `AdminActor`
- **admin origin** `dashboard` or `cli`, the client an administrator request came from.
  - *Code* `AdminOrigin`, `adminOrigin` (`admin.ts`)
  - *Do not use* `admin channel`
- **dashboard session** The cookies of a signed-in dashboard.
  - *Code* `DashboardSession`, `accessCookie`, `refreshCookie`, `flowCookie` (`http/dashboard.ts`,
    `cookies.ts`)
- **CLI session** A terminal that an administrator approved in the browser, with its bearer token.
  - *Code* `CliSession`, `CliSessionStore`, `cliToken`, `cliBearer` (`cli-sessions.ts`)
- **login flow** The OAuth state and verifier of one sign-in.
  - *Code* `LoginFlow`, `loginFlow` (`ephemeral-documents.ts`)
- **authenticator** An enrolled WebAuthn device. The name is undecided, see
  [Undecided terms](#undecided-terms).
  - *Code* `Authenticators`, `AuthenticatorStore` (`webauthn.ts`, `adapters/d1/authenticators.ts`)
- **security challenge** A WebAuthn challenge to authenticate or to register an authenticator.
  - *Code* `SecurityChallenge`, `securityChallenge` (`ephemeral-documents.ts`)
- **elevation** A short-lived proof from an authenticator that an elevated request needs.
  - *Code* `grantElevation`, `consumeElevation`, `elevationLifetime` (`elevation.ts`)
- **ephemeral document** A short-lived login flow, security challenge, elevation or CLI approval.
  - *Code* `EphemeralDocument`, `EphemeralDocumentKind`, `ephemeralDocuments`,
    `EphemeralDocumentStore`, D1 table `ephemeral_documents`
  - *Do not use* session, `sessions` (table before migration 0035)
- **run identity** The GitHub OIDC claims that identify the owner, repository, workflow ref,
  commit, run and attempt.
  - *Code* `RunIdentity`, `workflowIdentity`, `RunExpectation` (`actions-oidc.ts`)
- **workflow token** A GitHub App token that Beepboop issues to a workflow run for one purpose.
  - *Code* `issueWorkflowToken`, `TokenRequest`, `tokenPermissions`, `IssuablePermission`
    (`workflow-token.ts`)

## Credentials

`packages/credentials` stores credentials and hands them to workflows.

- **credential** A stored value with versions, named by its credential alias. The name is undecided,
  see [Undecided terms](#undecided-terms).
  - *Code* `CredentialStore`, `CredentialVersion`, `ActiveCredential` (`adapters/d1/credentials.ts`)
- **vault** The service that seals, reveals, grants and delivers credentials.
  - *Code* `Vault`, `CredentialStores` (`vault.ts`)
- **vault keyring** The parsed `VAULT_KEYS` and `VAULT_ACTIVE_KEY`.
  - *Code* `VaultKeyring`, `parseVaultKeyring`, `VaultKeyringProblem` (`vault-keyring.ts`)
- **sealed value** A credential value encrypted under one vault key.
  - *Code* `SealedValue`, `Cipher` (`cipher.ts`), `webCryptoCipher`
- **credential policy** The recorded expiry, description, allowed IP ranges and registry
  permissions of one credential version.
  - *Code* `CredentialPolicy` (`credential-policy.ts`)
- **credential rename** Moving stored versions and alias grants to an unused alias. Registry
  grants remain attached to their permissions. References in workflow inputs and repository
  configuration need to use the new alias.
  - *Code* `CredentialStore.rename`, `credentialsRename`
- **registry request** The ecosystem, access level and single package or npm organization a
  workflow explicitly asks for.
  - *Code* `CredentialRequest` (`credential-policy.ts`)
- **registry permission** An access level for a package, npm package scope or npm organization.
  A first-publication grant can permit every package in the ecosystem.
  - *Code* `RegistryPermission`, `permits`, `withinPermissions` (`credential-policy.ts`)
- **registry grant** Permission for a workflow in one repository to receive a token by registry
  permission. Beepboop chooses an unexpired credential whose whole policy is covered by the
  applicable registry grants.
  - *Code* `RegistryGrant`, `RegistryGrantTarget` (`credential-grants.ts`), `selectCredential`
- **grant** Permission to use a credential in workflows or copy it to a GitHub secret.
  - *Code* `CredentialGrant` (`packages/domain/src/credential-grants.ts`), `GrantStore`
  - *Do not use* access
- **workflow grant** A grant for one repository or, for runtime delivery of general credentials,
  every current and future repository under an owner. It is independent of release configuration.
  - *Code* `WorkflowGrant`, `WorkflowGrantTarget` (`credential-grants.ts`)
- **release grant** A grant for a configured operation of a release stream.
  - *Code* `Grant`, `GrantSelection` (`credential-grants.ts`)
- **runtime delivery** A workflow job reads a granted credential using its GitHub OIDC identity.
  A workflow grant can restrict delivery by workflow file, Git ref and job environment.
  - *Code* `WorkflowRuntimeGrant`, `RuntimeGrant`, `CredentialReader`
- **secret delivery** A copy of a credential version to a repository or environment secret on
  GitHub.
  - *Code* `WorkflowSecretGrant`, `SecretGrant`, `SecretDelivery`, `SecretDeliveryStore`, `SecretWriter`,
    `deliverCredentialSecrets`
- **triage** The action that uses the `TYPESAFE_API_KEY` credential to triage issues and pull requests.
  - *Code* `actions/triage`, `writeTriage` (`client.ts`)

## Notifications

`packages/notifications` watches packages and posts new versions to destinations.

- **notification destination** A Slack or HTTPS webhook that receives notifications.
  - *Code* `NotificationDestination`, `NotificationDestinationStore` (`notification.ts`)
- **notification subscription** A destination's choice to receive the versions of one watched
  package.
  - *Code* `NotificationSubscription`, `matchesSubscription` (`subscriptions.ts`)
- **watched package** A registry package whose new versions Beepboop polls.
  - *Code* `WatchedPackage`, `WatchedPackageStore`, `watchedPackages`, `pollPackages`
- **notification delivery** One message to one destination: `pending`, `delivered` or `failed`.
  - *Code* `NotificationDelivery`, `DeliveryState`, `deliveryStates`, `DeliveryRecord`
- **delivery decision** Whether a delivery retries after a delay or settles.
  - *Code* `DeliveryDecision`, `deliveryDecision`, `notificationRetryDelaySeconds`
- **delivery problem** A typed reason that a delivery failed, such as `http-status`.
  - *Code* `DeliveryProblem` (`packages/domain/src/notification-delivery-payloads.ts`)
  - *Do not use* error text
- **notification queue** The Cloudflare Queue that carries one message per delivery.
  - *Code* `NotificationQueue`, `NotificationDeliveryMessage`

## GitHub

`packages/github` is the GitHub adapter: REST resources, the App, webhooks and
raw file reads.

- **workflow run** A GitHub Actions run of one workflow file, with a run ID and attempts.
  - *Code* `GitHubWorkflowRun`, `workflowRunSchema` (`resources.ts`), `workflow-run-resources.ts`
  - *Do not use* run for an execution
- **run status, run conclusion** The GitHub status and conclusion of a workflow run.
  - *Code* `GitHubRunStatus`, `GitHubRunConclusion` (`run-values.ts`), `classifyRun`
    (`run-state.ts`)
- **GitHub release** A GitHub release with a tag, notes and assets.
  - *Code* `GitHubRelease`, `releaseSchema`, `release-resources.ts`, `releaseNotes`
  - *Do not use* release for the operation
- **git ref** A branch or tag ref.
  - *Code* `GitRef`, `GitRefNamespace`, `readGitRef` (`git-ref-resources.ts`)
- **webhook event** A GitHub event that the App receives and Beepboop handles.
  - *Code* `RepositoryWebhookEvent`, `InstallationWebhookEvent`, `githubReleaseEvent`,
    `githubWorkflowRunEvent` (`webhooks.ts`)
- **inbox event** A handled webhook event queued for a repository.
  - *Code* `InboxEvent`, `inboxEvent`, `repositoryInboxEvent`
- **GitHub App** The Beepboop App with its key, installations and installation tokens.
  - *Code* `GitHubApp`, `GitHubAppKey`, `makeGitHubApp`, `missingInstallationPermissions` (`app.ts`)
- **bot identity** The App bot's login, name and email for commits and tags.
  - *Code* `BotIdentity`, `botIdentityOf`, `parseBotIdentity` (`bot-identity.ts`)
  - *Do not use* `gitId`
- **co-author** The `OWNER_ID` account named as co-author of a commit after an administrator action.
  - *Code* `GitHubAccount`, `coAuthorTrailer` (`co-author.ts`)
- **repository reference** A GitHub repository URL parsed into its owner and name.
  - *Code* `RepositoryReference`, `repositoryReference`, `repositoryName`
    (`repository-reference.ts`)
- **tag signer** The key that signs annotated tags.
  - *Code* `TagSigner`, `Signer`, `bindingSigner` (`signing.ts`)

## Actions

`packages/actions` holds the GitHub Actions client and the Beepboop actions.

- **action mode** What one call of the Actions client does: `start`, `begin`, `prepared`, `report`,
  `credentials`, `triage`, `refs-plan`, `publish-release` or `token`.
  - *Code* `Mode`, `modes`, `modeRoutes`, `parseMode` (`protocol.ts`)
- **begin** The step that binds a workflow run to its execution and returns its context.
  - *Code* mode `begin`, `actions/begin`
- **start** The step that starts a release from a workflow.
  - *Code* mode `start`, `actions/start`
  - *Do not use* `actions/release` (deprecated alias)
- **report** The step that reports the publications of a release workflow.
  - *Code* mode `report`, `actions/report`
- **publish-release** The step that publishes the GitHub release of a release execution.
  - *Code* mode `publish-release`, route `workflowPublishRelease`
  - *Do not use* `/api/workflow/release` (deprecated alias)
- **publish refs** An authenticated request for the service to plan, update and verify release refs.
  - *Code* `RefPublication` (`ref-publication.ts`), mode `refs-plan`
- **registry authentication** The credentials supplied to a registry command. `actions/publish`
  resolves a write token separately for each claimed npm package or crate. `actions/credentials`
  returns an `auth` environment for other commands using the bound execution's targets, a uniquely
  matched publishing workflow, or matching standalone registry grants. The `publisher` input
  chooses the variables for a specific tool.
  - *Code* `publicationEnvironment` (`publish.ts`), `credentialInputs` (`protocol.ts`), `registryVariables` (`publisher-auth.ts`)
- **credential env** The map from environment variables to credential aliases for `actions/publish`.
  - *Code* `credentialEnvironmentInput` (`publish.ts`)
  - *Do not use* `credentials` input (deprecated alias)
- **git identity** The App bot identity output of `actions/token`.
  - *Code* output `git-identity`
  - *Do not use* `gitId` (deprecated alias)
- **pull request change** Whether `actions/pull-request` created, updated or left a pull request.
  - *Code* `PullRequestChange`, output `pull-request-change`
  - *Do not use* `pull-request-operation` (deprecated alias)
- **asset manifest** The file that lists release assets and their labels for
  `actions/upload-release-assets`.
  - *Code* `AssetManifestEntry`, `parseAssetManifest`, `assetManifestFormats` (`asset-manifest.ts`)
  - *Do not use* `displayname` (deprecated alias)

## Contract

`packages/contract` is the HTTP API between the Worker, the CLI, the dashboard
and the Actions client. It imports only `@/domain` and `@/kernel`.

- **route** One API endpoint with its method, path, auth, request and response schemas.
  - *Code* `Route`, `routes` (`routes.ts`)
  - *Do not use* a path literal
- **deprecated path** An earlier path of a route that still answers and logs `route.deprecated`.
  - *Code* `Route.deprecatedPath`
- **auth level** `admin`, `elevated`, `workflow` or `workflow-token`.
  - *Code* `Auth`
- **execution view** The execution fields that leave the API.
  - *Code* `ExecutionView`, `executionView`, `ExecutionPublicationView` (`views.ts`)
  - *Do not use* `run`
- **workflow begin view** The execution view plus the configuration warnings and publication URLs
  that `begin` returns.
  - *Code* `workflowBeginView`
- **workflow choice** A stream operation with its workflow file, ref and credential aliases.
  - *Code* `WorkflowChoice`, `RepositoryWorkflowChoices` (`workflow-choices.ts`)
- **tone** The badge colour of a state: `ok`, `active`, `waiting`, `warn`, `error` or `neutral`.
  - *Code* `Tone`, `Status` (`views.ts`)
- **client call** A typed request through a route.
  - *Code* `send` (`client.ts`)

## Persistence

`packages/persistence` stores documents in D1 and in Durable Object storage and
rewrites stored names when they load.

- **database** The D1 binding with typed statements.
  - *Code* `Database` (`d1/database.ts`)
- **document row** A D1 row that holds a JSON document.
  - *Code* `rowDocument`, `parsedDocumentRow` (`d1/document-row.ts`), `DocumentTable`
- **projection** The D1 columns that index the documents of the coordinator.
  - *Code* `ProjectionStore` (`d1/projection.ts`), `rebuildProjection`, `RebuildScope`
- **change log** The D1 change feed of projected entities.
  - *Code* `ChangeLog` (`d1/changes.ts`), table `changes`
- **audit store** The D1 activity log.
  - *Code* `AuditStore` (`d1/audit.ts`), table `audit`
- **gate skip store** The stored gate skips of each stream.
  - *Code* `GateSkipStore` (`d1/gate-skips.ts`), table `gate_skips`
- **setup document store** The saved setup documents.
  - *Code* `SetupDocumentStore` (`d1/setup-documents.ts`), table `setup_documents`
  - *Do not use* `onboarding`
- **durable storage** The Durable Object storage of the coordinator with typed keys.
  - *Code* `DurableStorage` (`durable/storage.ts`), `durable/keyspace.ts`
- **journal** The coordinator's record of writes that the projection still has to apply.
  - *Code* `Journal`, `ProjectionSink` (`durable/journal.ts`)
- **stored-name codec** A codec that reads a stored document with earlier names under the current
  names.
  - *Code* `codecs/release-stage-name.ts`, `codecs/dist-tag.ts`, `codecs/pypi-purl.ts`,
    `durable/publish-kind.ts`
- **migration** A numbered D1 SQL file.
  - *Code* `packages/persistence/migrations/*.sql`

## Application layer

`src/server` and `src/automation` wire the contexts into the Worker: handlers,
the coordinator Durable Object, the release set Workflow, queues and the
scheduled sweep.

- **coordinator** The Durable Object of one repository that owns its executions, ledgers and release
  sets.
  - *Code* `AutomationCoordinator` (`src/server/durable/automation-coordinator.ts`),
    `CoordinatorClient`
- **automation service** The application service that the handlers and the coordinator call.
  - *Code* `Automation`, `AutomationService` (`src/automation/service.ts`)
- **dispatcher** The service that dispatches ready executions to their workflows.
  - *Code* `Dispatcher` (`dispatcher.ts`)
- **reconciler** The service that compares executions with their GitHub workflow runs.
  - *Code* `Reconciler` (`reconciler.ts`), `ReconcileStep` (`approval-gate.ts`)
- **approval gate** The service that admits an execution that awaits approval to publish.
  - *Code* `ApprovalGate` (`approval-gate.ts`), `ApprovalMode`
- **execution control** The service that cancels and recovers executions.
  - *Code* `ExecutionControl` (`execution-control.ts`), `RecoveryAction`
- **run observation** The service that follows observed GitHub workflow runs.
  - *Code* `RunObservation` (`run-observation.ts`)
- **run callbacks** The service that answers `begin`, `report` and `prepared` from workflow runs.
  - *Code* `RunCallbacks` (`run-callbacks.ts`)
- **ref publication** The service that plans and completes version and alias tags.
  - *Code* `RefPublication` (`ref-publication.ts`)
- **release event outbox** The queue of release events that subscriptions and notifications receive.
  - *Code* `ReleaseEventOutbox`, `ReleaseEventSink` (`release-event-outbox.ts`), `ReleaseEventStore`
- **inbox** The queue of webhook events of one repository.
  - *Code* `Inbox`, `InboxRouter` (`inbox.ts`), `InboxQueue`
- **release set Workflow** The Cloudflare Workflow that drives one release set.
  - *Code* `ReleaseSetWorkflow` (`src/server/durable/release-set-workflow.ts`),
    `ReleaseSetWorkflowLauncher`, `driveRelease`
  - *Do not use* `ReleaseWorkflow` outside the wrangler class name
- **setup proposal maintenance** The service that opens and refreshes setup PRs after discovery.
  - *Code* `setup-proposal-maintenance.ts`, `setup-proposal-pull-requests.ts`
- **scheduled sweep** The cron entry that runs schedules and periodic checks.
  - *Code* `ScheduledSweep` (`src/server/scheduled/sweep.ts`)
- **endpoint** A handler bound to a route.
  - *Code* `src/server/endpoint.ts`, `src/server/router.ts`, `src/server/handlers/*`
- **view** Dashboard data that the server derives from domain values.
  - *Code* `src/server/views/*`, `executionCard`, `executionLabel`

## CLI

`packages/cli` is the `beepboop` command.

- **`beepboop release`** Start a release of a stream: bump, prepare, publish and follow it.
  - *Code* `packages/cli/src/commands/release/index.ts`
- **`beepboop releases`** Plan, prepare and start releases and release sets from reviewed plans.
  - *Code* `releases` (`commands/releases.ts`), `start-set`, `plan-set`, `prepare-set`
  - *Do not use* `releases start` (deprecated alias)
- **`beepboop executions`** List, publish, cancel, recover and backfill executions, and answer gate
  checks.
  - *Code* `executions` (`commands/executions.ts`)
  - *Do not use* `beepboop runs`, `executions approve`
- **`beepboop repositories adopt`** Run setup for a repository.
  - *Code* `adopt` (`commands/adopt/index.ts`), alias `setup`
- **`beepboop credentials`** Store and rename credentials and create, list and revoke grants.
  - *Code* `credentials` (`commands/secrets.ts`)
- **`beepboop tags`** Create missing package tags of released versions.
  - *Code* `tags` (`commands/tags.ts`)
- **`beepboop auth`** Sign the CLI in and out.
  - *Code* `auth` (`commands/auth.ts`)
- **follow** Poll a release and show its builds, publications and uploads as progress bars.
  - *Code* `render/follow.ts`
- **stream flag** `--stream`, decoded as a stream name.
  - *Code* `streamNameFlag` (`stream-flag.ts`)
- **security key** The FIDO2 device that the CLI asks to touch for an elevated request. The name is
  undecided, see [Undecided terms](#undecided-terms).
  - *Code* `fido2/`

## Dashboard

`src/components`, `src/layouts`, `src/pages` and `src/ui` render the dashboard.

- **section** One dashboard page: Overview, Repositories, Packages, Notifications, Prepare a
  release, Executions, WinGet, Credentials, Activity, Authenticators. The Prepare a release page has
  the section id `releases`.
  - *Code* `sections`, `sectionPages` (`src/server/sections.ts`)
  - *Do not use* Release runs, section id `prepare`
- **execution card** The card of one execution on the Executions page.
  - *Code* `ExecutionCard.astro`, `executionCard`
  - *Do not use* run card
- **release summary** The executions and publications of one release.
  - *Code* `ReleaseSummary.astro`, `Executions.astro`
- **Publish** The button that publishes an execution that awaits approval. **Publish now anyway**
  skips waiting on checks.
  - *Code* `src/ui/browser/app.ts`
  - *Do not use* Approve, Release now
- **recover form** The form that runs a recovery action.
  - *Code* `RecoverForm.astro`
- **Credentials page** The page of stored credentials and their grants, at `/secrets`.
  - *Code* section `secrets`, `Secrets.astro`
- **Authenticators page** The page of enrolled authenticators, at `/security`.
  - *Code* section `security`, `Security.astro`
- **activity** The activity log of audit actions.
  - *Code* `Activity.astro`, `src/server/views/activity.ts`

## Deprecated aliases

These names still load or answer and warn. New code, copy and docs use the
current name.

- **Deprecated name** Current name
  - *Code* Where
- **`streams.<s>.promote`** `streams.<s>.release`
  - *Code* configuration (`configuration/schema.ts`, `configuration/names.ts`)
- **`streams.<s>.workflows.release` (observed)** `streams.<s>.workflows.observe-release`
  - *Code* configuration
- **`versioning`: `workspace`, `independent`** `versionScope`: `one-for-stream`, `per-package`
  - *Code* configuration, setup choices, `--versioning` flag
- **`start`** `startFrom`
  - *Code* configuration, setup choices, `--start` flag
- **`required`** `mustPublish`
  - *Code* configuration, setup choices, `--required` flag
- **stream `needs`** `publicationNeeds`
  - *Code* configuration, setup choices, `--needs` flag
- **`channels`** `distTags`
  - *Code* configuration
- **publication `channel`** `distTag`
  - *Code* `/api/workflow/report`, publication ledger
- **`prepare.bump`: `pr`, `commit`** `prepare.versionLands`: `via-version-pr`, `via-direct-commit`
  - *Code* configuration, setup choices
- **`prepare.version`** none
  - *Code* configuration
- **`release.approval`: `required`, `merge`, `push`** `release.publishWhen`: `approved-in-beepboop`,
  `version-pr-merged`, `version-commit-pushed`
  - *Code* configuration, setup choices, `--approval` flag
- **`setup.triggers`: `review`, `dispatchOnly`, `preserve`** `setup.existingTriggers`:
  `keep-and-report`, `replace-with-dispatch`, `keep-and-block-conflicts`
  - *Code* configuration, setup choices
- **setup option kinds `versioning`, `approval`, `start`, `bump`, `triggers`** `versionScope`,
  `publishWhen`, `startFrom`, `versionLands`, `existingTriggers`
  - *Code* saved setup documents, setup PR body markers
- **`actionRelease`, `adoption` in a setup plan** `actionReleaseOffer`, `releasePlanMarkdownLines`
  - *Code* `--setup-plan` files
- **`reservation`** `publishKind`
  - *Code* stored executions and ledger records
- **`automation/onboarding`** `automation/setup`
  - *Code* setup branch of an open setup PR
- **`publish` release job** `release` job
  - *Code* shared workflows
- **`--bump`** `--version-lands`
  - *Code* CLI
- **`--releaseVersion`, `--sourceSha`, `--planId`, `--secretName`** `--release-version`,
  `--source-sha`, `--plan-id`, `--secret-name`
  - *Code* CLI
- **`beepboop releases start`** `beepboop releases start-set`
  - *Code* CLI
- **`--release-triggers`, `--prepare-triggers`** `--release-existing-triggers`,
  `--prepare-existing-triggers`
  - *Code* CLI
- **`--prepare-tag-prefix`, `--prepare-binaries`** `--release-tag-prefix`, `--binary` and `--target`
  - *Code* CLI
- **`kjanat/beepboop/actions/release`** `kjanat/beepboop/actions/start`
  - *Code* Actions
- **`gitId` output** `git-identity`
  - *Code* `actions/token`
- **`credentials` input** `credential-env`
  - *Code* `actions/publish`
- **`pull-request-operation` output** `pull-request-change`
  - *Code* `actions/pull-request`
- **`displayname` manifest field** `label`
  - *Code* `actions/upload-release-assets`
- **`POST /api/workflow/release`** `POST /api/workflow/publish-release`
  - *Code* API
- **`POST /api/releases/update-references`** `POST /api/hooks/update`
  - *Code* API
- **`identity` token request field** `includeBotIdentity`
  - *Code* `/api/workflow/token`
- **`pkg:generic/pypi/<name>`** `pkg:pypi/<name>`
  - *Code* package references

## Undecided terms

These three questions are open. Code, copy and docs do not agree on them yet.
Until a decision lands, use the existing name in each context.

### Credential, secret and authenticator

Status: undecided.

The code uses these names today:

- The dashboard, the API and the activity log call a stored value a credential
  (`credentialAlias`, `routes.credentials*`, `credential.reveal`) and an
  enrolled WebAuthn device an authenticator (`Authenticators`,
  `/api/authenticators/*`).
- The CLI calls a stored value a credential (`beepboop credentials`) and the
  device a security key (`packages/cli/src/fido2/`).
- A GitHub Actions secret that a grant writes is a secret (`SecretGrant`,
  `secretName`, `SecretDelivery`).
- The dashboard section ids are `secrets` and `security`
  (`src/server/sections.ts:9,11`).

Options:

1. Credential for the stored value, secret only for a GitHub Actions secret,
   authenticator for the device, in the CLI too.
2. Credential everywhere and authenticator in the dashboard and the API, with
   security key in the CLI, as the code has them now.
3. Secret for the stored value everywhere, and security key for the device.

### `refs.phase`

Status: undecided.

`refs.phase` is a configuration key with the values `version` and `aliases`
(`packages/domain/src/refs.ts:12`, `packages/domain/src/configuration/schema.ts:220`,
`presets/github-action.json:13,29`).

Options:

1. Use `phase` as the ref policy term.
2. Rename the configuration key, such as `refs.kind` or `refs.scope`, and read
   `phase` as a deprecated alias that warns.

### Operations that a subscription may start

Status: undecided.

A subscription's `operation` decodes as an `Operation` and must be in
`operations(stream)` (`packages/domain/src/configuration/schema.ts:439,609`), so
it can name `prepare`, `release` or a configured operation. The
`beepboop-config` skill says it must name an entry in `workflows`
(`.claude/skills/beepboop-config/SKILL.md:199-201`).

Options:

1. A subscription may start `prepare`, `release` or a configured operation, as
   the code allows now.
2. A subscription may start `prepare` or a configured operation, but not
   `release`.
3. A subscription may start only a configured operation.
