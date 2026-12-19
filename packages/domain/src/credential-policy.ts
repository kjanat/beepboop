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

export const CredentialRequest = Schema.Union([
	strictStruct({
		ecosystem: Schema.Literal('npm'),
		access,
		package: packageName,
		organization: Schema.optional(Schema.Never),
	}),
	strictStruct({
		ecosystem: Schema.Literal('cargo'),
		access: Schema.Literals(['read', 'write']),
		package: cargoName,
		organization: Schema.optional(Schema.Never),
	}),
	strictStruct({
		ecosystem: Schema.Literal('npm'),
		access: Schema.Literals(['read', 'write']),
		organization: organizationName,
		package: Schema.optional(Schema.Never),
	}),
]);
export type CredentialRequest = typeof CredentialRequest.Type;

const accessPower = { none: 0, read: 1, stage: 2, write: 3 } as const;

export function eligible(policy: CredentialPolicy, request: CredentialRequest, now: number): boolean {
	if (policy.ecosystem !== request.ecosystem || credentialExpired(policy, now)) {
		return false;
	}
	if (request.organization !== undefined) {
		return request.ecosystem === 'npm' && request.package === undefined
			&& accessPower[policy.organizationAccess ?? 'none'] >= accessPower[request.access]
			&& (policy.organizations?.includes(request.organization) ?? false);
	}
	const name = request.package;
	if (name === undefined || !(accessPower[policy.packageAccess ?? 'none'] >= accessPower[request.access])) return false;
	if (policy.packages?.includes(name) || policy.packages?.includes('*')) return true;
	const scope = name.startsWith('@') ? name.split('/')[0] : undefined;
	return request.ecosystem === 'npm' && scope !== undefined && (policy.scopes?.includes(scope) ?? false);
}

function rank(policy: CredentialPolicy, request: CredentialRequest): readonly number[] {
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
	request: CredentialRequest,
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
