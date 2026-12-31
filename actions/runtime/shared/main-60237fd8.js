// @bun
import { ArraySchema, Boolean as Boolean$1, Finite, Int, IpNetworkFromString, Literal, Literals, Never, NonEmptyString, NullOr, Record, Reference, String as String$1, Struct, TaggedError$1 as TaggedError, UndefinedOr, Union, Unknown, acquireRelease, acquireUseRelease, all, attemptWith, awaitWith, brand, decodeTo, decodeUnknownResult, ensuring, errorMessage, exponential, failWith, findAll, flatMap, fnUntraced, fromPromise, fromResult, gen, gen$1, hasDies, hasInterruptsOnly, identifierPattern, ignore, inGitHubActions, interruptible, is, isFailReason, isGreaterThan, isGreaterThanOrEqualTo, isInt, isLessThanOrEqualTo, isMaxLength, isMinLength, isStartingWith, isSuccess as isSuccess$1, isSuccess$1 as isSuccess, looseStruct, makeFilter, map, mapError, mapped, matchesPattern, mutableArray, mutableRecord, mutableStruct, numberFromInput, omit, optional, orElseSucceed, passthroughSupertype, pretty, re2, refined, rejectWith, retry, runPromiseExit, safeDecode, sha256HexPattern, spaced, split, streamNameSchema, strictStruct, succeed, succeed$2 as succeed$1, sync, timeout, toEncoded, toType, transform, tryPromise, try_, upTo, void_, withDecodingDefault, withValidation } from "./host-environment-fc8e96b4.js";
import { array, countSchema, decode, record, shaSchema, stringsSchema, text, textSchema } from "./schema-result-119c92d3.js";
import { invalidRepositoryPathPattern, repositoryRelativePath } from "./relative-path-a237ec16.js";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
// packages/domain/src/approval-readiness.ts
const approvalCheck = mutableStruct({
	message: String$1,
	runId: optional(countSchema),
	checkName: optional(String$1),
	checkSource: optional(textSchema)
});
const approvalReadinessFields = {
	stale: optional(Literal(true)),
	pending: mutableArray(approvalCheck),
	failed: mutableArray(approvalCheck),
	blocked: mutableArray(String$1)
};
strictStruct(approvalReadinessFields);
// packages/domain/src/repository-name.ts
const repositoryNameText = String.raw`[\w.-]+\/[\w.-]+`;
const repositoryNamePattern = new RegExp(`^${repositoryNameText}$`);
function validRepository(repository) {
	return repositoryNamePattern.test(repository) && repository.split("/").every((part) => part !== "." && part !== "..");
}
function repositoryNameParts(fullName) {
	if (!validRepository(fullName)) return void 0;
	const [owner, repository] = fullName.split("/");
	return owner && repository ? {
		owner,
		repository
	} : void 0;
}
// packages/domain/src/audit.ts
const systemComponents = ["beepboop", "winget"];
const actorSchema = Union([
	mutableStruct({
		kind: Literal("admin"),
		subject: String$1
	}),
	mutableStruct({
		kind: Literal("run"),
		runId: Finite,
		repositoryId: Finite,
		runAttempt: Finite
	}),
	mutableStruct({
		kind: Literal("run"),
		runId: Finite,
		repositoryId: optional(Never),
		runAttempt: optional(Never)
	}),
	mutableStruct({
		kind: Literal("system"),
		component: Literals(systemComponents)
	}),
	mutableStruct({
		kind: Literal("setup"),
		execution: String$1
	}),
	mutableStruct({ kind: Literal("setup-publishing") }),
	mutableStruct({
		kind: Literal("merge"),
		login: String$1
	}),
	mutableStruct({
		kind: Literal("notification"),
		destination: String$1
	}),
	mutableStruct({
		kind: Literal("action-start"),
		repository: String$1,
		runId: Finite
	})
]);
const setupPublishingActor = "beepboop:setup-publishing";
function identifier$2(digits) {
	const value = Number(digits);
	return digits !== void 0 && Number.isSafeInteger(value) ? value : void 0;
}
function parseRun(value) {
	const run = re2(/^run:(?:([1-9][0-9]*):)?([1-9][0-9]*)(?::([1-9][0-9]*))?$/).exec(value);
	const runId = identifier$2(run?.[2]);
	if (runId === void 0) return void 0;
	if (run?.[1] === void 0 && run?.[3] === void 0) return {
		kind: "run",
		runId
	};
	const repositoryId = identifier$2(run?.[1]);
	const runAttempt = identifier$2(run?.[3]);
	return repositoryId === void 0 || runAttempt === void 0 ? void 0 : {
		kind: "run",
		runId,
		repositoryId,
		runAttempt
	};
}
const actionStartPattern = re2(`^github-actions:(${repositoryNameText})#([1-9][0-9]*)$`);
function parseActionStart(value) {
	const start = actionStartPattern.exec(value);
	const runId = identifier$2(start?.[2]);
	return start?.[1] === void 0 || runId === void 0 ? void 0 : {
		kind: "action-start",
		repository: start[1],
		runId
	};
}
function parseActor(value) {
	const run = parseRun(value) ?? parseActionStart(value);
	if (run) return run;
	const setup = re2(/^setup:(.+)$/).exec(value)?.[1];
	if (setup) return {
		kind: "setup",
		execution: setup
	};
	if (value === setupPublishingActor) return { kind: "setup-publishing" };
	const login = re2(/^merge:([A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\[bot\])?)$/).exec(value)?.[1];
	if (login) return {
		kind: "merge",
		login
	};
	const destination = re2(/^notify:(.+)$/).exec(value)?.[1];
	if (destination) return {
		kind: "notification",
		destination
	};
	const component = systemComponents.find((name) => name === value);
	return component ? {
		kind: "system",
		component
	} : {
		kind: "admin",
		subject: value
	};
}
function formatActor(actor) {
	switch (actor.kind) {
		case "admin": return actor.subject;
		case "run": return actor.repositoryId === void 0 ? `run:${actor.runId}` : `run:${actor.repositoryId}:${actor.runId}:${actor.runAttempt}`;
		case "system": return actor.component;
		case "setup": return `setup:${actor.execution}`;
		case "setup-publishing": return setupPublishingActor;
		case "merge": return `merge:${actor.login}`;
		case "notification": return `notify:${actor.destination}`;
		case "action-start": return `github-actions:${actor.repository}#${actor.runId}`;
	}
}
// packages/domain/src/catalog.ts
const managerNames = [
	"pre-commit",
	"cargo",
	"npm",
	"jsr",
	"pypi",
	"nuget",
	"github-release",
	"oci",
	"goreleaser",
	"go",
	"vscode",
	"manifest",
	"workflow"
];
const workflowFilePattern = /^[\w-][\w.-]*\.ya?ml$/;
const jobKeyPattern = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const tagPrefixPattern = /^(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]*$/;
function validTagPrefix(value) {
	return tagPrefixPattern.test(value) && !value.includes("..");
}
/** Ref patterns are deliberately limited to one trailing wildcard. */
const refPattern = /^(?:refs\/(?:heads|tags)\/)?[A-Za-z0-9][A-Za-z0-9._/-]*\*?$/;
function validRef(value) {
	return refPattern.test(value) && !value.includes("..") && !value.includes("//");
}
const reportableManagerNames = managerNames.filter((name) => name !== "pre-commit");
const managerDestinationIds = [
	"npm",
	"crates-io",
	"jsr",
	"pypi",
	"nuget",
	"go-proxy",
	"github-release",
	"oci",
	"vscode-marketplace",
	"open-vsx"
];
const downstreamManifestDestinationIds = [
	"homebrew",
	"scoop",
	"aur"
];
const registryDestinationIds = [...managerDestinationIds, ...downstreamManifestDestinationIds];
const manifestDestinationIds = ["winget"];
[...registryDestinationIds, ...manifestDestinationIds];
const destinationLabels = {
	npm: "npm",
	"crates-io": "crates.io",
	jsr: "JSR",
	pypi: "PyPI",
	nuget: "NuGet",
	"go-proxy": "Go module proxy",
	"github-release": "GitHub release",
	oci: "Container registry",
	"vscode-marketplace": "Visual Studio Marketplace",
	"open-vsx": "Open VSX",
	homebrew: "Homebrew",
	scoop: "Scoop",
	aur: "AUR",
	winget: "WinGet"
};
const goreleaserConfig = re2(/^(?:\.config\/)?\.?goreleaser[^/]*\.ya?ml$/);
const hookConfig = re2(/(?:^|\/)\.pre-commit-config\.ya?ml$/);
const packageJson = re2(/(?:^|\/)package\.json$/);
const jsrManifest = re2(/(?:^|\/)(?:jsr|deno)\.jsonc?$/);
const jsrPackageNamePattern = re2(/^@[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/);
const npmPackageNamePattern = re2(/^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/);
const npmTargets = re2(/(?:^|\/)(?:targets?|platforms|build-matrix)\.json$/);
const managerCatalog = {
	"pre-commit": {
		manifests: [hookConfig],
		markers: [],
		lockfiles: [],
		purlType: void 0,
		destinations: void 0,
		versionPolicy: "free",
		verifiable: false
	},
	cargo: {
		manifests: [re2(/(?:^|\/)Cargo\.toml$/)],
		markers: [],
		lockfiles: ["Cargo.lock"],
		purlType: "cargo",
		destinations: {
			primary: "crates-io",
			secondary: []
		},
		versionPolicy: "equals-execution",
		verifiable: true
	},
	npm: {
		manifests: [packageJson, npmTargets],
		markers: [],
		lockfiles: [
			"package-lock.json",
			"bun.lock",
			"pnpm-lock.yaml",
			"yarn.lock"
		],
		purlType: "npm",
		destinations: {
			primary: "npm",
			secondary: []
		},
		versionPolicy: "equals-execution",
		verifiable: true
	},
	jsr: {
		manifests: [jsrManifest],
		markers: [],
		lockfiles: [],
		purlType: "jsr",
		destinations: {
			primary: "jsr",
			secondary: []
		},
		versionPolicy: "equals-execution",
		verifiable: true
	},
	pypi: {
		manifests: [re2(/(?:^|\/)pyproject\.toml$/)],
		markers: [],
		lockfiles: ["uv.lock"],
		purlType: "pypi",
		destinations: {
			primary: "pypi",
			secondary: []
		},
		versionPolicy: "equals-execution",
		verifiable: true
	},
	nuget: {
		manifests: [re2(/\.(?:csproj|fsproj|vbproj|props|targets)$/)],
		markers: [],
		lockfiles: [],
		purlType: "nuget",
		destinations: {
			primary: "nuget",
			secondary: []
		},
		versionPolicy: "equals-execution",
		verifiable: true
	},
	"github-release": {
		manifests: [],
		markers: [],
		lockfiles: [],
		purlType: "github",
		destinations: {
			primary: "github-release",
			secondary: []
		},
		versionPolicy: "free",
		verifiable: false
	},
	oci: {
		manifests: [],
		markers: [],
		lockfiles: [],
		purlType: void 0,
		destinations: {
			primary: "oci",
			secondary: []
		},
		versionPolicy: "free",
		verifiable: true
	},
	goreleaser: {
		manifests: [goreleaserConfig],
		markers: [],
		lockfiles: [],
		purlType: "github",
		destinations: {
			primary: "github-release",
			secondary: []
		},
		versionPolicy: "free",
		verifiable: true
	},
	go: {
		manifests: [re2(/(?:^|\/)go\.mod$/)],
		markers: [],
		lockfiles: [],
		purlType: "golang",
		destinations: {
			primary: "go-proxy",
			secondary: []
		},
		versionPolicy: "free",
		verifiable: true
	},
	vscode: {
		manifests: [packageJson],
		markers: [],
		lockfiles: [],
		purlType: "vscode-extension",
		destinations: {
			primary: "vscode-marketplace",
			secondary: ["open-vsx"]
		},
		versionPolicy: "equals-execution",
		verifiable: true
	},
	manifest: {
		manifests: [],
		markers: [re2(/(?:^|\/)(?:Casks|Formula|bucket)\/[^/]+\.(?:rb|json)$/)],
		lockfiles: [],
		purlType: void 0,
		destinations: void 0,
		versionPolicy: "free",
		verifiable: false
	},
	workflow: {
		manifests: [re2(/^\.github\/workflows\/[^/]+\.ya?ml$/)],
		markers: [],
		lockfiles: [],
		purlType: void 0,
		destinations: void 0,
		versionPolicy: "free",
		verifiable: false
	}
};
const lockfileNames = new Set(managerNames.flatMap((name) => managerSpec(name).lockfiles));
function isLockfile(path) {
	return lockfileNames.has(path.slice(path.lastIndexOf("/") + 1));
}
function managerSpec(name) {
	return managerCatalog[name];
}
managerNames.filter((name) => managerSpec(name).purlType !== void 0);
// packages/domain/src/credential-names.ts
const credentialAliasPattern = /^[\w:\x2d]{1,64}$/;
const credentialAlias = String$1.check(matchesPattern(credentialAliasPattern));
const githubSecretNamePattern = /^[A-Z_][A-Z0-9_]*$/;
// packages/domain/src/credential-policy.ts
const ecosystem = Literals(["npm", "cargo"]);
const access = Literals([
	"read",
	"stage",
	"write"
]);
const packageAccess = Literals([
	"none",
	"read",
	"stage",
	"write"
]);
const organizationAccess = Literals([
	"none",
	"read",
	"write"
]);
const packageName = String$1.check(matchesPattern(/^(?:@[a-zA-Z0-9][a-zA-Z0-9._-]*\/)?[a-zA-Z0-9][a-zA-Z0-9._-]*$/));
const cargoName = String$1.check(matchesPattern(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/));
const organizationName = String$1.check(matchesPattern(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/));
const scopeName = String$1.check(matchesPattern(/^@[a-zA-Z0-9][a-zA-Z0-9._-]*$/));
const checkCargoName = is(cargoName);
const decodeNetwork = decodeUnknownResult(IpNetworkFromString);
const ipRange = refined(String$1, (value) => isSuccess(decodeNetwork(value)), "Expected an IPv4 or IPv6 CIDR network");
const epochMillis = Finite.check(isInt()).check(isGreaterThanOrEqualTo(0)).check(isLessThanOrEqualTo(864e13));
const CredentialPolicy = withValidation(strictStruct({
	ecosystem: optional(ecosystem),
	expiresAt: optional(epochMillis),
	description: optional(String$1),
	allowedIpRanges: optional(mutableArray(ipRange)),
	packageAccess: optional(packageAccess),
	packages: optional(mutableArray(Union([Literal("*"), packageName]))),
	scopes: optional(mutableArray(scopeName)),
	organizationAccess: optional(organizationAccess),
	organizations: optional(mutableArray(organizationName))
}), (policy, ctx) => {
	if (policy.ecosystem === void 0) {
		for (const field of [
			"packageAccess",
			"packages",
			"scopes",
			"organizationAccess",
			"organizations"
		]) if (policy[field] !== void 0) ctx.addIssue({
			path: [field],
			message: "Select a registry ecosystem"
		});
	}
	if (policy.ecosystem !== "cargo") return;
	if (policy.packageAccess === "stage") ctx.addIssue({
		path: ["packageAccess"],
		message: "Staged publishing requires npm"
	});
	for (const [index, name] of (policy.packages ?? []).entries()) if (name !== "*" && !checkCargoName(name)) ctx.addIssue({
		path: ["packages", index],
		message: "Expected a Cargo package name"
	});
	if (policy.scopes?.length) ctx.addIssue({
		path: ["scopes"],
		message: "Package scopes require npm"
	});
	if (policy.organizationAccess === "read" || policy.organizationAccess === "write") ctx.addIssue({
		path: ["organizationAccess"],
		message: "Organization access requires npm"
	});
	if (policy.organizations?.length) ctx.addIssue({
		path: ["organizations"],
		message: "Organizations require npm"
	});
});
const npmPackageFields = {
	ecosystem: Literal("npm"),
	access,
	organization: optional(Never),
	scope: optional(Never)
};
const cargoPackageFields = {
	...npmPackageFields,
	ecosystem: Literal("cargo"),
	access: Literals(["read", "write"])
};
const npmOrganization = strictStruct({
	ecosystem: Literal("npm"),
	access: Literals(["read", "write"]),
	organization: organizationName,
	package: optional(Never),
	scope: optional(Never)
});
const CredentialRequest = Union([
	strictStruct({
		...npmPackageFields,
		package: packageName
	}),
	strictStruct({
		...cargoPackageFields,
		package: cargoName
	}),
	npmOrganization
]);
const RegistryPermission = Union([
	strictStruct({
		...npmPackageFields,
		package: Union([Literal("*"), packageName])
	}),
	strictStruct({
		...cargoPackageFields,
		package: Union([Literal("*"), cargoName])
	}),
	strictStruct({
		...npmPackageFields,
		package: optional(Never),
		scope: scopeName
	}),
	npmOrganization
]);
function refNamespace(ref) {
	if (ref.startsWith("refs/tags/")) return "tags";
	if (ref.startsWith("refs/heads/")) return "heads";
}
// packages/domain/src/release-operation.ts
const prepareOperation = "prepare";
const releaseOperation = "release";
const reservedOperations = [prepareOperation, releaseOperation];
re2(`^${`observe-${releaseOperation}`}-[0-9]+$`);
const configuredOperation = String$1.check(matchesPattern(identifierPattern)).pipe(brand("ConfiguredOperation"));
const operationName = Union([Literals(reservedOperations), configuredOperation]);
is(configuredOperation);
// packages/domain/src/credential-grants.ts
const grantDeliveries = [
	"runtime",
	"repository",
	"environment"
];
const grantFields = {
	id: textSchema,
	alias: credentialAlias,
	repositoryId: Finite.check(isInt()).check(isGreaterThan(0)),
	repository: String$1.check(matchesPattern(repositoryNamePattern)),
	operation: Union([operationName, Literal("legacy:release")]),
	workflow: String$1.check(matchesPattern(workflowFilePattern)),
	ref: String$1.check(isStartingWith("refs/"))
};
const secretName = String$1.check(matchesPattern(githubSecretNamePattern, { message: "Secret name required" })).annotateKey({ messageMissingKey: "Secret name required" });
const environment = String$1.check(isMinLength(1, { message: "Environment required" }));
const registryManager = Literals(["npm", "cargo"]);
const bootstrapOnly = strictStruct({
	stream: streamNameSchema,
	operation: refined(operationName, (value) => value !== "prepare", "Choose a publishing operation")
});
const workflowRepository = refined(textSchema, (value) => validRepository(value) || /^[a-zA-Z0-9][a-zA-Z0-9-]*\/\*$/.test(value), "Use OWNER/REPO or OWNER/*");
const workflowFilters = {
	workflow: optional(grantFields.workflow),
	ref: optional(refined(textSchema, (value) => refNamespace(value) !== void 0 && validRef(value) && !value.endsWith("/"), "Use refs/heads/BRANCH or refs/tags/TAG with an optional trailing *")),
	environment: optional(environment)
};
const registryTarget = {
	repository: refined(textSchema, validRepository, "Choose one repository for registry access"),
	registry: RegistryPermission,
	bootstrapOnly: optional(bootstrapOnly),
	...workflowFilters
};
function validRegistryTarget(target) {
	const { registry, bootstrapOnly } = target;
	return bootstrapOnly ? registry.access === "write" && !registry.organization : registry.package !== "*";
}
const registryScopeMessage = "Use a package, npm scope or organization. Only first publication grants can cover all packages and they require write access.";
const RegistryGrantTarget = refined(strictStruct(registryTarget), validRegistryTarget, registryScopeMessage);
const RegistryGrant = refined(strictStruct({
	...registryTarget,
	id: grantFields.id,
	ownerId: grantFields.repositoryId,
	repositoryId: grantFields.repositoryId,
	delivery: Literal("runtime")
}), validRegistryTarget, registryScopeMessage);
/** The server resolves GitHub IDs. Callers cannot supply an owner or repository ID. */
const WorkflowGrantTarget = withValidation(strictStruct({
	repository: workflowRepository,
	alias: credentialAlias,
	delivery: optional(Literals(grantDeliveries)),
	...workflowFilters,
	secretName: optional(secretName)
}), (target, ctx) => {
	if (!target.delivery || target.delivery === "runtime") {
		if (target.secretName) ctx.addIssue({ message: "Runtime grants do not copy GitHub secrets" });
		return;
	}
	if (target.repository.endsWith("/*")) ctx.addIssue({ message: "GitHub secret delivery requires a single repository" });
	if (target.workflow || target.ref) ctx.addIssue({ message: "GitHub secrets cannot be restricted by workflow or ref" });
	if (!target.secretName) ctx.addIssue({ message: "Secret name required" });
	if (target.delivery === "environment" && !target.environment) ctx.addIssue({ message: "Environment required" });
	if (target.delivery === "repository" && target.environment) ctx.addIssue({ message: "Choose environment delivery for an environment secret" });
});
const workflowGrantFields = {
	id: grantFields.id,
	alias: credentialAlias,
	ownerId: grantFields.repositoryId
};
const copyFields = {
	...workflowGrantFields,
	repository: grantFields.repository,
	repositoryId: grantFields.repositoryId,
	secretName
};
const WorkflowGrant = Union([
	refined(strictStruct({
		...workflowGrantFields,
		delivery: Literal("runtime"),
		repository: workflowRepository,
		repositoryId: NullOr(grantFields.repositoryId),
		...workflowFilters
	}), (grant) => grant.repository.endsWith("/*") === (grant.repositoryId === null), "Invalid grant scope"),
	strictStruct({
		...copyFields,
		delivery: Literal("repository")
	}),
	strictStruct({
		...copyFields,
		delivery: Literal("environment"),
		environment
	})
]);
const bootstrapScope = mutableStruct({
	manager: registryManager,
	stream: streamNameSchema,
	packages: mutableArray(textSchema).check(isMinLength(1))
});
const Grant = Union([
	mutableStruct({
		...grantFields,
		delivery: Literal("runtime"),
		bootstrap: optional(bootstrapScope),
		environment: optional(textSchema)
	}),
	mutableStruct({
		...grantFields,
		delivery: Literal("repository"),
		environment: optional(textSchema),
		secretName
	}),
	mutableStruct({
		...grantFields,
		delivery: Literal("environment"),
		environment,
		secretName
	})
]);
const CredentialGrant = Union([WorkflowGrant, Grant]);
const GrantSelection = mutableStruct({
	stream: streamNameSchema,
	operation: operationName,
	alias: credentialAlias,
	delivery: Literals(grantDeliveries),
	bootstrap: optional(registryManager),
	environment: optional(String$1),
	secretName: optional(String$1)
});
const GrantApproval = mutableStruct({
	...GrantSelection.fields,
	workflow: grantFields.workflow,
	ref: grantFields.ref
});
const secretDeliveryStates = ["succeeded", "failed"];
const executionApprovers = ["merge", "start"];
// packages/domain/src/execution-id.ts
const executionIdentifier = String$1.check(isMinLength(1)).pipe(brand("ExecutionId"));
// packages/domain/src/stored-actor.ts
const actorText = mapped(String$1, actorSchema, (value) => parseActor(value), formatActor);
const storedActor = Union([actorSchema, actorText]);
const approvalRequest = mutableStruct({
	actor: storedActor,
	sourceSha: String$1
});
// packages/domain/src/execution-states.ts
const executionStates = [
	"pending",
	"awaiting-approval",
	"blocked",
	"ready",
	"dispatching",
	"running",
	"verifying",
	"succeeded",
	"failed",
	"cancelled",
	"uncertain"
];
// packages/domain/src/github-run-state.ts
const githubJobKinds = [
	"waiting",
	"running",
	"succeeded",
	"failed",
	"cancelled",
	"skipped",
	"neutral",
	"timed-out",
	"action-required",
	"startup-failure",
	"stale",
	"unknown"
];
const githubRunKinds = [...githubJobKinds, "runner-unassigned"];
mutableStruct({
	kind: Literals(githubRunKinds),
	status: NullOr(String$1),
	conclusion: NullOr(String$1),
	completed: Boolean$1
});
// packages/domain/src/release-start.ts
const startOrigins = [
	"action",
	"dashboard",
	"cli"
];
const startOriginSchema = Literals(startOrigins);
const releaseStartedOriginSchema = Literals([...startOrigins, "changelog-repair"]);
const configurableStarts = ["action"];
const releaseStart = strictStruct({
	via: Literal("action"),
	workflow: String$1.check(matchesPattern(workflowFilePattern))
});
const releaseStartInput = Union([
	releaseStart,
	strictStruct({ via: Literal("dashboard") }),
	strictStruct({ via: Literal("cli") })
]);
function configurableStartsOnly(starts) {
	return starts.flatMap((start) => start.via === "action" ? [start] : []);
}
mapped(mutableArray(releaseStartInput), mutableArray(releaseStart), configurableStartsOnly, (starts) => starts);
refined(mutableArray(releaseStartInput), (starts) => new Set(starts.map((start) => start.via)).size === starts.length, "List each start origin once").annotate({
	identifier: "releaseStarts",
	description: "Where a release of this stream starts. Starting a release also publishes it: the version bump, publication, binaries, tags and the GitHub release run, and nothing asks again."
});
const approvalShaPattern = /^[0-9a-f]{7,40}$/;
const legacyVersionLandingSchema = Literals(["commit", "pr"]).annotate({
	identifier: "versionBump",
	description: "Earlier name of versionLands: commit pushes a signed bot commit to the default branch, pr opens a version PR."
});
const legacyApprovalPolicies = [
	"required",
	"merge",
	"push"
];
const legacyVersionings = [
	"workspace",
	"independent",
	"none"
];
const legacyWorkflowTriggers = [
	"review",
	"dispatchOnly",
	"preserve"
];
const publishWhens = [
	"approved-in-beepboop",
	"version-pr-merged",
	"version-commit-pushed"
];
const publishWhenOfLegacyApproval = {
	required: "approved-in-beepboop",
	merge: "version-pr-merged",
	push: "version-commit-pushed"
};
const publishWhenSentences = {
	"approved-in-beepboop": "You publish it: the Publish button in Beepboop or `beepboop executions publish`. Approving or merging the version PR on GitHub does not publish.",
	"version-pr-merged": "Merging the version PR publishes it once the checks pass. Nobody publishes it in Beepboop.",
	"version-commit-pushed": "A signed commit that raises the version publishes it once the checks pass, with no review."
};
const publishWhenQuestion = "When a version on the default branch publishes";
const versionLandings = ["via-version-pr", "via-direct-commit"];
const versionLandingOfLegacyBump = {
	pr: "via-version-pr",
	commit: "via-direct-commit"
};
const versionLandsSentences = {
	"via-version-pr": "Beepboop opens a version PR, and merging it puts the new version on the default branch.",
	"via-direct-commit": "Beepboop pushes a signed commit with the new version straight to the default branch."
};
const versionLandsQuestion = "How a new version reaches the default branch";
const autoMergeMethods = [
	"squash",
	"merge",
	"rebase"
];
const versionPrMerges = ["manual", ...autoMergeMethods];
const versionPrMergeWarning = "With `publishWhen: version-pr-merged`, the release then publishes with nobody touching it.";
const versionPrMergeSentences = {
	manual: "You merge the version PR yourself.",
	squash: `Beepboop turns on GitHub auto-merge, and GitHub squashes the version PR into one commit once its checks pass. ${versionPrMergeWarning}`,
	merge: `Beepboop turns on GitHub auto-merge, and GitHub merges the version PR with a merge commit once its checks pass. ${versionPrMergeWarning}`,
	rebase: `Beepboop turns on GitHub auto-merge, and GitHub rebases the version PR onto the default branch once its checks pass. ${versionPrMergeWarning}`
};
const versionPrMergeQuestion = "Who merges the version PR";
const versionScopes = [
	"one-for-stream",
	"per-package",
	"none"
];
const versionScopeOfLegacyVersioning = {
	workspace: "one-for-stream",
	independent: "per-package",
	none: "none"
};
const versionScopeSentences = {
	"one-for-stream": "Every package in the release stream gets the same version.",
	"per-package": "Each package gets its own version.",
	none: "The release stream carries no version."
};
const versionScopeQuestion = "Which packages share a version";
const existingTriggersChoices = [
	"keep-and-report",
	"replace-with-dispatch",
	"keep-and-block-conflicts"
];
const defaultExistingTriggers = "keep-and-report";
const existingTriggersOfLegacyTriggers = {
	review: "keep-and-report",
	dispatchOnly: "replace-with-dispatch",
	preserve: "keep-and-block-conflicts"
};
const existingTriggersSentences = {
	"keep-and-report": "The workflow keeps its existing triggers. Beepboop reports a trigger that conflicts with its dispatch.",
	"replace-with-dispatch": "Beepboop replaces the workflow's existing triggers with its own dispatch.",
	"keep-and-block-conflicts": "The workflow keeps its existing triggers. Beepboop blocks the setup when a trigger cannot work with its dispatch."
};
const existingTriggersQuestion = "What happens to the existing triggers of a workflow Beepboop runs";
const publishWhenSchema = Literals(publishWhens);
const versionLandingSchema = Literals(versionLandings);
const versionScopeSchema = Literals(versionScopes);
const versionPrMergeSchema = Literals(versionPrMerges);
const existingTriggersSchema = Literals(existingTriggersChoices);
function described(question, values, sentences) {
	return [`${question}.`, ...values.map((value) => `${value}: ${sentences[value]}`)].join(" ");
}
described(publishWhenQuestion, publishWhens, publishWhenSentences);
described(versionLandsQuestion, versionLandings, versionLandsSentences);
described(versionScopeQuestion, versionScopes, versionScopeSentences);
described(versionPrMergeQuestion, versionPrMerges, versionPrMergeSentences);
const existingTriggersDescription = described(existingTriggersQuestion, existingTriggersChoices, existingTriggersSentences);
const preparationResultFields = {
	url: String$1,
	head: String$1,
	kind: versionLandingSchema
};
// packages/domain/src/preparation-result.ts
const autoMergeMethod = Literals(autoMergeMethods);
const autoMergeSchema = Union([mutableStruct({
	method: autoMergeMethod,
	state: Literal("enabled")
}), mutableStruct({
	method: autoMergeMethod,
	state: Literal("refused"),
	note: String$1
})]);
const preparationResultSchema = Union([mutableStruct({
	kind: Literal("pull-request"),
	url: String$1,
	head: String$1,
	autoMerge: optional(autoMergeSchema)
}), mutableStruct({
	kind: Literal("commit"),
	url: String$1,
	head: String$1
})]);
// packages/kernel/src/collections/records.ts
function isRecord(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
// packages/domain/src/publication-ledger-protocol.ts
const ledgerManagers = [
	"cargo",
	"pypi",
	"npm",
	"nuget"
];
const releasedLedgerStates = [
	"uploaded",
	"published",
	"reused"
];
const failedLedgerStates = ["failed-retryable", "failed-permanent"];
const openLedgerStates = [
	"planned",
	"claimed",
	...releasedLedgerStates,
	"rate-limited"
];
const ledgerStates = [...openLedgerStates, ...failedLedgerStates];
function releasedState(state) {
	return releasedLedgerStates.some((released) => released === state);
}
const ledgerPackageFields = {
	purl: textSchema,
	id: textSchema,
	manager: Literals(ledgerManagers),
	name: textSchema,
	version: textSchema,
	manifest: textSchema,
	required: Boolean$1,
	generated: optional(Boolean$1),
	distTag: optional(textSchema),
	force: optional(Boolean$1)
};
const ledgerPackage = mapped(mutableStruct({
	...ledgerPackageFields,
	channel: optional(textSchema).annotate({ deprecated: true })
}), mutableStruct(ledgerPackageFields), ({ channel, ...pkg }) => {
	const distTag = pkg.distTag ?? channel;
	return distTag === void 0 ? pkg : {
		...pkg,
		distTag
	};
}, (pkg) => pkg);
function deprecatedLedgerPackageChannel(step) {
	if (!isRecord(step) || !isRecord(step.package)) return void 0;
	const { package: pkg } = step;
	return typeof pkg.channel === "string" && pkg.distTag === void 0 && typeof pkg.purl === "string" ? `Beepboop sent the dist tag of ${pkg.purl} as the deprecated channel field. Update the Beepboop server.` : void 0;
}
const ledgerEntry = Union([mutableStruct({
	purl: textSchema,
	required: Boolean$1,
	state: Literals(openLedgerStates)
}), mutableStruct({
	purl: textSchema,
	required: Boolean$1,
	state: Literals(failedLedgerStates),
	error: textSchema
})]);
const publish = mutableStruct({
	kind: Literal("publish"),
	package: ledgerPackage
});
const wait = mutableStruct({
	kind: Literal("wait"),
	until: Finite,
	reason: textSchema
});
const settled = mutableStruct({
	kind: Literal("settled"),
	entry: ledgerEntry,
	until: optional(Finite)
});
const done = mutableStruct({
	kind: Literal("done"),
	entries: mutableArray(ledgerEntry)
});
const nextStep = Union([
	publish,
	wait,
	done
]);
const claimStep = Union([
	publish,
	wait,
	settled
]);
const settledStep = settled;
const reportStep = Union([wait, settled]);
const publishRunnerPaths = {
	next: "/api/workflow/publish/next",
	claim: "/api/workflow/publish/claim",
	report: "/api/workflow/publish/report",
	credentials: "/api/workflow/credentials"
};
const publishNextRequest = mutableStruct({ executionId: executionIdentifier });
const publishClaimRequest = mutableStruct({
	executionId: executionIdentifier,
	purl: textSchema,
	digest: textSchema
});
const publishReportRequest = Union([
	mutableStruct({
		executionId: executionIdentifier,
		purl: textSchema,
		outcome: Literal("published"),
		moveOn: optional(Literal(true))
	}),
	mutableStruct({
		executionId: executionIdentifier,
		purl: textSchema,
		outcome: Literal("failed"),
		message: textSchema,
		stage: optional(Literals(["credentials", "spawn"]))
	}),
	mutableStruct({
		executionId: executionIdentifier,
		purl: textSchema,
		outcome: Literal("rate-limited"),
		retryAfter: optional(textSchema)
	})
]);
// packages/domain/src/publication-outcomes.ts
const outcomes = [
	"pending",
	"succeeded",
	"failed",
	"cancelled",
	"uncertain",
	"skipped"
];
// packages/domain/src/recovery-actions.ts
const recoveryActions = [
	"retry",
	"reconcile",
	"redispatch",
	"redispatch-anyway",
	"redispatch-retag"
];
// packages/domain/src/release-gates.ts
const releaseGate = Union([mutableStruct({ kind: Literals([
	"signature",
	"status",
	"metadata"
]) }), mutableStruct({
	kind: Literal("check"),
	name: textSchema
})]);
mutableStruct({
	gate: releaseGate,
	actor: storedActor,
	at: Finite
});
const checkChoices = [
	"rerun",
	"skip",
	"always"
];
const names = mutableArray(String$1);
const gateFinding = Union([
	mutableStruct({ kind: Literals([
		"signature-unverified",
		"no-checks-yet",
		"no-verification-check-yet",
		"too-many-check-runs"
	]) }),
	mutableStruct({
		kind: Literals(["checks-failed", "checks-running"]),
		checks: names
	}),
	mutableStruct({
		kind: Literal("commit-status"),
		state: String$1,
		waiting: Boolean$1
	}),
	mutableStruct({
		kind: Literal("metadata-incomplete"),
		problems: names
	}),
	mutableStruct({
		kind: Literal("manifest-problem"),
		problem: String$1
	})
]);
const gateFindings = mutableArray(gateFinding);
// packages/domain/src/outputs.ts
const nameSchema = String$1.check(matchesPattern(/^[A-Za-z0-9][A-Za-z0-9._-]*$/));
const outputSchema = strictStruct({
	id: nameSchema,
	kind: Literals([
		"archive",
		"binary",
		"manifest",
		"package",
		"checksums"
	])
});
const inputSchema = strictStruct({
	operation: nameSchema,
	output: nameSchema
});
const platformSchema = strictStruct({
	os: nameSchema,
	arch: nameSchema,
	abi: optional(nameSchema)
});
// packages/domain/src/semver.ts
const numeric = "0|[1-9][0-9]*";
const identifier$1 = `${numeric}|[0-9]*[A-Za-z-][0-9A-Za-z-]*`;
const grammar = `(${numeric})\\.(${numeric})\\.(${numeric})(?:-((?:${identifier$1})(?:\\.(?:${identifier$1}))*))?(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?`;
re2(`^v?${grammar}$`);
const bareSemverPattern = new RegExp(`^${grammar}$`);
// packages/domain/src/version.ts
const semVer = mapped(String$1, String$1.check(matchesPattern(bareSemverPattern)), (value) => value.replace(re2(/^v/), ""), (value) => value).pipe(brand("SemVer"));
// packages/domain/src/version-request.ts
const semanticVersionIncrements = [
	"patch",
	"minor",
	"major"
];
[...semanticVersionIncrements];
const prereleaseIdentifierPattern = /^[A-Za-z][A-Za-z0-9-]*$/;
const increment = Literals(semanticVersionIncrements);
const versionRequest = Union([
	strictStruct({ version: semVer }),
	strictStruct({ bump: increment }),
	strictStruct({
		bump: Literal("prerelease"),
		base: increment,
		identifier: String$1.check(matchesPattern(prereleaseIdentifierPattern))
	}),
	strictStruct({ bump: Literals(["next", "stable"]) })
]);
const versionInput = Union([semVer, versionRequest]);
// packages/domain/src/release-set-request.ts
const plannedOperation = strictStruct({
	id: nameSchema,
	group: nameSchema,
	needs: mutableArray(nameSchema).pipe(withDecodingDefault(succeed([]))),
	platform: optional(platformSchema),
	inputs: mutableArray(inputSchema).pipe(withDecodingDefault(succeed([]))),
	outputs: mutableArray(outputSchema).pipe(withDecodingDefault(succeed([])))
});
const plannedGroup = mutableStruct({
	id: String$1,
	packages: mutableArray(String$1),
	version: String$1
});
const releaseSetRequest = strictStruct({
	groups: mutableArray(strictStruct({
		id: nameSchema,
		packages: mutableArray(String$1.check(isMinLength(1))).check(isMinLength(1)),
		version: versionInput
	})).check(isMinLength(1)),
	operations: mutableArray(plannedOperation).check(isMaxLength(100)).pipe(withDecodingDefault(succeed([])))
});
// packages/domain/src/release-stop.ts
const releaseStopProgress = Union([mutableStruct({
	phase: Literal("unconfirmed"),
	unknownRuns: mutableArray(Finite),
	githubRuns: mutableArray(Finite),
	preparationId: optional(String$1)
}), mutableStruct({
	phase: Literal("waiting-for-overlapping-release"),
	released: mutableArray(String$1),
	blockers: mutableArray(mutableStruct({
		version: String$1,
		owners: mutableArray(String$1)
	}))
})]);
// packages/domain/src/edit-splice.ts
const count = Int.check(isGreaterThanOrEqualTo(0));
const artifactRefSchema = mutableStruct({
	digest: String$1.check(makeFilter((value) => sha256HexPattern.test(value))),
	size: count.check(isLessThanOrEqualTo(4194304))
});
mutableStruct({
	path: String$1,
	artifact: artifactRefSchema,
	runId: optional(count),
	runAttempt: optional(count),
	priorBytes: optional(count),
	afterOid: optional(shaSchema)
});
/** Git blob IDs and UTF-8 byte coordinates at the plan's immutable sourceSha. */
const spliceSchema = mutableStruct({
	beforeOid: shaSchema,
	afterOid: shaSchema,
	size: count,
	offset: count,
	remove: count,
	insert: String$1,
	artifact: optional(artifactRefSchema)
}).check(makeFilter((s) => s.offset + s.remove <= s.size || "Splice exceeds source blob"), makeFilter((s) => !s.artifact || !s.insert || "An external splice cannot have inline bytes"));
// packages/domain/src/workflow-begin-views.ts
const workflowBeginPlannedEditView = mutableStruct({
	path: textSchema,
	before: String$1,
	after: String$1,
	splice: optional(spliceSchema)
});
const workflowBeginPlannedPackageView = looseStruct({
	manager: Literals(managerNames),
	name: String$1,
	version: optional(String$1)
});
const workflowBeginReleasePlanView = looseStruct({
	_tag: Literal("Release"),
	lockfiles: optional(stringsSchema),
	version: String$1,
	sourceSha: String$1,
	edits: mutableArray(workflowBeginPlannedEditView),
	packages: mutableArray(workflowBeginPlannedPackageView),
	diagnostics: stringsSchema,
	requiresPreparation: Boolean$1
});
const workflowBeginReleaseSetPlanView = looseStruct({
	_tag: Literal("ReleaseSet"),
	lockfiles: stringsSchema,
	sourceSha: String$1,
	groups: mutableArray(looseStruct({
		id: String$1,
		packages: stringsSchema,
		version: String$1
	})),
	operations: mutableArray(looseStruct({
		id: String$1,
		group: String$1,
		needs: stringsSchema,
		version: String$1
	})),
	publicationOrder: stringsSchema,
	edits: mutableArray(workflowBeginPlannedEditView),
	diagnostics: stringsSchema,
	requiresPreparation: Boolean$1
});
const workflowBeginPreparationPlanView = Union([workflowBeginReleasePlanView, workflowBeginReleaseSetPlanView]);
const workflowBeginArtifactView = looseStruct({
	id: Finite,
	runId: Finite,
	name: String$1,
	digest: String$1,
	expiresAt: String$1
});
const workflowBeginResolvedInputView = looseStruct({
	...inputSchema.fields,
	executionId: String$1,
	sourceSha: String$1,
	version: optional(String$1),
	kind: outputSchema.fields.kind,
	artifact: workflowBeginArtifactView
});
const workflowBeginReleaseReferenceView = looseStruct({
	id: String$1,
	group: optional(String$1),
	repository: looseStruct({
		id: Finite,
		name: String$1
	}),
	stream: streamNameSchema,
	commit: String$1,
	version: String$1,
	tag: optional(String$1),
	releaseId: optional(Finite),
	publications: mutableArray(looseStruct({
		id: String$1,
		manager: Literals(managerNames),
		name: String$1,
		version: String$1
	})),
	artifacts: mutableArray(workflowBeginArtifactView)
});
const packageTagView = mutableStruct({
	tag: String$1,
	version: String$1,
	commit: String$1,
	outcome: Literals([
		"exists",
		"conflict",
		"unpublished",
		"publishable",
		"created",
		"failed"
	]),
	reason: optional(String$1)
});
const packageTagPage = mutableStruct({
	results: mutableArray(packageTagView),
	next: optional(String$1)
});
// packages/contract/src/views.ts
const publicationOutcomes = [...outcomes, "rate-limited"];
const executionPublicationView = mutableStruct({
	id: String$1,
	name: String$1,
	manager: Literals(managerNames),
	version: String$1,
	outcome: Literals(publicationOutcomes),
	url: optional(String$1)
});
const executionView = mutableStruct({
	stopProgress: optional(releaseStopProgress),
	id: executionIdentifier,
	repositoryId: Finite,
	repository: String$1,
	stream: streamNameSchema,
	operation: operationName,
	state: Literals(executionStates),
	version: optional(String$1),
	sourceSha: String$1,
	updatedAt: Finite,
	reason: optional(String$1),
	approvalRequest: optional(approvalRequest),
	approvedBy: optional(Literals(executionApprovers)),
	started: optional(mutableStruct({
		via: releaseStartedOriginSchema,
		force: optional(Literal(true)),
		preparationId: optional(executionIdentifier)
	})),
	gateFindings: optional(gateFindings),
	runId: optional(Finite),
	runUrl: optional(String$1),
	releaseUrl: optional(String$1),
	confirmedTag: optional(String$1),
	hasBinaryPlan: optional(Boolean$1),
	workflowFile: optional(String$1),
	changelogPreparationId: optional(executionIdentifier),
	preparationResult: optional(mutableStruct({
		...preparationResultFields,
		autoMerge: optional(Union([autoMergeSchema, mutableStruct({ state: Literal("pending") })]))
	})),
	publications: mutableArray(executionPublicationView),
	requiredPackageIds: optional(mutableArray(String$1)),
	requiredPublications: Finite.check(isInt()).check(isGreaterThanOrEqualTo(0))
});
const executionProgress = mutableStruct({
	runId: optional(Finite),
	jobs: mutableArray(mutableStruct({
		id: optional(Finite),
		name: String$1,
		state: Literals(githubJobKinds),
		step: optional(mutableStruct({
			number: Finite,
			name: String$1
		}))
	})),
	packages: mutableArray(mutableStruct({
		id: String$1,
		manager: Literals(managerNames),
		name: String$1,
		version: String$1,
		state: Literals(ledgerStates),
		url: optional(String$1)
	}))
});
const workflowBeginView = mutableStruct({
	...executionView.fields,
	configurationWarnings: mutableArray(String$1),
	configurationWarningAnnotations: optional(mutableArray(mutableStruct({
		file: String$1,
		message: String$1
	}))),
	publicationUrls: mutableRecord(String$1, String$1),
	publicationUrl: optional(String$1),
	plan: optional(workflowBeginPreparationPlanView),
	resolvedInputs: optional(mutableArray(workflowBeginResolvedInputView)),
	package: optional(mutableStruct({
		id: String$1,
		manager: Literals(managerNames)
	})),
	draftRelease: optional(mutableStruct({
		id: Finite,
		tag: String$1
	})),
	upstreamRelease: optional(workflowBeginReleaseReferenceView),
	force: Boolean$1
});
const hookUpdateReply = Union([mutableStruct({
	kind: Literal("preview"),
	sourceSha: String$1,
	upstreamRelease: workflowBeginReleaseReferenceView,
	edits: mutableArray(workflowBeginPlannedEditView)
}), mutableStruct({
	kind: Literal("pull-request"),
	url: String$1,
	head: String$1
})]);
const binaryProgress = mutableStruct({
	legs: mutableArray(mutableStruct({
		build: String$1,
		target: String$1,
		job: String$1,
		state: Literals([
			"waiting",
			"running",
			"succeeded",
			"failed",
			"skipped"
		]),
		kind: optional(Literals(githubJobKinds)),
		status: optional(String$1),
		conclusion: optional(NullOr(String$1)),
		startedAt: optional(String$1),
		completedAt: optional(String$1)
	})),
	assets: mutableArray(mutableStruct({
		build: String$1,
		target: String$1,
		name: String$1,
		uploaded: Boolean$1
	}))
});
const planReview = looseStruct({
	sourceSha: String$1,
	planId: String$1,
	version: optional(String$1),
	edits: mutableArray(workflowBeginPlannedEditView),
	groups: optional(mutableArray(plannedGroup)),
	diagnostics: optional(mutableArray(String$1)),
	requiresPreparation: Boolean$1,
	starts: Boolean$1
});
const credentialVersionView = looseStruct({
	alias: String$1,
	generation: optional(String$1),
	policy: optional(CredentialPolicy),
	version: Finite,
	keyId: String$1,
	active: Boolean$1,
	createdAt: Finite
});
const secretDeliveryView = looseStruct({
	grantId: String$1,
	version: Finite,
	state: Literals(secretDeliveryStates),
	updatedAt: Finite
});
const credentialsView = looseStruct({
	credentials: mutableArray(credentialVersionView),
	grants: mutableArray(CredentialGrant),
	registryGrants: mutableArray(RegistryGrant),
	deliveries: mutableArray(secretDeliveryView)
});
const approvalReadiness = looseStruct(approvalReadinessFields);
const gateView = mutableStruct({
	gate: releaseGate,
	checkSource: optional(String$1),
	state: Literals([
		"passed",
		"waiting",
		"failed",
		"absent"
	]),
	fact: String$1,
	detail: optional(String$1),
	skipped: optional(mutableStruct({
		actor: actorSchema,
		at: Finite
	}))
});
const streamGates = mutableStruct({
	stream: streamNameSchema,
	commit: String$1,
	version: optional(String$1),
	gates: mutableArray(gateView)
});
const securityChallenge = looseStruct({
	id: String$1,
	options: Unknown
});
const securityProof = looseStruct({ proof: optional(String$1) });
const acknowledged = looseStruct({ ok: Boolean$1 });
const change = mutableStruct({
	seq: Finite.check(isInt()).check(isGreaterThan(0)),
	repositoryId: Finite.check(isInt()).check(isGreaterThan(0)),
	entity: Literals([
		"execution",
		"release-set",
		"release"
	]),
	id: String$1,
	revision: Finite.check(isInt()).check(isGreaterThan(0))
});
const changesResponse = mutableStruct({
	cursor: Finite.check(isInt()).check(isGreaterThanOrEqualTo(0)),
	changes: mutableArray(change)
});
// packages/domain/src/git-file-modes.ts
const regularFileMode = "100644";
const executableFileMode = "100755";
const gitFileModes = [regularFileMode, executableFileMode];
function gitFileModeOf(permissions) {
	return permissions & 73 ? executableFileMode : regularFileMode;
}
const requestedPermissions = Record(String$1, Literals(["read", "write"]));
destinationLabels.winget;
const notificationDestinationIdPattern = /^[\w-]{1,64}$/;
// packages/domain/src/automation-events.ts
const packageVersionChangedEvent = "package.version.changed";
// packages/domain/src/watched-registries.ts
const watchedRegistries = ["npm", "jsr"];
new RegExp(`^(?:${watchedRegistries.join("|")}):.+$`);
const deliveryProblem = Union([mutableStruct({ kind: Literals([
	"invalid-payload",
	"destination-unavailable",
	"destination-removed",
	"destination-changed",
	"credential-unavailable",
	"credential-not-https-url",
	"credential-not-slack-webhook",
	"request-failed",
	"attempts-exhausted",
	"staged-before-queued-delivery"
]) }), mutableStruct({
	kind: Literal("http-status"),
	status: Int
})]);
const versionChangedPayload = mutableStruct({
	id: String$1,
	type: Literal(packageVersionChangedEvent),
	package: mutableStruct({
		registry: Literals(watchedRegistries),
		name: String$1
	}),
	version: mutableStruct({
		previous: NullOr(String$1),
		current: String$1
	}),
	url: String$1
});
// packages/domain/src/notification-kinds.ts
const notificationKinds = ["slack", "http"];
// packages/domain/src/notification-request-and-view-schemas.ts
const packageNames = {
	npm: npmPackageNamePattern,
	jsr: jsrPackageNamePattern
};
const watchInput = refined(mutableStruct({
	registry: Literals(watchedRegistries),
	name: mapped(String$1, String$1, (value) => value.trim(), (value) => value).check(isMinLength(1)).check(isMaxLength(214))
}), (input) => packageNames[input.registry].test(input.name), {
	message: "Invalid package name",
	path: ["name"]
});
const destinationInput = mutableStruct({
	id: optional(String$1.check(matchesPattern(notificationDestinationIdPattern))),
	name: mapped(String$1, String$1, (value) => value.trim(), (value) => value).check(isMinLength(1)).check(isMaxLength(80)),
	kind: Literals(notificationKinds),
	credential: credentialAlias,
	subscribeNew: Boolean$1,
	enabled: Boolean$1
});
const subscriptionInput = mutableStruct({
	destinationId: String$1.check(isMinLength(1)),
	registry: Literals(watchedRegistries),
	name: String$1.check(isMinLength(1)),
	subscribed: Boolean$1
});
const destinationView = looseStruct({
	id: String$1,
	name: String$1,
	kind: Literals(notificationKinds),
	credential: String$1,
	subscribeNew: Boolean$1,
	enabled: Boolean$1
});
const deliveryViewFields = {
	id: String$1,
	eventId: String$1,
	destinationId: String$1,
	payload: NullOr(versionChangedPayload),
	payloadError: optional(String$1),
	attempts: Finite,
	updatedAt: Finite
};
const notificationDeliveryView = Union([
	looseStruct({
		...deliveryViewFields,
		state: Literal("pending"),
		problem: optional(deliveryProblem)
	}),
	looseStruct({
		...deliveryViewFields,
		state: Literal("delivered")
	}),
	looseStruct({
		...deliveryViewFields,
		state: Literal("failed"),
		problem: deliveryProblem
	})
]);
const notificationsView = looseStruct({
	destinations: mutableArray(destinationView),
	subscriptions: mutableArray(looseStruct({
		destinationId: String$1,
		registry: Literals(watchedRegistries),
		name: String$1
	})),
	deliveries: mutableArray(notificationDeliveryView)
});
// packages/kernel/src/crypto/digest.ts
function hex(bytes) {
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function digestHex(algorithm, data) {
	const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
	return hex(new Uint8Array(await crypto.subtle.digest(algorithm, bytes)));
}
// packages/domain/src/refs.ts
const refStateSchema = mutableStruct({
	name: String$1,
	oid: String$1,
	commit: String$1
});
const refChangeSchema = mutableStruct({
	name: String$1,
	expected: NullOr(String$1),
	commit: String$1,
	annotated: Boolean$1,
	signed: Boolean$1,
	object: optional(String$1),
	replaces: optional(Boolean$1)
});
const distributionEvidenceSchema = mutableStruct({
	sourceSha: String$1,
	commit: String$1,
	tree: String$1,
	ancestryCommit: String$1,
	branch: String$1,
	expected: NullOr(String$1),
	/** The branch already has the ancestry commit, and only tags are made again. */
	landed: optional(Boolean$1)
});
const refPlanSchema = mutableStruct({
	versionTag: optional(refStateSchema),
	distribution: optional(distributionEvidenceSchema),
	repository: String$1,
	executionId: String$1,
	version: String$1,
	changes: mutableArray(refChangeSchema),
	publicKey: optional(String$1)
});
function tagObjectId(object) {
	const bytes = new TextEncoder().encode(object);
	const header = new TextEncoder().encode(`tag ${bytes.length}\0`);
	const data = new Uint8Array(header.length + bytes.length);
	data.set(header);
	data.set(bytes, header.length);
	return fromPromise(() => digestHex("SHA-1", data));
}
fnUntraced(function* (change, confirmed) {
	if (!change.annotated) {
		if (change.signed || change.object !== void 0) return void 0;
		return confirmed === void 0 || confirmed === change.commit ? change.commit : void 0;
	}
	const oid = change.object !== void 0 ? yield* tagObjectId(change.object) : change.replaces ? confirmed : change.expected ?? confirmed;
	if (oid === change.commit || confirmed !== void 0 && confirmed !== oid) return void 0;
	return oid;
});
const streamRelease = Union([mutableStruct({
	kind: Literals([
		"observes",
		"unpublishable",
		"releases"
	]),
	summary: String$1
}), mutableStruct({
	kind: Literal("prepares"),
	summary: String$1,
	lands: versionLandingSchema,
	through: Literals([
		"workflow",
		"manifests",
		"files"
	])
})]);
const repositoryView = looseStruct({
	id: Finite,
	name: String$1,
	defaultBranch: String$1,
	sha: String$1,
	suspended: optional(Boolean$1),
	diagnostics: mutableArray(String$1),
	findings: optional(mutableArray(looseStruct({
		severity: String$1,
		message: String$1
	}))),
	configuration: optional(looseStruct({ streams: mutableRecord(streamNameSchema, Unknown) })),
	releases: mutableRecord(streamNameSchema, streamRelease)
});
// packages/domain/src/configuration/actions-revision.ts
const actionsRevisionPattern = /^(?:[a-f0-9]{40}|v\d+(?:\.\d+){0,2})$/;
// packages/domain/src/workflow-path.ts
const workflowDirectory = ".github/workflows/";
function isWorkflowPath(path) {
	return path.startsWith(workflowDirectory);
}
// packages/domain/src/distribution-validation.ts
function validDistributionPath(path) {
	return repositoryRelativePath(path) && path.toLowerCase() !== ".github" && path.toLowerCase() !== ".github/workflows/".slice(0, -1) && !isWorkflowPath(path.toLowerCase());
}
function distributionPathProblem(paths) {
	if (!paths.length || new Set(paths).size !== paths.length || paths.some((path) => !validDistributionPath(path))) return "Distribution paths must be unique exact file paths outside Git and workflows";
	if (paths.some((path) => paths.some((other) => other !== path && path.startsWith(`${other}/`)))) return "Distribution paths must name files rather than overlapping directories";
}
function validDistributionArtifact(id, digest) {
	return Number.isSafeInteger(id) && id > 0 && sha256HexPattern.test(digest);
}
// packages/domain/src/version-file-rules.ts
const maximumTextVersionPatternLength = 4096;
const versionFilePath = String$1.check(makeFilter((path) => repositoryRelativePath(path) || "Expected a repository-relative path", { toJsonSchema: () => ({ not: { pattern: invalidRepositoryPathPattern.source } }) })).annotate({ identifier: "repositoryRelativePath" });
const location = {
	path: versionFilePath,
	group: optional(String$1.check(isMinLength(1)))
};
const editOptions = {
	group: location.group,
	template: String$1.check(isMaxLength(1e3)).pipe(withDecodingDefault(succeed("{version}")))
};
const arrayIndex = Finite.check(isInt()).check(isGreaterThanOrEqualTo(0));
const fieldName = String$1.check(isMinLength(1));
const manifestKey = mutableArray(Union([fieldName, arrayIndex])).check(isMinLength(1));
const tomlKey = mutableArray(Union([String$1, arrayIndex])).check(isMinLength(1));
/** Reading and updating use the same selectors. Only edits take a version group and a template. */
function versionFields(pattern, options) {
	const common = {
		path: versionFilePath,
		...options
	};
	return [
		strictStruct({
			...common,
			format: Literal("json"),
			key: manifestKey
		}),
		strictStruct({
			...common,
			format: Literal("yaml"),
			key: manifestKey
		}),
		strictStruct({
			...common,
			format: Literal("toml"),
			key: tomlKey
		}),
		strictStruct({
			...common,
			format: Literal("text"),
			prefix: fieldName,
			suffix: fieldName
		}),
		strictStruct({
			...common,
			format: Literal("text"),
			pattern
		})
	];
}
function versionFileRulesWithPattern(pattern) {
	return Union([strictStruct({
		...location,
		format: Literal("keep-a-changelog")
	}), ...versionFields(pattern, editOptions)]);
}
const versionFileRuleSchema = versionFileRulesWithPattern(String$1.check(isMinLength(1)).check(isMaxLength(maximumTextVersionPatternLength)));
// packages/domain/src/runners.ts
/** GitHub-hosted runner labels from actions/runner-images, checked 2026-11-12. */
const hostedRunners = {
	linux: "ubuntu-26.04",
	linuxArm64: "ubuntu-26.04-arm",
	macos: "macos-26",
	macosIntel: "macos-26-intel",
	windows: "windows-2025-vs2026",
	windowsArm64: "windows-11-vs2026-arm"
};
// packages/domain/src/binary-platforms.ts
const defaultBinaryTargets = [
	"linux-amd64",
	"linux-arm64",
	"darwin-amd64",
	"darwin-arm64",
	"windows-amd64",
	"windows-arm64"
];
const binaryTargets = [
	...defaultBinaryTargets,
	"android-amd64",
	"android-arm64",
	"android-arm",
	"android-386",
	"freebsd-amd64",
	"freebsd-386",
	"freebsd-arm64",
	"netbsd-amd64",
	"netbsd-arm64",
	"openbsd-amd64",
	"openbsd-arm64",
	"dragonfly-amd64",
	"solaris-amd64",
	"illumos-amd64",
	"aix-ppc64"
];
const directory = refined(String$1.check(matchesPattern(/^(?:\.|[\w.-]+(?:\/[\w.-]+)*)$/)), (value) => !value.split("/").includes(".."), "Invalid directory");
const binaryName = String$1.check(matchesPattern(/^[A-Za-z0-9][\w.-]*$/));
const assetPlaceholders = [
	"name",
	"version",
	"ext",
	"go.os",
	"go.arch",
	"rust.target",
	"node.platform",
	"node.arch",
	"uname.os",
	"uname.arch"
];
const asset = refined(String$1.check(matchesPattern(/^(?:[\w.-]|\{[\w.]+\})+$/)), (value) => [...findAll(value, re2(/\{([\w.]+)\}/g))].every(([, key]) => assetPlaceholders.some((placeholder) => placeholder === key)), "Unknown asset placeholder");
const binaryBuild = Union([strictStruct(mutableStruct({
	toolchain: Literal("go"),
	name: binaryName,
	module: directory,
	package: refined(String$1.check(matchesPattern(/^\.(?:\/[\w.-]+)*$/)), (value) => !value.split("/").includes(".."), "Invalid package").pipe(withDecodingDefault(succeed("."))),
	asset: asset.pipe(withDecodingDefault(succeed("{name}-{go.os}-{go.arch}{ext}")))
}).fields), strictStruct(mutableStruct({
	toolchain: Literal("cargo"),
	name: binaryName,
	manifest: refined(String$1.check(matchesPattern(/^(?:[\w.-]+\/)*Cargo\.toml$/)), (value) => !value.split("/").includes(".."), "Invalid manifest"),
	asset: asset.pipe(withDecodingDefault(succeed("{name}-{rust.target}{ext}")))
}).fields)]);
const binaries = withValidation(strictStruct(mutableStruct({
	builds: refined(mutableArray(binaryBuild).check(isMinLength(1)), (builds) => new Set(builds.map((build) => build.name)).size === builds.length, "Binary names must be unique"),
	targets: refined(mutableArray(Literals(binaryTargets)).check(isMinLength(1)), (targets) => new Set(targets).size === targets.length, "Targets must be unique").pipe(withDecodingDefault(succeed([...defaultBinaryTargets])))
}).fields), (binaries, context) => {
	for (const build of binaries.builds) for (const target of binaries.targets) if (!supportedTargets(build.toolchain).includes(target)) context.addIssue({
		code: "custom",
		path: ["targets"],
		message: `${build.toolchain} has no build recipe for ${target}`
	});
});
function platform(go, rust, node, uname, runner) {
	return {
		names: {
			ext: go[0] === "windows" ? ".exe" : "",
			"go.os": go[0],
			"go.arch": go[1],
			"rust.target": rust,
			"node.platform": node[0],
			"node.arch": node[1],
			"uname.os": uname[0],
			"uname.arch": uname[1]
		},
		runner,
		cargo: "native",
		go: true
	};
}
const platforms = {
	"linux-amd64": platform(["linux", "amd64"], "x86_64-unknown-linux-gnu", ["linux", "x64"], ["Linux", "x86_64"], hostedRunners.linux),
	"linux-arm64": platform(["linux", "arm64"], "aarch64-unknown-linux-gnu", ["linux", "arm64"], ["Linux", "aarch64"], hostedRunners.linuxArm64),
	"darwin-amd64": platform(["darwin", "amd64"], "x86_64-apple-darwin", ["darwin", "x64"], ["Darwin", "x86_64"], hostedRunners.macosIntel),
	"darwin-arm64": platform(["darwin", "arm64"], "aarch64-apple-darwin", ["darwin", "arm64"], ["Darwin", "arm64"], hostedRunners.macos),
	"windows-amd64": platform(["windows", "amd64"], "x86_64-pc-windows-msvc", ["win32", "x64"], ["Windows", "x86_64"], hostedRunners.windows),
	"windows-arm64": platform(["windows", "arm64"], "aarch64-pc-windows-msvc", ["win32", "arm64"], ["Windows", "aarch64"], hostedRunners.windowsArm64),
	"android-amd64": {
		...platform(["android", "amd64"], "x86_64-linux-android", ["android", "x64"], ["Linux", "x86_64"], hostedRunners.linux),
		cargo: "cross",
		go: false
	},
	"android-arm64": {
		...platform(["android", "arm64"], "aarch64-linux-android", ["android", "arm64"], ["Linux", "aarch64"], hostedRunners.linux),
		cargo: "cross",
		go: false
	},
	"android-arm": {
		...platform(["android", "arm"], "armv7-linux-androideabi", ["android", "arm"], ["Linux", "arm"], hostedRunners.linux),
		cargo: "cross",
		go: false
	},
	"android-386": {
		...platform(["android", "386"], "i686-linux-android", ["android", "ia32"], ["Linux", "386"], hostedRunners.linux),
		cargo: "cross",
		go: false
	},
	"freebsd-amd64": {
		...platform(["freebsd", "amd64"], "x86_64-unknown-freebsd", ["freebsd", "x64"], ["FreeBSD", "x86_64"], hostedRunners.linux),
		cargo: "cross",
		go: true
	},
	"freebsd-386": {
		...platform(["freebsd", "386"], "i686-unknown-freebsd", ["freebsd", "ia32"], ["FreeBSD", "386"], hostedRunners.linux),
		cargo: "cross",
		go: true
	},
	"freebsd-arm64": {
		...platform(["freebsd", "arm64"], "", ["freebsd", "arm64"], ["FreeBSD", "aarch64"], hostedRunners.linux),
		cargo: false,
		go: true
	},
	"netbsd-amd64": {
		...platform(["netbsd", "amd64"], "x86_64-unknown-netbsd", ["netbsd", "x64"], ["NetBSD", "x86_64"], hostedRunners.linux),
		cargo: "cross",
		go: true
	},
	"netbsd-arm64": {
		...platform(["netbsd", "arm64"], "", ["netbsd", "arm64"], ["NetBSD", "aarch64"], hostedRunners.linux),
		cargo: false,
		go: true
	},
	"openbsd-amd64": {
		...platform(["openbsd", "amd64"], "", ["openbsd", "x64"], ["OpenBSD", "x86_64"], hostedRunners.linux),
		cargo: false,
		go: true
	},
	"openbsd-arm64": {
		...platform(["openbsd", "arm64"], "", ["openbsd", "arm64"], ["OpenBSD", "aarch64"], hostedRunners.linux),
		cargo: false,
		go: true
	},
	"dragonfly-amd64": {
		...platform(["dragonfly", "amd64"], "", ["dragonfly", "x64"], ["DragonFly", "x86_64"], hostedRunners.linux),
		cargo: false,
		go: true
	},
	"solaris-amd64": {
		...platform(["solaris", "amd64"], "", ["sunos", "x64"], ["SunOS", "x86_64"], hostedRunners.linux),
		cargo: false,
		go: true
	},
	"illumos-amd64": {
		...platform(["illumos", "amd64"], "", ["sunos", "x64"], ["SunOS", "x86_64"], hostedRunners.linux),
		cargo: false,
		go: true
	},
	"aix-ppc64": {
		...platform(["aix", "ppc64"], "", ["aix", "ppc64"], ["AIX", "ppc64"], hostedRunners.linux),
		cargo: false,
		go: true
	}
};
function supportedTargets(toolchain) {
	return binaryTargets.filter((target) => platforms[target][toolchain] !== false);
}
// packages/domain/src/workflow-setup.ts
const tagPrefixSchema = refined(String$1.check(matchesPattern(tagPrefixPattern)), validTagPrefix, "Invalid tag prefix");
const workflowRefSchema = refined(String$1.check(matchesPattern(refPattern, { message: "Invalid workflow ref" })), validRef, "Invalid workflow ref");
const commandsInput = Union([String$1, mutableArray(String$1)]).annotate({ description: "Bash commands of the generated step: one script, or a list that runs in order." });
const commands = mapped(commandsInput, String$1, (value) => typeof value === "string" ? value : value.join("\n"), (value) => value);
const workflow = strictStruct(mutableStruct({
	file: String$1.check(matchesPattern(workflowFilePattern)),
	job: optional(String$1),
	existingTriggers: existingTriggersSchema.pipe(withDecodingDefault(succeed(defaultExistingTriggers))),
	commands: commands.pipe(withDecodingDefault(succeed(""))),
	/** Map publication identities to existing step IDs, for accurate outcome reporting. */
	publicationSteps: mutableRecord(String$1, String$1).pipe(withDecodingDefault(succeed({}))),
	/** Environment variable name to stored credential alias, for the setup commands step. */
	credentials: optional(mutableRecord(String$1.check(matchesPattern(githubSecretNamePattern)), String$1.check(matchesPattern(credentialAliasPattern)))),
	/** Prefix of the version tag the publication workflow pushes, such as `v` or `cli-v`. */
	tagPrefix: optional(tagPrefixSchema),
	binaries: optional(binaries)
}).fields);
const workflowSetupFields = omit(workflow.fields, ["file", "existingTriggers"]);
const workflowSetupValue = toType(strictStruct({
	...workflowSetupFields,
	existingTriggers: existingTriggersSchema
}));
mapped(strictStruct({
	...workflowSetupFields,
	existingTriggers: optional(existingTriggersSchema).annotate({ description: existingTriggersDescription }),
	triggers: optional(Literals(legacyWorkflowTriggers)).annotate({ deprecated: true })
}), workflowSetupValue, ({ existingTriggers, triggers, ...rest }) => ({
	...rest,
	existingTriggers: existingTriggers ?? (triggers ? existingTriggersOfLegacyTriggers[triggers] : "keep-and-report")
}), (value) => value).annotate({
	identifier: "workflowSetup",
	description: "Setup input that generates this workflow file. Change it through a setup update PR."
});
const generatedWorkflow = workflow;
const generatedPreparationWorkflow = strictStruct(omit(workflow.fields, ["tagPrefix", "binaries"]));
// packages/domain/src/setup-choices-and-requests.ts
const identifier = String$1.check(matchesPattern(identifierPattern));
const observed = strictStruct(mutableStruct({
	name: identifier,
	file: String$1.check(matchesPattern(workflowFilePattern)),
	ref: optional(workflowRefSchema),
	publications: mutableArray(String$1).pipe(withDecodingDefault(succeed([]))),
	needs: optional(mutableArray(identifier))
}).fields);
const operationFields = {
	...generatedWorkflow.fields,
	name: refined(configuredOperation, (name) => !reservedOperations.some((reserved) => reserved === name), "prepare and release are reserved operation names"),
	backfill: optional(Literal(true)),
	needs: mutableArray(identifier),
	needsJobs: optional(mutableRecord(identifier, mutableArray(String$1.check(matchesPattern(jobKeyPattern))).check(isMinLength(1)))),
	publications: mutableArray(String$1).pipe(withDecodingDefault(succeed([])))
};
function operationDependencyProblem(operation) {
	if (operation.backfill) return operation.needs.length === 0 && !operation.needsJobs ? void 0 : "A backfill cannot depend on release operations";
	return operation.needs.length > 0 ? void 0 : "Select a dependency or enable backfill";
}
const operation = strictStruct(mutableStruct(operationFields).fields).check(makeFilter(operationDependencyProblem));
Literals(["source", "distribution"]);
/** Opt in to immutable patch releases and mutable major/minor action refs. */
const actionRelease = Union([strictStruct({ kind: Literal("source") }), strictStruct({
	kind: Literal("distribution"),
	files: refined(mutableArray(String$1.check(matchesPattern(/^(?:[\w.-]+\/)*[\w.-]+$/))).check(isMinLength(1)), (files) => distributionPathProblem(files) === void 0, "Use distinct, non-overlapping repository-relative distribution file paths outside Git and workflows")
})]);
const setupBootstrap = strictStruct(mutableStruct({
	operation: operationName,
	manager: Literals(["npm", "cargo"]),
	alias: credentialAlias
}).fields);
const setupStreamFields = {
	bootstrap: optional(mutableArray(setupBootstrap)),
	name: streamNameSchema,
	packages: mutableArray(String$1),
	versionPrMerge: optional(versionPrMergeSchema),
	actionRelease: optional(actionRelease),
	versionSource: optional(strictStruct(mutableStruct({
		kind: Literal("tags"),
		prefix: tagPrefixSchema
	}).fields)),
	versionFiles: optional(mutableArray(versionFileRuleSchema)),
	companionModules: optional(mutableArray(String$1)),
	observe: optional(mutableArray(observed)),
	publicationNeeds: optional(mutableRecord(String$1, mutableArray(String$1))),
	versionScope: versionScopeSchema,
	publishWhen: optional(publishWhenSchema),
	startFrom: optional(mutableArray(Literals(configurableStarts))),
	versionLands: optional(versionLandingSchema),
	mustPublish: mutableArray(String$1),
	prepare: optional(generatedPreparationWorkflow),
	release: optional(generatedWorkflow),
	operations: optional(mutableArray(operation))
};
const setupStream = strictStruct(mutableStruct(setupStreamFields).fields);
const actionsRevisionField = optional(String$1.check(matchesPattern(actionsRevisionPattern)));
strictStruct(mutableStruct({
	streams: mutableArray(setupStream),
	/** Full commit of the published Actions distribution, required for external actions. */
	actionsRevision: actionsRevisionField
}).fields);
const legacyTriggerFields = {
	existingTriggers: optional(existingTriggersSchema),
	triggers: optional(Literals(legacyWorkflowTriggers))
};
function upgradedTriggers({ existingTriggers, triggers, ...rest }) {
	return {
		...rest,
		existingTriggers: existingTriggers ?? (triggers ? existingTriggersOfLegacyTriggers[triggers] : "keep-and-report")
	};
}
const workflowFieldsWithoutTriggers = omit(generatedWorkflow.fields, ["existingTriggers"]);
const preparationWorkflowFieldsWithoutTriggers = omit(generatedPreparationWorkflow.fields, ["existingTriggers"]);
const releaseOnlyWorkflowFieldsOnEarlierPreparation = {
	tagPrefix: optional(Unknown),
	binaries: optional(Unknown)
};
const operationFieldsWithoutTriggers = omit(operationFields, ["existingTriggers"]);
const setupWorkflowLegacyCodec = mapped(strictStruct({
	...workflowFieldsWithoutTriggers,
	...legacyTriggerFields
}), toType(generatedWorkflow), upgradedTriggers, (workflow) => workflow);
const setupPreparationWorkflowLegacyCodec = mapped(strictStruct({
	...preparationWorkflowFieldsWithoutTriggers,
	...legacyTriggerFields,
	...releaseOnlyWorkflowFieldsOnEarlierPreparation
}), toType(generatedPreparationWorkflow), ({ tagPrefix: _tagPrefix, binaries: _binaries, ...preparation }) => upgradedTriggers(preparation), (preparation) => preparation);
const setupOperationLegacyCodec = mapped(strictStruct({
	...operationFieldsWithoutTriggers,
	...legacyTriggerFields
}).check(makeFilter(operationDependencyProblem)), toType(operation), upgradedTriggers, (entry) => entry);
const readableStream = strictStruct({
	...setupStreamFields,
	startFrom: optional(mutableArray(startOriginSchema))
});
const legacyStream = strictStruct({
	...readableStream.fields,
	versionScope: optional(versionScopeSchema),
	versioning: optional(Literals(legacyVersionings)),
	approval: optional(Literals(legacyApprovalPolicies)),
	start: optional(mutableArray(startOriginSchema)),
	bump: optional(legacyVersionLandingSchema),
	mustPublish: optional(mutableArray(String$1)),
	required: optional(mutableArray(String$1)),
	needs: optional(mutableRecord(String$1, mutableArray(String$1))),
	prepare: optional(setupPreparationWorkflowLegacyCodec),
	release: optional(setupWorkflowLegacyCodec),
	operations: optional(mutableArray(setupOperationLegacyCodec))
});
function configurableStartsOf(origins) {
	return configurableStarts.filter((start) => origins.includes(start));
}
function internalStream({ startFrom, ...rest }) {
	return {
		...rest,
		...startFrom ? { startFrom: configurableStartsOf(startFrom) } : {}
	};
}
function upgradedStream(stream, context) {
	const { versionScope: scope, versioning, approval, start, bump, mustPublish, required, needs, ...rest } = stream;
	const chosenScope = scope ?? (versioning && versionScopeOfLegacyVersioning[versioning]);
	const chosenMustPublish = mustPublish ?? required;
	if (!chosenScope) context.addIssue({
		path: ["versionScope"],
		message: "Missing key: versionScope"
	});
	if (!chosenMustPublish) context.addIssue({
		path: ["mustPublish"],
		message: "Missing key: mustPublish"
	});
	const publishWhen = rest.publishWhen ?? (approval && publishWhenOfLegacyApproval[approval]);
	const startFrom = rest.startFrom ?? start;
	const versionLands = rest.versionLands ?? (bump && versionLandingOfLegacyBump[bump]);
	const publicationNeeds = rest.publicationNeeds ?? needs;
	return internalStream({
		...rest,
		versionScope: chosenScope ?? "one-for-stream",
		mustPublish: chosenMustPublish ?? [],
		...publishWhen ? { publishWhen } : {},
		...startFrom ? { startFrom } : {},
		...versionLands ? { versionLands } : {},
		...publicationNeeds ? { publicationNeeds } : {}
	});
}
const setupStreamReadableCodec = mapped(readableStream, toType(setupStream), internalStream, (stream) => stream);
const setupStreamLegacyCodec = mapped(legacyStream, toType(setupStream), upgradedStream, (stream) => stream);
const setupChoicesReadableCodec = strictStruct({
	streams: mutableArray(setupStreamReadableCodec),
	/** Full commit of the published Actions distribution, required for external actions. */
	actionsRevision: actionsRevisionField
});
const setupChoicesLegacyCodec = strictStruct({
	streams: mutableArray(setupStreamLegacyCodec),
	actionsRevision: actionsRevisionField
});
const deprecatedStreamKeys = [
	{
		key: "versioning",
		replacement: "versionScope"
	},
	{
		key: "approval",
		replacement: "publishWhen"
	},
	{
		key: "start",
		replacement: "startFrom"
	},
	{
		key: "bump",
		replacement: "versionLands"
	},
	{
		key: "required",
		replacement: "mustPublish"
	},
	{
		key: "needs",
		replacement: "publicationNeeds"
	}
];
function deprecatedWorkflowKeys(value, path) {
	return isRecord(value) && Object.hasOwn(value, "triggers") ? [{
		key: `${path}.triggers`,
		replacement: `${path}.existingTriggers`
	}] : [];
}
function releaseOnlyKeysOnPreparation(value, path) {
	if (!isRecord(value)) return [];
	return Object.keys(releaseOnlyWorkflowFieldsOnEarlierPreparation).flatMap((key) => Object.hasOwn(value, key) ? [{
		key: `${path}.prepare.${key}`,
		replacement: `${path}.release.${key}`
	}] : []);
}
function deprecatedStreamKeysOf(stream, path) {
	if (!isRecord(stream)) return [];
	const operations = Array.isArray(stream.operations) ? stream.operations : [];
	return [
		...deprecatedStreamKeys.flatMap((entry) => Object.hasOwn(stream, entry.key) ? [{
			key: `${path}.${entry.key}`,
			replacement: `${path}.${entry.replacement}`
		}] : []),
		...deprecatedWorkflowKeys(stream.prepare, `${path}.prepare`),
		...releaseOnlyKeysOnPreparation(stream.prepare, path),
		...deprecatedWorkflowKeys(stream.release, `${path}.release`),
		...operations.flatMap((entry, index) => deprecatedWorkflowKeys(entry, `${path}.operations[${index}]`))
	];
}
function deprecatedSetupChoiceKeys(choices) {
	if (!isRecord(choices) || !Array.isArray(choices.streams)) return [];
	return choices.streams.flatMap((stream, index) => deprecatedStreamKeysOf(stream, `streams[${index}]`));
}
const deprecatedKey = mutableStruct({
	key: String$1,
	replacement: String$1
});
const setupChoicesInputCodec = mapped(toEncoded(setupChoicesLegacyCodec), mutableStruct({
	choices: setupChoicesLegacyCodec,
	deprecatedKeys: mutableArray(deprecatedKey)
}), (choices) => ({
	choices,
	deprecatedKeys: deprecatedSetupChoiceKeys(choices)
}), ({ choices }) => choices);
const setupPreviewRequest = mutableStruct({
	repository: textSchema,
	choices: optional(setupChoicesReadableCodec)
});
mutableStruct({
	...setupPreviewRequest.fields,
	choices: optional(setupChoicesInputCodec)
});
const setupApplyRequest = mutableStruct({
	repository: textSchema,
	choices: optional(setupChoicesReadableCodec),
	planId: String$1,
	sourceSha: String$1,
	setupHead: NullOr(String$1),
	takeOver: optional(Boolean$1)
});
mutableStruct({
	...setupApplyRequest.fields,
	choices: optional(setupChoicesInputCodec)
});
const setupApplyResponse = mutableStruct({
	url: String$1,
	warnings: optional(mutableArray(String$1))
});
// packages/domain/src/package-publication.ts
const exclusionReasons = [
	"private",
	"vscode-extension",
	"publish-disabled",
	"other-registry",
	"upstream-patch",
	"unlocated-module",
	"unrecorded"
];
function publicationSchema(errors = {}) {
	return Union([mutableStruct({ kind: Literal("registry") }), mutableStruct({
		kind: Literal("excluded"),
		reason: Literals(exclusionReasons).annotate({ message: errors.reason })
	})]);
}
re2(/^v(?:[2-9]|[1-9][0-9]+)$/);
const tagVersionSourceSchema = Struct({
	kind: Literal("tags"),
	prefix: String$1
});
const fileVersionSourceSchema = Struct({
	kind: Literal("file"),
	file: String$1,
	key: UndefinedOr(String$1)
});
const versionSourceSchema = Union([tagVersionSourceSchema, fileVersionSourceSchema]);
function tagSource(prefix) {
	return {
		kind: "tags",
		prefix
	};
}
function fileSource(file, key) {
	return {
		kind: "file",
		file,
		key
	};
}
function parseVersionSource(source) {
	if (source.startsWith("tags:")) return tagSource(source.slice(5));
	const separator = source.indexOf("#");
	return separator < 0 ? fileSource(source) : fileSource(source.slice(0, separator), source.slice(separator + 1));
}
function versionSourceText(source) {
	if (source.kind === "tags") return `tags:${source.prefix}`;
	return source.key === void 0 ? source.file : `${source.file}#${source.key}`;
}
const versionSourceFromTextSchema = String$1.pipe(decodeTo(versionSourceSchema, {
	decode: transform(parseVersionSource),
	encode: transform(versionSourceText)
}));
Union([versionSourceSchema, versionSourceFromTextSchema]);
const versionSourceWrittenAsTextSchema = Union([versionSourceFromTextSchema, versionSourceSchema]);
// packages/domain/src/setup-plan.ts
const publication$1 = publicationSchema({
	publication: "Invalid package publication",
	reason: "Invalid exclusion reason"
});
const evidence = mutableStruct({
	tagPatterns: optional(stringsSchema),
	file: String$1,
	jobs: stringsSchema,
	steps: mutableArray(mutableStruct({
		job: String$1,
		id: String$1,
		label: String$1
	})),
	events: stringsSchema,
	roles: mutableArray(mutableStruct({
		job: String$1,
		stream: streamNameSchema,
		operation: String$1
	})),
	preparationJobs: stringsSchema,
	reportingJobs: stringsSchema,
	jobObstacles: optional(Record(String$1, stringsSchema)),
	prepares: Boolean$1,
	reports: Boolean$1,
	publishes: Boolean$1
});
const actionReleaseOffer = mutableStruct({
	manifests: stringsSchema,
	files: stringsSchema,
	missing: stringsSchema,
	commands: String$1
});
const setupCredentialBindings = mutableRecord(String$1, NullOr(String$1));
const setupPlan = mutableStruct({
	actionReleaseOffer: optional(actionReleaseOffer),
	credentialBindings: optional(setupCredentialBindings),
	bootstrapOffers: optional(mutableArray(mutableStruct({
		...setupBootstrap.fields,
		stream: streamNameSchema,
		file: String$1,
		packages: stringsSchema,
		packageIds: stringsSchema,
		stored: Boolean$1,
		credentialGeneration: optional(NullOr(String$1)),
		credentialProblem: optional(Literals([
			"missing",
			"expired",
			"policy",
			"changed"
		])),
		legacy: optional(Boolean$1)
	}))),
	publishingChecks: optional(mutableArray(mutableStruct({
		file: String$1,
		subject: String$1,
		status: Literals([
			"passed",
			"action-required",
			"failed"
		]),
		message: String$1
	}))),
	repository: String$1,
	sourceSha: String$1,
	planId: String$1,
	setupHead: NullOr(String$1),
	choices: setupChoicesReadableCodec,
	repositoryPolicies: optional(Record(String$1, mutableStruct({
		versionLands: versionLandingSchema,
		versionPrMerge: versionPrMergeSchema,
		startFrom: mutableArray(Literals(configurableStarts)),
		publishWhen: publishWhenSchema
	}))),
	inventory: mutableStruct({
		packages: mutableArray(mutableStruct({
			name: String$1,
			manifest: String$1,
			publication: publication$1,
			versionSource: optional(versionSourceWrittenAsTextSchema),
			manager: optional(Literals(managerNames))
		})),
		publicationOrder: optional(stringsSchema)
	}),
	preparation: optional(mutableStruct({
		lockfiles: stringsSchema,
		versionFileStreams: stringsSchema,
		workflowStreams: stringsSchema
	})),
	packageIds: stringsSchema,
	releasePublications: optional(Record(String$1, stringsSchema)),
	workflows: mutableArray(evidence),
	edits: mutableArray(mutableStruct({
		path: String$1,
		before: String$1,
		after: String$1
	})),
	blockers: stringsSchema,
	notes: stringsSchema,
	releasePlanMarkdownLines: optional(stringsSchema),
	binaryCandidates: optional(mutableArray(mutableStruct({
		package: String$1,
		build: binaryBuild,
		targets: mutableArray(Literals(binaryTargets)),
		reason: optional(String$1),
		unsettableVersion: optional(Union([mutableStruct({
			file: String$1,
			kind: Literal("const")
		}), mutableStruct({
			file: String$1,
			kind: Literal("var"),
			type: String$1
		})]))
	}))),
	branchConflict: mapped(Unknown, Boolean$1, (value) => value === true, (value) => value),
	prior: optional(mutableStruct({
		url: String$1,
		superseded: Boolean$1
	}))
});
mutableStruct({
	...setupPlan.fields,
	choices: setupChoicesInputCodec,
	actionRelease: optional(actionReleaseOffer),
	adoption: optional(stringsSchema)
});
const [pendingState, openState, mergedState, closedState, failedState] = [
	"pending",
	"open",
	"merged",
	"closed",
	"failed"
];
const pullRequestWinGetSubmissionStates = [
	openState,
	mergedState,
	closedState
];
const winGetSubmissionCheckOutcomes = [
	"pending",
	"failed",
	"passed"
];
const winGetSubmissionReviewOutcomes = ["changes-requested", "awaiting-review"];
const winGetPlanSchema = mutableStruct({
	id: String$1,
	repositoryId: Finite,
	repository: String$1,
	releaseId: Finite,
	tag: String$1,
	version: String$1,
	packageIdentifier: String$1,
	sourceSha: String$1,
	configurationSha: String$1,
	files: mutableRecord(String$1, String$1),
	releaseUrl: String$1,
	digest: String$1
});
const winGetSubmissionPullRequestFields = {
	number: Finite,
	url: String$1,
	head: String$1
};
const winGetSubmissionSchema = Union([
	mutableStruct({
		plan: winGetPlanSchema,
		state: Literal(pendingState),
		updatedAt: Finite
	}),
	mutableStruct({
		plan: winGetPlanSchema,
		state: Literals(pullRequestWinGetSubmissionStates),
		...winGetSubmissionPullRequestFields,
		checks: optional(Literals(winGetSubmissionCheckOutcomes)),
		reviews: optional(Literals(winGetSubmissionReviewOutcomes)),
		updatedAt: Finite
	}),
	mutableStruct({
		plan: winGetPlanSchema,
		state: Literal(failedState),
		...winGetSubmissionPullRequestFields,
		reason: String$1,
		updatedAt: Finite
	}),
	mutableStruct({
		plan: winGetPlanSchema,
		state: Literal(failedState),
		reason: String$1,
		updatedAt: Finite
	})
]);
// packages/kernel/src/schema/timestamp.ts
const timestamp = String$1.check(makeFilter((value) => Number.isFinite(Date.parse(value))));
// packages/domain/src/workflow-report.ts
const nonEmpty = String$1.check(isMinLength(1));
const positiveInteger = Finite.check(isInt()).check(isGreaterThan(0));
const reportedPublicationFields = {
	id: nonEmpty,
	manager: Literals(reportableManagerNames).annotate({ message: "Invalid publication" }),
	name: nonEmpty,
	version: nonEmpty,
	required: optional(Boolean$1),
	digest: optional(nonEmpty),
	url: optional(nonEmpty),
	distTag: optional(nonEmpty),
	channel: optional(nonEmpty)
};
const reportedPublicationSchema = Union([mutableStruct({
	...reportedPublicationFields,
	outcome: Literals(outcomes).annotate({ message: "Invalid publication" })
}), mutableStruct({
	...reportedPublicationFields,
	outcome: Literal("rate-limited"),
	retryAfter: timestamp
})]);
const reportedArtifactSchema = mutableStruct({
	id: positiveInteger,
	runId: positiveInteger,
	name: nonEmpty,
	digest: nonEmpty,
	expiresAt: nonEmpty
});
const tokenPurposes = ["publish-actions", "publish-tagged-release"];
// packages/contract/src/routes.ts
function route(definition) {
	return definition;
}
const id = Finite.check(isInt()).check(isGreaterThan(0)).check(isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER));
const proof = optional(textSchema);
const reviewedCredential = {
	expectedVersion: id,
	expectedGeneration: optional(textSchema)
};
const gateChange = {
	repositoryId: id,
	stream: streamNameSchema,
	gate: releaseGate,
	expectedCheck: optional(mutableStruct({
		commit: shaSchema,
		source: textSchema
	}))
};
const none = mutableStruct({});
const authenticatorChallengeRequest = Union([mutableStruct({ kind: Literal("authenticate") }), mutableStruct({
	kind: Literal("register"),
	label: optional(String$1),
	proof
})]);
const executionRef = mutableStruct({
	id: textSchema,
	repositoryId: optional(id)
});
const executionFilter = mutableStruct({
	repository: optional(textSchema),
	stream: optional(textSchema),
	operation: optional(operationName),
	states: optional(textSchema.pipe(decodeTo(ArraySchema(String$1), {
		decode: split(),
		encode: transform((states) => states.join(","))
	}), decodeTo(ArraySchema(Literals(executionStates)), passthroughSupertype()))),
	version: optional(textSchema),
	limit: optional(numberFromInput.check(isInt()).check(isGreaterThanOrEqualTo(1)).check(isLessThanOrEqualTo(200)))
});
const routes = {
	wingetList: route({
		method: "GET",
		path: "/api/winget",
		auth: "admin",
		idempotent: true,
		request: none,
		response: mutableArray(winGetSubmissionSchema)
	}),
	repositoriesList: route({
		method: "GET",
		path: "/api/repositories",
		auth: "admin",
		idempotent: true,
		request: none,
		response: mutableArray(repositoryView)
	}),
	executionsList: route({
		method: "GET",
		path: "/api/executions",
		auth: "admin",
		idempotent: true,
		request: executionFilter,
		response: mutableArray(executionView)
	}),
	notificationsList: route({
		method: "GET",
		path: "/api/notifications",
		auth: "admin",
		idempotent: true,
		request: none,
		response: notificationsView
	}),
	credentialsList: route({
		method: "GET",
		path: "/api/credentials",
		auth: "admin",
		idempotent: true,
		request: none,
		response: credentialsView
	}),
	wingetRefresh: route({
		method: "POST",
		path: "/api/winget/refresh",
		auth: "admin",
		idempotent: true,
		request: none,
		response: acknowledged
	}),
	wingetReleases: route({
		method: "POST",
		path: "/api/winget/releases",
		auth: "admin",
		idempotent: true,
		request: mutableStruct({ repositoryId: id }),
		response: mutableArray(looseStruct({
			id: Finite,
			tag: String$1,
			name: String$1
		}))
	}),
	wingetPreview: route({
		method: "POST",
		path: "/api/winget/preview",
		auth: "admin",
		idempotent: true,
		request: mutableStruct({
			repositoryId: id,
			releaseId: id
		}),
		response: looseStruct({
			digest: String$1,
			sourceSha: String$1,
			files: mutableRecord(String$1, String$1)
		})
	}),
	wingetSubmit: route({
		method: "POST",
		path: "/api/winget/submit",
		auth: "admin",
		idempotent: false,
		request: mutableStruct({
			repositoryId: id,
			releaseId: id,
			digest: textSchema
		}),
		response: winGetSubmissionSchema
	}),
	repositoriesResolve: route({
		method: "POST",
		path: "/api/repositories/resolve",
		auth: "admin",
		idempotent: true,
		request: mutableStruct({ repository: textSchema }),
		response: repositoryView
	}),
	repositoriesPackageTags: route({
		method: "POST",
		path: "/api/repositories/package-tags",
		auth: "admin",
		idempotent: false,
		request: mutableStruct({
			repositoryId: id,
			stream: streamNameSchema,
			apply: Boolean$1,
			after: optional(textSchema)
		}),
		response: packageTagPage
	}),
	repositoriesGates: route({
		method: "POST",
		path: "/api/repositories/gates",
		auth: "admin",
		idempotent: true,
		request: mutableStruct({
			repositoryId: id,
			stream: streamNameSchema
		}),
		response: streamGates
	}),
	repositoriesGateSkip: route({
		method: "POST",
		path: "/api/repositories/gates/skip",
		auth: "admin",
		idempotent: true,
		request: mutableStruct({
			...gateChange,
			skip: optional(Boolean$1)
		}),
		response: streamGates
	}),
	repositoriesGateRestore: route({
		method: "POST",
		path: "/api/repositories/gates/restore",
		auth: "admin",
		idempotent: true,
		request: mutableStruct(gateChange),
		response: streamGates
	}),
	repositoriesDiscover: route({
		method: "POST",
		path: "/api/repositories/discover",
		auth: "admin",
		idempotent: true,
		request: mutableStruct({
			repository: textSchema,
			repositoryId: optional(id)
		}),
		response: repositoryView
	}),
	setupPreview: route({
		method: "POST",
		path: "/api/repositories/setup/preview",
		auth: "admin",
		idempotent: true,
		request: setupPreviewRequest,
		response: setupPlan
	}),
	setupApply: route({
		method: "POST",
		path: "/api/repositories/setup/apply",
		auth: "admin",
		idempotent: false,
		request: setupApplyRequest,
		response: setupApplyResponse
	}),
	hooksUpdate: route({
		method: "POST",
		path: "/api/hooks/update",
		deprecatedPath: "/api/releases/update-references",
		auth: "admin",
		idempotent: false,
		request: mutableStruct({
			repositoryId: id,
			releaseEventId: textSchema,
			preview: optional(Boolean$1)
		}),
		response: hookUpdateReply
	}),
	releasesSetTargets: route({
		method: "POST",
		path: "/api/releases/set-targets",
		auth: "admin",
		idempotent: true,
		request: mutableStruct({ preparationId: executionIdentifier }),
		response: mutableStruct({
			repository: textSchema,
			head: optional(shaSchema),
			merged: optional(shaSchema),
			number: id
		})
	}),
	releasesStartSet: route({
		method: "POST",
		path: "/api/releases/start-set",
		auth: "admin",
		idempotent: true,
		request: mutableStruct({
			preparationId: executionIdentifier,
			sourceSha: shaSchema
		}),
		response: mutableArray(executionView)
	}),
	releasesPlanSet: route({
		method: "POST",
		path: "/api/releases/plan-set",
		auth: "admin",
		idempotent: true,
		request: mutableStruct({
			repositoryId: id,
			stream: streamNameSchema,
			plan: releaseSetRequest
		}),
		response: planReview
	}),
	releasesPrepareSet: route({
		method: "POST",
		path: "/api/releases/prepare-set",
		auth: "admin",
		idempotent: true,
		request: mutableStruct({
			repositoryId: id,
			stream: streamNameSchema,
			plan: releaseSetRequest,
			sourceSha: shaSchema,
			planId: textSchema
		}),
		response: executionView
	}),
	releasesPlan: route({
		method: "POST",
		path: "/api/releases/plan",
		auth: "admin",
		idempotent: true,
		request: mutableStruct({
			repositoryId: id,
			stream: streamNameSchema,
			version: versionInput,
			packages: optional(mutableArray(textSchema)),
			force: optional(Boolean$1)
		}),
		response: planReview
	}),
	releasesPrepare: route({
		method: "POST",
		path: "/api/releases/prepare",
		auth: "admin",
		idempotent: true,
		request: mutableStruct({
			repositoryId: id,
			stream: streamNameSchema,
			version: versionInput,
			packages: optional(mutableArray(textSchema)),
			sourceSha: shaSchema,
			planId: textSchema,
			versionPrMerge: optional(versionPrMergeSchema),
			start: optional(Boolean$1),
			force: optional(Boolean$1)
		}),
		response: executionView
	}),
	executionsGet: route({
		method: "POST",
		path: "/api/executions/get",
		auth: "admin",
		idempotent: true,
		request: executionRef,
		response: executionView
	}),
	executionsBinaries: route({
		method: "POST",
		path: "/api/executions/binaries",
		auth: "admin",
		idempotent: true,
		request: executionRef,
		response: binaryProgress
	}),
	executionsProgress: route({
		method: "POST",
		path: "/api/executions/progress",
		auth: "admin",
		idempotent: true,
		request: executionRef,
		response: executionProgress
	}),
	executionsApprovalReadiness: route({
		method: "POST",
		path: "/api/executions/approval-readiness",
		auth: "admin",
		idempotent: true,
		request: executionRef,
		response: approvalReadiness
	}),
	executionsCancel: route({
		method: "POST",
		path: "/api/executions/cancel",
		auth: "admin",
		idempotent: true,
		request: mutableStruct({
			...executionRef.fields,
			scope: optional(Literals(["release", "finish"]))
		}),
		response: executionView
	}),
	executionsPublish: route({
		method: "POST",
		path: "/api/executions/publish",
		auth: "admin",
		idempotent: true,
		request: mutableStruct({
			...executionRef.fields,
			sourceSha: refined(textSchema, (value) => approvalShaPattern.test(value), "Expected a lowercase commit SHA with 7 to 40 hexadecimal characters"),
			force: optional(Boolean$1),
			queue: optional(Boolean$1)
		}),
		response: executionView
	}),
	executionsBackfill: route({
		method: "POST",
		path: "/api/executions/backfill",
		auth: "admin",
		idempotent: true,
		request: mutableStruct({
			...executionRef.fields,
			operation: operationName
		}),
		response: executionView
	}),
	executionsRecover: route({
		method: "POST",
		path: "/api/executions/recover",
		auth: "admin",
		idempotent: false,
		request: mutableStruct({
			...executionRef.fields,
			recovery: Literals(recoveryActions),
			tagSnapshot: optional(textSchema)
		}),
		response: executionView
	}),
	executionsRecoverySetupPreview: route({
		method: "POST",
		path: "/api/executions/recovery-setup/preview",
		auth: "admin",
		idempotent: true,
		request: executionRef,
		response: mutableStruct({
			branch: textSchema,
			file: textSchema,
			head: shaSchema,
			ready: Boolean$1
		})
	}),
	executionsRecoverySetupApply: route({
		method: "POST",
		path: "/api/executions/recovery-setup/apply",
		auth: "admin",
		idempotent: false,
		request: mutableStruct({
			...executionRef.fields,
			head: shaSchema,
			delivery: Literals(["direct", "pull-request"])
		}),
		response: mutableStruct({
			url: textSchema,
			delivery: Literals(["direct", "pull-request"]),
			autoMerge: Boolean$1
		})
	}),
	executionsChecks: route({
		method: "POST",
		path: "/api/executions/checks",
		auth: "admin",
		idempotent: false,
		request: mutableStruct({
			...executionRef.fields,
			choice: Literals(checkChoices)
		}),
		response: executionView
	}),
	cliSessionsRevoke: route({
		method: "POST",
		path: "/api/cli-sessions/revoke",
		auth: "admin",
		idempotent: true,
		request: mutableStruct({ id: textSchema }),
		response: acknowledged
	}),
	cliSessionsRevokeAll: route({
		method: "POST",
		path: "/api/cli-sessions/revoke-all",
		auth: "admin",
		idempotent: true,
		request: none,
		response: acknowledged
	}),
	authenticatorsOptions: route({
		method: "POST",
		path: "/api/authenticators/options",
		auth: "admin",
		idempotent: false,
		request: authenticatorChallengeRequest,
		response: securityChallenge
	}),
	authenticatorsVerify: route({
		method: "POST",
		path: "/api/authenticators/verify",
		auth: "admin",
		idempotent: false,
		request: mutableStruct({
			id: textSchema,
			response: Unknown
		}),
		response: securityProof
	}),
	authenticatorsRemove: route({
		method: "POST",
		path: "/api/authenticators/remove",
		auth: "elevated",
		idempotent: false,
		request: mutableStruct({
			id: textSchema,
			proof
		}),
		response: looseStruct({ removed: Boolean$1 })
	}),
	watchedPackagesAdd: route({
		method: "POST",
		path: "/api/watched-packages/add",
		auth: "admin",
		idempotent: true,
		request: watchInput,
		response: acknowledged
	}),
	watchedPackagesRemove: route({
		method: "POST",
		path: "/api/watched-packages/remove",
		auth: "admin",
		idempotent: true,
		request: watchInput,
		response: acknowledged
	}),
	notificationsSubscription: route({
		method: "POST",
		path: "/api/notifications/subscription",
		auth: "admin",
		idempotent: true,
		request: subscriptionInput,
		response: acknowledged
	}),
	notificationsSave: route({
		method: "POST",
		path: "/api/notifications/save",
		auth: "admin",
		idempotent: false,
		request: mutableStruct({ destination: destinationInput }),
		response: looseStruct({ id: String$1 })
	}),
	notificationsRemove: route({
		method: "POST",
		path: "/api/notifications/remove",
		auth: "admin",
		idempotent: true,
		request: mutableStruct({ id: textSchema }),
		response: acknowledged
	}),
	credentialsReplace: route({
		method: "POST",
		path: "/api/credentials/replace",
		auth: "admin",
		idempotent: false,
		request: mutableStruct({
			alias: textSchema,
			value: textSchema,
			policy: optional(CredentialPolicy),
			expectedVersion: optional(NullOr(Finite.check(isInt()))),
			expectedGeneration: optional(textSchema)
		}),
		response: looseStruct({ version: Finite })
	}),
	credentialsRename: route({
		method: "POST",
		path: "/api/credentials/rename",
		auth: "elevated",
		idempotent: false,
		request: mutableStruct({
			alias: credentialAlias,
			newAlias: credentialAlias,
			...reviewedCredential,
			proof
		}),
		response: looseStruct({ renamed: Boolean$1 })
	}),
	credentialsReveal: route({
		method: "POST",
		path: "/api/credentials/reveal",
		auth: "elevated",
		idempotent: false,
		request: mutableStruct({
			alias: textSchema,
			proof
		}),
		response: looseStruct({
			value: String$1,
			version: Finite
		})
	}),
	credentialsDeliverSecrets: route({
		method: "POST",
		path: "/api/credentials/deliver-secrets",
		auth: "elevated",
		idempotent: false,
		request: mutableStruct({
			alias: textSchema,
			proof
		}),
		response: mutableArray(looseStruct({
			id: String$1,
			state: Literals(secretDeliveryStates)
		}))
	}),
	credentialsGrantRegistry: route({
		method: "POST",
		path: "/api/credentials/grant/registry",
		auth: "elevated",
		idempotent: false,
		request: mutableStruct({
			target: RegistryGrantTarget,
			proof
		}),
		response: looseStruct({ granted: Boolean$1 })
	}),
	credentialsGrantWorkflow: route({
		method: "POST",
		path: "/api/credentials/grant/workflow",
		auth: "elevated",
		idempotent: false,
		request: mutableStruct({
			target: WorkflowGrantTarget,
			...reviewedCredential,
			proof
		}),
		response: looseStruct({ granted: Boolean$1 })
	}),
	credentialsGrant: route({
		method: "POST",
		path: "/api/credentials/grant",
		auth: "elevated",
		idempotent: false,
		request: mutableStruct({
			selection: mutableStruct({
				...GrantApproval.fields,
				repositoryId: id
			}),
			...reviewedCredential,
			proof
		}),
		response: looseStruct({ granted: Boolean$1 })
	}),
	grantsRevoke: route({
		method: "POST",
		path: "/api/grants/revoke",
		auth: "elevated",
		idempotent: false,
		request: mutableStruct({
			grantId: textSchema,
			proof
		}),
		response: looseStruct({ revoked: Boolean$1 })
	}),
	changes: route({
		method: "GET",
		path: "/api/v1/changes",
		auth: "admin",
		idempotent: true,
		request: mutableStruct({
			since: numberFromInput.check(isInt()).check(isGreaterThanOrEqualTo(0)),
			repositoryId: optional(numberFromInput.pipe(decodeTo(id)))
		}),
		response: changesResponse
	}),
	adminReindex: route({
		method: "POST",
		path: "/api/v1/admin/reindex",
		auth: "elevated",
		idempotent: true,
		request: mutableStruct({
			repositoryId: optional(id),
			proof
		}),
		response: mutableStruct({ queued: Finite.check(isInt()).check(isGreaterThanOrEqualTo(0)) })
	}),
	workflowToken: route({
		method: "POST",
		path: "/api/workflow/token",
		auth: "workflow-token",
		idempotent: false,
		request: mutableStruct({
			permissions: optional(requestedPermissions),
			repository: optional(refined(String$1, validRepository, "Expected a repository in owner/name form")),
			purpose: optional(Literals(tokenPurposes)),
			includeBotIdentity: optional(Boolean$1),
			identity: optional(Boolean$1),
			executionId: optional(executionIdentifier)
		}),
		response: looseStruct({
			token: String$1,
			bot: optional(looseStruct({
				login: String$1,
				id: Finite,
				email: String$1
			}))
		})
	}),
	workflowStart: route({
		method: "POST",
		path: "/api/workflow/start",
		auth: "workflow",
		idempotent: true,
		request: mutableStruct({
			stream: streamNameSchema,
			version: String$1.check(isMinLength(1))
		}),
		response: executionView
	}),
	workflowBegin: route({
		method: "POST",
		path: "/api/workflow/begin",
		auth: "workflow",
		idempotent: true,
		request: Union([mutableStruct({ executionId: executionIdentifier }), mutableStruct({
			stream: streamNameSchema,
			operation: optional(operationName),
			version: optional(textSchema)
		})]),
		response: workflowBeginView
	}),
	workflowPrepared: route({
		method: "POST",
		path: "/api/workflow/prepared",
		auth: "workflow",
		idempotent: true,
		request: mutableStruct({
			executionId: executionIdentifier,
			files: mutableArray(Union([
				strictStruct({
					path: textSchema,
					content: textSchema
				}),
				strictStruct({
					path: textSchema,
					oid: shaSchema
				}),
				strictStruct({
					path: textSchema,
					splice: spliceSchema.check(makeFilter((s) => !s.artifact))
				}),
				strictStruct({
					path: textSchema,
					artifact: artifactRefSchema
				})
			]))
		}),
		response: Union([preparationResultSchema, mutableStruct({ unchanged: Literal(true) })])
	}),
	workflowReport: route({
		method: "POST",
		path: "/api/workflow/report",
		auth: "workflow",
		idempotent: true,
		request: mutableStruct({
			executionId: executionIdentifier,
			publications: optional(mutableArray(reportedPublicationSchema)),
			artifacts: optional(mutableArray(reportedArtifactSchema))
		}),
		response: executionView
	}),
	workflowCredentials: route({
		method: "POST",
		path: publishRunnerPaths.credentials,
		auth: "workflow",
		idempotent: true,
		request: mutableStruct({
			executionId: optional(executionIdentifier),
			aliases: mutableArray(credentialAlias),
			auth: optional(Boolean$1),
			ecosystem: optional(Literals(["npm", "cargo"])),
			registry: optional(CredentialRequest),
			purl: optional(textSchema),
			registryToken: optional(Literal(true))
		}),
		response: mutableRecord(String$1, String$1)
	}),
	workflowTriage: route({
		method: "POST",
		path: "/api/workflow/triage",
		auth: "workflow",
		idempotent: true,
		request: mutableStruct({}),
		response: mutableStruct({ key: NonEmptyString })
	}),
	workflowPromoteRefs: route({
		method: "POST",
		path: "/api/workflow/promote-refs",
		auth: "workflow",
		idempotent: true,
		request: Union([mutableStruct({
			kind: Literal("actions"),
			artifact: mutableStruct({
				id,
				digest: textSchema
			})
		}), mutableStruct({ kind: Literal("aliases") })]),
		response: NullOr(refPlanSchema)
	}),
	workflowRefsPlan: route({
		method: "POST",
		path: "/api/workflow/refs-plan",
		auth: "workflow",
		idempotent: true,
		request: mutableStruct({
			executionId: executionIdentifier,
			artifact: optional(mutableStruct({
				id,
				digest: textSchema
			})),
			files: optional(mutableArray(mutableStruct({
				path: textSchema,
				before: String$1,
				after: String$1,
				encoding: optional(Literal("base64")),
				mode: optional(Literals(gitFileModes))
			})))
		}),
		response: refPlanSchema
	}),
	workflowRefsComplete: route({
		method: "POST",
		path: "/api/workflow/refs-complete",
		replacedBy: "/api/workflow/refs-plan",
		auth: "workflow",
		idempotent: true,
		request: strictStruct({
			executionId: executionIdentifier,
			versionTag: optional(strictStruct({
				name: textSchema,
				oid: shaSchema,
				commit: shaSchema
			}))
		}),
		response: refPlanSchema
	}),
	workflowPublishRelease: route({
		method: "POST",
		path: "/api/workflow/publish-release",
		deprecatedPath: "/api/workflow/release",
		auth: "workflow",
		idempotent: true,
		request: mutableStruct({ executionId: executionIdentifier }),
		response: executionView
	}),
	workflowPublishNext: route({
		method: "POST",
		path: publishRunnerPaths.next,
		auth: "workflow",
		idempotent: true,
		request: publishNextRequest,
		response: nextStep
	}),
	workflowPublishClaim: route({
		method: "POST",
		path: publishRunnerPaths.claim,
		auth: "workflow",
		idempotent: true,
		request: publishClaimRequest,
		response: claimStep
	}),
	workflowPublishReport: route({
		method: "POST",
		path: publishRunnerPaths.report,
		auth: "workflow",
		idempotent: true,
		request: publishReportRequest,
		response: reportStep
	})
};
function isRouteId(key) {
	return Object.hasOwn(routes, key);
}
Object.keys(routes).filter(isRouteId);
// packages/domain/src/publisher-auth.ts
const registryVariables = {
	npm: ["NODE_AUTH_TOKEN", "NPM_TOKEN"],
	cargo: ["CARGO_REGISTRY_TOKEN"],
	pypi: ["UV_PUBLISH_TOKEN"],
	nuget: ["NUGET_API_KEY"]
};
/** A workflow chooses a tool, never the environment variable that receives the token. */
function publisherAuth(tool) {
	switch (tool) {
		case "cargo": return {
			ecosystem: "cargo",
			variables: registryVariables.cargo
		};
		case "npm": return {
			ecosystem: "npm",
			variables: registryVariables.npm
		};
		case "bun": return {
			ecosystem: "npm",
			variables: ["NPM_CONFIG_TOKEN"]
		};
	}
}
// packages/kernel/src/http/body.ts
var ResponseReadError = class extends TaggedError("ResponseReadError") {};
TaggedError("BodyTooLarge");
const readFailure = (cause) => new ResponseReadError({ cause });
function cancelStream(cancel) {
	return tryPromise(cancel).pipe(interruptible, timeout("1 second"), ignore);
}
function scopedResponse(request) {
	return acquireRelease(request, (response) => {
		const body = response.body;
		return body ? cancelStream(() => body.cancel()) : void_;
	}, { interruptible: true });
}
function readBody(response, read) {
	return acquireUseRelease(try_({
		try: () => response.body?.getReader(),
		catch: readFailure
	}), read, (reader) => reader ? cancelStream(() => reader.cancel()).pipe(ensuring(sync(() => reader.releaseLock()))) : void_);
}
function responseText(response, options = {}) {
	return readBody(response, (reader) => gen(function* () {
		if (!reader) return "";
		const decoder = new TextDecoder();
		let text = "";
		let remaining = options.maxBytes ?? 1e400;
		for (;;) {
			if (remaining <= 0) return text + decoder.decode();
			const chunk = yield* tryPromise({
				try: () => reader.read(),
				catch: readFailure
			});
			if (chunk.done) return text + decoder.decode();
			const bytes = remaining < chunk.value.byteLength ? chunk.value.subarray(0, remaining) : chunk.value;
			remaining -= bytes.byteLength;
			text += decoder.decode(bytes, { stream: true });
		}
	}));
}
function responseJson(response) {
	return responseText(response).pipe(flatMap((text) => try_({
		try: () => JSON.parse(text),
		catch: readFailure
	})));
}
// packages/kernel/src/http/http-date.ts
const months = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec"
];
const month = months.join("|");
const time = String.raw`(\d{2}):(\d{2}):(\d{2})`;
const imfFixdate = re2(String.raw`^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), (\d{2}) (${month}) (\d{4}) ${time} GMT$`);
const rfc850Date = re2(String.raw`^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (\d{2})-(${month})-(\d{2}) ${time} GMT$`);
const asctimeDate = re2(String.raw`^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (${month}) ([ \d]\d) ${time} (\d{4})$`);
const latest = 864e13;
const fiftyYears = Date.UTC(2050, 0) - Date.UTC(2e3, 0);
function instant(year, monthName, day, hour, minute, second) {
	const index = months.indexOf(monthName);
	const date = Number(day.trim());
	const at = Date.UTC(year, index, date, Number(hour), Number(minute), Number(second));
	const check = new Date(Date.UTC(year, index, date));
	if (check.getUTCFullYear() !== year || check.getUTCMonth() !== index || check.getUTCDate() !== date || Number(hour) > 23 || Number(minute) > 59 || Number(second) > 60) return void 0;
	return at;
}
function parseHttpDate(value, now) {
	const imf = imfFixdate.exec(value);
	if (imf) {
		const [, day = "", name = "", year = "", hour = "", minute = "", second = ""] = imf;
		return instant(Number(year), name, day, hour, minute, second);
	}
	const rfc850 = rfc850Date.exec(value);
	if (rfc850) {
		const [, day = "", name = "", year = "", hour = "", minute = "", second = ""] = rfc850;
		const century = Math.floor(new Date(now).getUTCFullYear() / 100) * 100;
		const at = instant(century + Number(year), name, day, hour, minute, second);
		if (at === void 0 || at <= now + fiftyYears) return at;
		return instant(century - 100 + Number(year), name, day, hour, minute, second);
	}
	const asctime = asctimeDate.exec(value);
	if (asctime) {
		const [, name = "", day = "", hour = "", minute = "", second = "", year = ""] = asctime;
		return instant(Number(year), name, day, hour, minute, second);
	}
}
function parseRetryAfter(value, now) {
	const field = value.trim();
	const at = re2(/^\d+$/).test(field) ? now + Number(field) * 1e3 : parseHttpDate(field, now);
	return at !== void 0 && at <= latest ? at : void 0;
}
// packages/kernel/src/http/json-requests.ts
function isJson(response) {
	return (response.headers.get("content-type") ?? "").split(";")[0]?.trim() === "application/json";
}
function bearerHeaders(token) {
	return {
		Authorization: `Bearer ${token}`,
		"Content-Type": "application/json"
	};
}
// packages/kernel/src/http/retry.ts
const TransientBackoff = Reference("beepboopbot/kernel/TransientBackoff", { defaultValue: () => (delay) => exponential(delay) });
function retryTransient(options) {
	return (effect) => gen(function* () {
		const backoff = yield* TransientBackoff;
		return yield* effect.pipe(retry({
			schedule: backoff(options.delay),
			times: Math.max(0, options.attempts - 1),
			while: options.while
		}));
	});
}
// packages/actions/src/protocol.ts
const modes = [
	"start",
	"begin",
	"prepared",
	"report",
	"credentials",
	"triage",
	"refs-plan",
	"publish-release",
	"token"
];
const modeRoutes = {
	start: routes.workflowStart,
	begin: routes.workflowBegin,
	prepared: routes.workflowPrepared,
	report: routes.workflowReport,
	credentials: routes.workflowCredentials,
	triage: routes.workflowTriage,
	"refs-plan": routes.workflowRefsPlan,
	"publish-release": routes.workflowPublishRelease,
	token: routes.workflowToken
};
var ActionFailure = class extends TaggedError("ActionFailure") {};
function actionFailure(message) {
	return new ActionFailure({ message });
}
const fail = failWith(actionFailure);
const refuse = rejectWith(actionFailure);
const attempt = attemptWith(actionFailure);
const attemptAsync = awaitWith(actionFailure);
function parseMode(value) {
	const mode = modes.find((candidate) => candidate === value);
	return mode ? succeed$1(mode) : refuse("Unknown Beepboop action mode");
}
function executionIdFrom(environment) {
	return environment.EXECUTION_ID || environment.BEEPBOOP_EXECUTION_ID || void 0;
}
function required(environment, name) {
	const value = environment[name];
	return value ? succeed$1(value) : refuse(`${name} is required`);
}
function json(source) {
	return attempt(() => JSON.parse(source));
}
const permissionInput = re2(/^permission-([a-z]+(?:-[a-z]+)*)$/);
const defaultTokenPermissions = {
	contents: "write",
	pull_requests: "write"
};
function tokenPurpose(value) {
	const purpose = tokenPurposes.find((candidate) => candidate === value);
	return purpose ? succeed$1(purpose) : refuse(`Unknown token purpose ${value}`);
}
function permissionInputs(environment) {
	return gen$1(function* () {
		const inputs = yield* record(yield* json(environment.INPUTS || "{}"));
		const separate = [];
		for (const [input, level] of Object.entries(inputs)) {
			if (!level || !(input.startsWith("permission-") || input.startsWith("permission_"))) continue;
			const name = permissionInput.exec(input)?.[1];
			if (!name) return yield* refuse(`Invalid Action input ${input}. Use hyphens, as in permission-pull-requests`);
			separate.push([name.replaceAll("-", "_"), level]);
		}
		if (separate.length && environment.PERMISSIONS) return yield* refuse("Set either permissions or the permission-* inputs");
		if (separate.length) return Object.fromEntries(separate);
		if (environment.PERMISSIONS) {
			const permissions = yield* record(yield* json(environment.PERMISSIONS));
			if (Object.hasOwn(permissions, "pull-requests")) return yield* refuse("Use the GitHub App permission pull_requests in permissions JSON");
			return permissions;
		}
		const { TOKEN_REPOSITORY, GITHUB_REPOSITORY } = environment;
		return TOKEN_REPOSITORY && TOKEN_REPOSITORY.toLowerCase() !== GITHUB_REPOSITORY?.toLowerCase() ? { contents: "read" } : defaultTokenPermissions;
	});
}
function publication(value, now) {
	return gen$1(function* () {
		const entry = yield* record(value);
		if (entry.outcome !== "rate-limited") return value;
		const field = yield* text(entry.retryAfter);
		const retryAfter = parseRetryAfter(field, now) ?? (re2(/^\d+$/).test(field.trim()) ? NaN : Date.parse(field));
		if (Number.isNaN(retryAfter)) return yield* refuse("A rate-limited publication needs a Retry-After value");
		return {
			...entry,
			retryAfter: new Date(retryAfter).toISOString()
		};
	});
}
function credentialInputs(environment) {
	return gen$1(function* () {
		const publisher = publisherAuth(environment.PUBLISHER);
		if (environment.PUBLISHER && !publisher) return yield* refuse("Unsupported publisher");
		const variables = {};
		if (environment.REGISTRY) {
			if (environment.ALIASES || environment.EXECUTION_ID || environment.PURL) return yield* refuse("Use registry without aliases, an execution ID or a purl");
			const registry = yield* json(environment.REGISTRY);
			const body = yield* decode(modeRoutes.credentials.request, {
				aliases: [],
				registry
			});
			if (!body.registry) return yield* refuse("Missing registry request");
			const { ecosystem } = body.registry;
			if (publisher && publisher.ecosystem !== ecosystem) return yield* refuse(`Unsupported publisher for ${ecosystem}`);
			variables.token = publisher?.variables ?? registryVariables[ecosystem];
			return {
				body,
				variables
			};
		}
		const executionId = executionIdFrom(environment);
		if (!environment.ALIASES) {
			const body = {
				aliases: [],
				auth: true,
				...executionId ? { executionId } : {},
				...publisher ? { ecosystem: publisher.ecosystem } : {}
			};
			if (publisher?.ecosystem !== "cargo") variables.npm = publisher?.variables ?? registryVariables.npm;
			if (publisher?.ecosystem !== "npm") variables.cargo = registryVariables.cargo;
			return {
				body,
				variables
			};
		}
		if (publisher) return yield* refuse("Use aliases without a publisher");
		return {
			body: yield* decode(modeRoutes.credentials.request, {
				executionId,
				aliases: yield* json(environment.ALIASES)
			}),
			variables: void 0
		};
	});
}
function requestBody(mode, environment, now) {
	const executionId = executionIdFrom(environment);
	return gen$1(function* () {
		switch (mode) {
			case "start": return {
				stream: yield* required(environment, "STREAM"),
				version: yield* required(environment, "VERSION")
			};
			case "begin": return executionId ? { executionId } : {
				stream: environment.STREAM,
				...environment.OPERATION ? { operation: environment.OPERATION } : {},
				...environment.VERSION ? { version: environment.VERSION } : {}
			};
			case "prepared": {
				const path = yield* required(environment, "PREPARED_FILE");
				return yield* json(yield* attempt(() => readFileSync(path, "utf8")));
			}
			case "report": {
				const publications = yield* array(yield* json(environment.PUBLICATIONS || "[]"));
				return {
					executionId,
					publications: yield* all(publications.map((entry) => publication(entry, now))),
					artifacts: yield* array(yield* json(environment.ARTIFACTS || "[]"))
				};
			}
			case "credentials": return (yield* credentialInputs(environment)).body;
			case "triage": return {};
			case "refs-plan": {
				const paths = yield* all((yield* array(yield* json(environment.DISTRIBUTION_PATHS || "[]"))).map(text));
				if (environment.DISTRIBUTION_ARTIFACT_ID || environment.DISTRIBUTION_ARTIFACT_DIGEST) {
					if (paths.length) return yield* refuse("Use either distribution paths or an artifact");
					const id = Number(yield* required(environment, "DISTRIBUTION_ARTIFACT_ID"));
					const digest = yield* required(environment, "DISTRIBUTION_ARTIFACT_DIGEST");
					if (!validDistributionArtifact(id, digest)) return yield* refuse("Invalid distribution artifact ID or SHA-256 digest");
					return {
						executionId,
						artifact: {
							id,
							digest
						}
					};
				}
				if (paths.length === 0) return { executionId };
				const root = yield* required(environment, "GITHUB_WORKSPACE");
				const files = yield* all(paths.map((path) => gen$1(function* () {
					if (!validDistributionPath(path)) return yield* refuse("Invalid distribution path");
					const parts = path.split("/");
					for (let index = 1; index < parts.length; index++) if (!(yield* attempt(() => lstatSync(join(root, ...parts.slice(0, index))))).isDirectory()) return yield* refuse("Distribution directories must not be symlinks");
					const status = yield* attempt(() => lstatSync(join(root, path)));
					if (!status.isFile()) return yield* refuse("Distribution paths must be regular files");
					const listed = spawnSync("git", [
						"ls-tree",
						"--name-only",
						"HEAD",
						"--",
						path
					], {
						cwd: root,
						encoding: "utf8"
					});
					if (listed.status !== 0) return yield* refuse("Could not read the reviewed source tree");
					let before = "";
					if (listed.stdout.trim()) {
						const original = spawnSync("git", ["show", `HEAD:${path}`], {
							cwd: root,
							maxBuffer: 67108864
						});
						if (original.status !== 0) return yield* refuse("Could not read the reviewed distribution file");
						before = original.stdout.toString("base64");
					}
					return {
						path,
						before,
						encoding: "base64",
						mode: gitFileModeOf(status.mode),
						after: yield* attempt(() => readFileSync(join(root, path)).toString("base64"))
					};
				})));
				return {
					executionId,
					files
				};
			}
			case "publish-release": return { executionId };
			case "token": return {
				permissions: yield* permissionInputs(environment),
				...environment.TOKEN_REPOSITORY ? { repository: environment.TOKEN_REPOSITORY } : {},
				...environment.TOKEN_PURPOSE ? { purpose: yield* tokenPurpose(environment.TOKEN_PURPOSE) } : {},
				includeBotIdentity: true,
				...executionId ? { executionId } : {}
			};
		}
	});
}
const failureEnvelope = looseStruct({
	error: optional(String$1),
	problem: optional(looseStruct({
		code: optional(String$1),
		reason: optional(Unknown)
	}))
});
function failureOf(response) {
	const prefix = `Beepboop request failed: HTTP ${response.status}`;
	if (!isJson(response)) return succeed({
		message: prefix,
		retryable: false
	});
	return responseJson(response).pipe(orElseSucceed(() => void 0), map((body) => {
		const envelope = safeDecode(failureEnvelope, body);
		if (!envelope.success) return {
			message: prefix,
			retryable: false
		};
		const { error } = envelope.data;
		const code = envelope.data.problem?.code;
		return {
			message: `${prefix}${code ? ` ${code}` : ""}${error ? `: ${error}` : ""}`,
			retryable: code === "upstream",
			...code === "upstream" && envelope.data.problem?.reason === "release-workflow-running" ? { waitingForRelease: true } : {}
		};
	}));
}
function retried(send, idempotent, attempts) {
	return gen(function* () {
		const response = yield* send;
		if (response.ok) {
			if (!isJson(response)) return yield* fail(`Beepboop answered HTTP ${response.status} without JSON`);
			return yield* responseJson(response).pipe(mapError(({ cause }) => cause instanceof SyntaxError ? actionFailure(`Beepboop answered HTTP ${response.status} with invalid JSON`) : new ActionFailure({
				message: errorMessage(cause),
				retryable: true
			})));
		}
		return yield* new ActionFailure(yield* failureOf(response));
	}).pipe(retryTransient({
		attempts,
		delay: 1e3,
		while: (error) => idempotent && error instanceof ActionFailure && error.retryable === true && !error.waitingForRelease
	}));
}
function exchange(route, send, attempts = 3) {
	const request = retried(send, route.idempotent, attempts);
	return (route.path === modeRoutes.begin.path ? request.pipe(retry({
		schedule: spaced("5 seconds").pipe(upTo({
			times: 24,
			duration: "2 minutes"
		})),
		while: (error) => error instanceof ActionFailure && error.waitingForRelease === true
	}), mapError((error) => error instanceof ActionFailure && error.waitingForRelease ? actionFailure("The release workflow is still running after two minutes. Re-run this job once it finishes.") : error)) : request).pipe(flatMap((body) => fromResult(decode(route.response, body)).pipe(map((response) => ({
		response,
		body
	})))));
}
// packages/host/src/main.ts
function message(error) {
	if (!(error instanceof Error)) return String(error);
	const parts = [];
	for (let current = error, depth = 0; current instanceof Error && depth < 8; depth++) {
		const text = current.message;
		if (text && !parts.some((part) => part.includes(text))) parts.push(text);
		current = current.cause;
	}
	return parts.join(": ");
}
function failureReport(cause) {
	if (hasDies(cause)) return pretty(cause);
	return cause.reasons.filter(isFailReason).map((reason) => message(reason.error)).join("\n") || pretty(cause);
}
function annotation(report) {
	return `::error::${report.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A")}`;
}
async function runMain(program) {
	const exit = await runPromiseExit(program);
	if (isSuccess$1(exit)) return;
	if (hasInterruptsOnly(exit.cause)) {
		process.exitCode = 130;
		return;
	}
	const report = failureReport(exit.cause);
	console.error(inGitHubActions() ? annotation(report) : report);
	process.exitCode = 1;
}
export { ActionFailure, artifactRefSchema, attempt, attemptAsync, bearerHeaders, claimStep, credentialInputs, deprecatedLedgerPackageChannel, digestHex, exchange, executionIdFrom, fail, failureOf, githubSecretNamePattern, isLockfile, ledgerManagers, modeRoutes, nextStep, parseMode, parseRetryAfter, prepareOperation, publishRunnerPaths, publisherAuth, refuse, registryVariables, releasedState, repositoryNameParts, repositoryNamePattern, requestBody, required, responseJson, retried, retryTransient, runMain, scopedResponse, settledStep, validRepository, workflowBeginPlannedEditView };

//# sourceMappingURL=main-60237fd8.js.map