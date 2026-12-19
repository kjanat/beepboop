import { Result, Schema } from 'effect';
import { matchesPattern, mutableArray, refined, strictStruct, withValidation } from '@/kernel/schema/structs.ts';

const ecosystem = Schema.Literals(['npm', 'cargo']);
const access = Schema.Literals(['read', 'stage', 'write']);
const packageAccess = Schema.Literals(['none', 'read', 'stage', 'write']);
const organizationAccess = Schema.Literals(['none', 'read', 'write']);
const packageName = Schema.String.check(
	matchesPattern(/^(?:@[a-zA-Z0-9][a-zA-Z0-9._-]*\/)?[a-zA-Z0-9][a-zA-Z0-9._-]*$/),
);
const cargoName = Schema.String.check(matchesPattern(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/));
const organizationName = Schema.String.check(matchesPattern(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/));
const scopeName = Schema.String.check(matchesPattern(/^@[a-zA-Z0-9][a-zA-Z0-9._-]*$/));
const checkCargoName = Schema.is(cargoName);
// Effect's pinned CIDR decoder works in the browser, Worker, and CLI without a second IP parser.
// @effect-diagnostics-next-line unstableApiUsage:off
const decodeNetwork = Schema.decodeUnknownResult(Schema.IpNetworkFromString);
const ipRange = refined(
	Schema.String,
	value => Result.isSuccess(decodeNetwork(value)),
	'Expected an IPv4 or IPv6 CIDR network',
);
const epochMillis = Schema.Finite.check(Schema.isInt()).check(Schema.isGreaterThanOrEqualTo(0)).check(
	Schema.isLessThanOrEqualTo(8_640_000_000_000_000),
);

export const CredentialPolicy = withValidation(
	strictStruct({
		ecosystem: Schema.optional(ecosystem),
		expiresAt: Schema.optional(epochMillis),
		description: Schema.optional(Schema.String),
		allowedIpRanges: Schema.optional(mutableArray(ipRange)),
		packageAccess: Schema.optional(packageAccess),
		packages: Schema.optional(mutableArray(Schema.Union([Schema.Literal('*'), packageName]))),
		scopes: Schema.optional(mutableArray(scopeName)),
		organizationAccess: Schema.optional(organizationAccess),
		organizations: Schema.optional(mutableArray(organizationName)),
	}),
	(policy, ctx) => {
		if (policy.ecosystem === undefined) {
			for (const field of ['packageAccess', 'packages', 'scopes', 'organizationAccess', 'organizations'] as const) {
				if (policy[field] !== undefined) ctx.addIssue({ path: [field], message: 'Select a registry ecosystem' });
			}
		}
		if (policy.ecosystem !== 'cargo') return;
		if (policy.packageAccess === 'stage') {
			ctx.addIssue({ path: ['packageAccess'], message: 'Staged publishing requires npm' });
		}
		for (const [index, name] of (policy.packages ?? []).entries()) {
			if (name !== '*' && !checkCargoName(name)) {
				ctx.addIssue({ path: ['packages', index], message: 'Expected a Cargo package name' });
			}
		}
		if (policy.scopes?.length) ctx.addIssue({ path: ['scopes'], message: 'Package scopes require npm' });
		if (policy.organizationAccess === 'read' || policy.organizationAccess === 'write') {
			ctx.addIssue({ path: ['organizationAccess'], message: 'Organization access requires npm' });
		}
		if (policy.organizations?.length) {
			ctx.addIssue({ path: ['organizations'], message: 'Organizations require npm' });
		}
	},
);
export type CredentialPolicy = typeof CredentialPolicy.Type;

export function credentialExpired(policy: CredentialPolicy | undefined, now: number): boolean {
	return policy?.expiresAt !== undefined && policy.expiresAt <= now;
}

const npmPackageFields = {
	ecosystem: Schema.Literal('npm'),
	access,
	organization: Schema.optional(Schema.Never),
	scope: Schema.optional(Schema.Never),
};
const cargoPackageFields = {
	...npmPackageFields,
	ecosystem: Schema.Literal('cargo'),
	access: Schema.Literals(['read', 'write']),
};
const npmOrganization = strictStruct({
	ecosystem: Schema.Literal('npm'),
	access: Schema.Literals(['read', 'write']),
	organization: organizationName,
	package: Schema.optional(Schema.Never),
	scope: Schema.optional(Schema.Never),
});

export const CredentialRequest = Schema.Union([
	strictStruct({ ...npmPackageFields, package: packageName }),
	strictStruct({ ...cargoPackageFields, package: cargoName }),
	npmOrganization,
]);
export type CredentialRequest = typeof CredentialRequest.Type;

export const RegistryPermission = Schema.Union([
	strictStruct({ ...npmPackageFields, package: Schema.Union([Schema.Literal('*'), packageName]) }),
	strictStruct({ ...cargoPackageFields, package: Schema.Union([Schema.Literal('*'), cargoName]) }),
	strictStruct({ ...npmPackageFields, package: Schema.optional(Schema.Never), scope: scopeName }),
	npmOrganization,
]);
export type RegistryPermission = typeof RegistryPermission.Type;

const accessPower = { none: 0, read: 1, stage: 2, write: 3 } as const;

function packageScope(name: string): string | undefined {
	return name.startsWith('@') ? name.split('/')[0] : undefined;
}

type RegistryTarget = Pick<RegistryPermission, 'package' | 'scope' | 'organization'>;

function coversTarget(
	permission: RegistryPermission,
	ecosystem: RegistryPermission['ecosystem'],
	access: RegistryPermission['access'],
	target: RegistryTarget,
): boolean {
	if (permission.ecosystem !== ecosystem || !(accessPower[permission.access] >= accessPower[access])) return false;
	if (target.organization !== undefined) return permission.organization === target.organization;
	if (target.scope !== undefined) return permission.package === '*' || permission.scope === target.scope;
	const name = target.package;
	return name !== undefined && (permission.package === '*' || permission.package === name
		|| (permission.scope !== undefined && permission.scope === packageScope(name)));
}

export function permits(permission: RegistryPermission, request: CredentialRequest): boolean {
	return coversTarget(permission, request.ecosystem, request.access, request);
}

export function withinPermissions(policy: CredentialPolicy, permissions: readonly RegistryPermission[]): boolean {
	const { ecosystem } = policy;
	if (ecosystem === undefined) return false;
	const covers = (access: RegistryPermission['access'], target: RegistryTarget) =>
		permissions.some(permission => coversTarget(permission, ecosystem, access, target));
	const packageLevel = policy.packageAccess ?? 'none';
	const organizationLevel = policy.organizationAccess ?? 'none';
	return (packageLevel === 'none' || (
		(policy.packages ?? []).every(name => covers(packageLevel, { package: name }))
		&& (policy.scopes ?? []).every(scope => covers(packageLevel, { scope }))
	)) && (organizationLevel === 'none' || (
		(policy.organizations ?? []).every(organization => covers(organizationLevel, { organization }))
	));
}

export function eligible(policy: CredentialPolicy, request: RegistryPermission, now: number): boolean {
	if (policy.ecosystem !== request.ecosystem || credentialExpired(policy, now)) {
		return false;
	}
	if (request.organization !== undefined) {
		return request.ecosystem === 'npm' && request.package === undefined
			&& accessPower[policy.organizationAccess ?? 'none'] >= accessPower[request.access]
			&& (policy.organizations?.includes(request.organization) ?? false);
	}
	if (!(accessPower[policy.packageAccess ?? 'none'] >= accessPower[request.access])) return false;
	if (request.scope !== undefined) {
		return (policy.packages?.includes('*') ?? false) || (policy.scopes?.includes(request.scope) ?? false);
	}
	const name = request.package;
	if (name === undefined) return false;
	if (policy.packages?.includes(name) || policy.packages?.includes('*')) return true;
	const scope = packageScope(name);
	return request.ecosystem === 'npm' && scope !== undefined && (policy.scopes?.includes(scope) ?? false);
}

export function permitsBootstrapCredential(
	policy: CredentialPolicy | undefined,
	ecosystem: RegistryPermission['ecosystem'],
	packages: readonly string[],
	now: number,
): boolean {
	if (!packages.length || credentialExpired(policy, now)) return false;
	// Legacy setup grants freeze the package scope even when the alias has no registry policy.
	if (!policy?.ecosystem) return true;
	const permissions = packages.map(name => ({ ecosystem, access: 'write' as const, package: name }));
	return permissions.every(permission => eligible(policy, permission, now)) && withinPermissions(policy, permissions);
}

function rank(policy: CredentialPolicy, request: RegistryPermission): readonly number[] {
	const packages = new Set(policy.packages);
	const scopes = new Set(policy.scopes);
	const organizations = new Set(policy.organizations);
	const packagesPower = accessPower[policy.packageAccess ?? 'none'];
	const organizationsPower = accessPower[policy.organizationAccess ?? 'none'];
	const unlimitedPackages = Number(packages.has('*'));
	const packageBreadth = [unlimitedPackages, scopes.size, packages.size];
	// Prefer the minimum requested permission, then narrower scopes and less unrelated authority.
	return request.organization === undefined
		? [packagesPower, ...packageBreadth, organizationsPower, organizations.size, policy.expiresAt ?? Infinity]
		: [organizationsPower, organizations.size, packagesPower, ...packageBreadth, policy.expiresAt ?? Infinity];
}

export function selectCredential(
	candidates: readonly { alias: string; policy?: CredentialPolicy }[],
	request: RegistryPermission,
	now: number,
): string | undefined {
	const eligibleCandidates = candidates.flatMap(({ alias, policy }) =>
		policy && eligible(policy, request, now) ? [{ alias, rank: rank(policy, request) }] : []
	);
	eligibleCandidates.sort((a, b) => {
		for (const [index, value] of a.rank.entries()) {
			const other = b.rank[index];
			if (other !== undefined && value !== other) return value < other ? -1 : 1;
		}
		return a.alias < b.alias ? -1 : Number(a.alias > b.alias);
	});
	return eligibleCandidates[0]?.alias;
}
