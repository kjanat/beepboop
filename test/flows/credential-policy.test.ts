import { expect, test } from 'bun:test';
import {
	CredentialPolicy,
	CredentialRequest,
	eligible,
	permits,
	permitsBootstrapCredential,
	RegistryPermission,
	selectCredential,
	withinPermissions,
} from '@/domain/credential-policy.ts';
import { decodeSync, safeDecode } from '@/kernel/schema/structs.ts';

const now = 1_767_225_600_000;
const npmRead = { ecosystem: 'npm', package: '@example/tool', access: 'read' } as const;
const npmWrite = { ...npmRead, access: 'write' } as const;

test('a fixed bootstrap offer requires a usable token for the exact remaining scope', () => {
	const policy = { ecosystem: 'cargo', packageAccess: 'write', packages: ['widget', 'widget-cli'] } as const;
	const token = { ...policy, packages: [...policy.packages] };
	expect(permitsBootstrapCredential(token, 'cargo', ['widget', 'widget-cli'], now)).toBe(true);
	expect(permitsBootstrapCredential(token, 'cargo', ['widget'], now)).toBe(false);
	expect(permitsBootstrapCredential(token, 'cargo', ['widget', 'other'], now)).toBe(false);
	expect(permitsBootstrapCredential({ ...token, packageAccess: 'read' }, 'cargo', token.packages, now)).toBe(false);
	expect(permitsBootstrapCredential({ ...token, expiresAt: now }, 'cargo', token.packages, now)).toBe(false);
	expect(permitsBootstrapCredential({ ...token, packages: ['*'] }, 'cargo', ['widget'], now)).toBe(false);
	expect(permitsBootstrapCredential(token, 'npm', token.packages, now)).toBe(false);
	expect(permitsBootstrapCredential({ expiresAt: now }, 'cargo', ['widget'], now)).toBe(false);
	expect(permitsBootstrapCredential(undefined, 'cargo', ['widget'], now)).toBe(true);
	expect(permitsBootstrapCredential(undefined, 'cargo', [], now)).toBe(false);
});

test('policy metadata accepts IPv4 and IPv6 networks and rejects invalid values without stripping fields', () => {
	const policy = {
		ecosystem: 'npm',
		description: 'Used to read package metadata',
		expiresAt: now,
		allowedIpRanges: ['192.0.2.0/24', '2001:db8::/32'],
		packageAccess: 'read',
		packages: ['example', '@example/tool'],
	} satisfies CredentialPolicy;
	expect(decodeSync(CredentialPolicy, policy)).toEqual(policy);
	for (const invalid of [
		{ packageAccess: 'publish' },
		{ allowIpRanges: ['192.0.2.0/24'] },
		{ allowedIpRanges: ['192.0.2.0/33'] },
		{ allowedIpRanges: ['2001:db8::/129'] },
		{ allowedIpRanges: ['2001:db8:::1/128'] },
		{ allowedIpRanges: ['192.0.2.0'] },
		{ allowedIpRanges: ['192.0.2.12/24'] },
		{ expiresAt: '2026-01-01' },
		{ expiresAt: 1.5 },
		{ expiresAt: Infinity },
		{ expiresAt: 8_640_000_000_000_001 },
		{ packages: ['@example/*'] },
		{ scopes: ['example'] },
		{ organizations: ['*'] },
	]) {
		expect(safeDecode(CredentialPolicy, { ...policy, ...invalid }).success).toBe(false);
	}
});

test('requests name exactly one target and npm alone supports organization access', () => {
	const org = { ecosystem: 'npm', organization: 'example', access: 'write' } as const;
	expect(decodeSync(CredentialRequest, npmRead)).toEqual(npmRead);
	expect(decodeSync(CredentialRequest, org)).toEqual(org);
	for (const request of [
		{ ecosystem: 'npm', access: 'read' },
		{ ...org, package: '@example/tool' },
		{ ...org, ecosystem: 'cargo' },
		{ ...org, access: 'stage' },
		{ ecosystem: 'cargo', package: 'tool', access: 'stage' },
		{ ...npmRead, package: '*' },
		{ ...npmRead, package: '@example' },
		{ ...npmRead, ecosystem: 'cargo' },
	]) {
		expect(safeDecode(CredentialRequest, request).success).toBe(false);
	}
	for (const policy of [
		{ packageAccess: 'stage' },
		{ packages: ['@example/tool'] },
		{ scopes: ['@example'] },
		{ organizationAccess: 'read' },
		{ organizations: ['example'] },
	]) {
		expect(safeDecode(CredentialPolicy, { ecosystem: 'cargo', ...policy }).success).toBe(false);
	}
	expect(safeDecode(CredentialPolicy, { description: 'General key' }).success).toBe(true);
	expect(safeDecode(CredentialPolicy, { packageAccess: 'read', packages: ['tool'] }).success).toBe(false);
});

test('package permissions require an explicit ecosystem, target and access and stop at expiration', () => {
	const base = { ecosystem: 'npm', packageAccess: 'read', packages: ['@example/tool'] } as const;
	const exact = { ...base, packages: [...base.packages] };
	expect(eligible(exact, npmRead, now)).toBe(true);
	expect(eligible(exact, npmWrite, now)).toBe(false);
	expect(eligible(exact, { ...npmRead, package: '@example/other' }, now)).toBe(false);
	expect(eligible({ ecosystem: 'npm', packages: exact.packages }, npmRead, now)).toBe(false);
	expect(eligible({ ecosystem: 'npm', packageAccess: 'write' }, npmRead, now)).toBe(false);
	expect(eligible({ packageAccess: 'write', packages: ['*'] }, npmRead, now)).toBe(false);
	expect(eligible({ ...exact, expiresAt: now + 1 }, npmRead, now)).toBe(true);
	expect(eligible({ ...exact, expiresAt: now }, npmRead, now)).toBe(false);
	expect(eligible({ ...exact, expiresAt: now - 1 }, npmRead, now)).toBe(false);

	const stage = { ecosystem: 'npm', packageAccess: 'stage', scopes: ['@example'] } satisfies CredentialPolicy;
	expect(eligible(stage, { ...npmRead, access: 'stage' }, now)).toBe(true);
	expect(eligible(stage, npmWrite, now)).toBe(false);
	expect(eligible(stage, { ...npmRead, package: '@example2/tool' }, now)).toBe(false);
	expect(eligible(stage, { ...npmRead, package: 'example' }, now)).toBe(false);
	const cargo = { ecosystem: 'cargo', packageAccess: 'write', packages: ['*'] } satisfies CredentialPolicy;
	for (const access of ['read', 'write'] as const) {
		expect(eligible(cargo, { ecosystem: 'cargo', package: 'tool', access }, now)).toBe(true);
	}
	expect(eligible(cargo, npmRead, now)).toBe(false);
});

test('package and npm organization permissions authorize targets independently', () => {
	const org = { ecosystem: 'npm', organization: 'example', access: 'read' } as const;
	const organizationGrant = {
		ecosystem: 'npm',
		organizationAccess: 'write',
		organizations: ['example'],
	} satisfies CredentialPolicy;
	const packageGrant = { ecosystem: 'npm', packageAccess: 'write', packages: ['*'] } satisfies CredentialPolicy;
	expect(eligible(organizationGrant, org, now)).toBe(true);
	expect(eligible(organizationGrant, { ...org, organization: 'other' }, now)).toBe(false);
	expect(eligible(organizationGrant, npmRead, now)).toBe(false);
	expect(eligible(packageGrant, org, now)).toBe(false);
	expect(eligible(packageGrant, npmRead, now)).toBe(true);
});

test('registry permissions accept exactly one package, scope or organization', () => {
	const scope = { ecosystem: 'npm', scope: '@example', access: 'stage' } as const;
	const packages = { ecosystem: 'cargo', package: '*', access: 'write' } as const;
	expect(decodeSync(RegistryPermission, scope)).toEqual(scope);
	expect(decodeSync(RegistryPermission, packages)).toEqual(packages);
	expect(safeDecode(CredentialRequest, scope).success).toBe(false);
	expect(safeDecode(CredentialRequest, packages).success).toBe(false);
	for (const invalid of [
		{ ...scope, package: '@example/tool' },
		{ ...scope, organization: 'example' },
		{ ...scope, scope: '@example/*' },
		{ ...scope, scope: '*' },
		{ ...scope, ecosystem: 'cargo', access: 'write' },
		{ ...scope, ecosystem: 'npm', scope: undefined, organization: 'example' },
		{ ...packages, access: 'stage' },
	]) {
		expect(safeDecode(RegistryPermission, invalid).success).toBe(false);
	}
});

test('a permission covers concrete requests in its ecosystem, target and access', () => {
	const stagedScope = { ecosystem: 'npm', scope: '@example', access: 'stage' } as const;
	const stagedPackage = { ...npmRead, access: 'stage' } as const;
	const organization = { ecosystem: 'npm', organization: 'example', access: 'read' } as const;
	expect(permits(stagedScope, stagedPackage)).toBe(true);
	expect(permits(stagedScope, npmRead)).toBe(true);
	expect(permits(stagedScope, npmWrite)).toBe(false);
	expect(permits(stagedScope, { ...npmRead, package: '@example2/tool' })).toBe(false);
	expect(permits(stagedScope, organization)).toBe(false);
	expect(permits(npmRead, stagedPackage)).toBe(false);
	expect(permits(npmWrite, stagedPackage)).toBe(true);
	expect(permits(npmWrite, { ...npmRead, package: '@example/other' })).toBe(false);
	expect(permits(organization, { ...organization, organization: 'other' })).toBe(false);
	expect(permits({ ...npmWrite, package: '*' }, npmWrite)).toBe(true);
	expect(permits({ ...npmWrite, package: '*' }, organization)).toBe(false);
	expect(permits({ ecosystem: 'cargo', package: '*', access: 'write' }, npmWrite)).toBe(false);
});

test('every effective authority of a raw token must be covered by the workflow grants', () => {
	const scoped = { ecosystem: 'npm', scope: '@example', access: 'write' } as const;
	const exact = { ecosystem: 'npm', package: 'standalone', access: 'write' } as const;
	const org = { ecosystem: 'npm', organization: 'team', access: 'read' } as const;
	const wildcard = { ecosystem: 'npm', package: '*', access: 'write' } as const;
	const policy = {
		ecosystem: 'npm',
		packageAccess: 'write',
		packages: ['@example/tool', exact.package],
		scopes: [scoped.scope],
		organizationAccess: 'read',
		organizations: [org.organization],
	} satisfies CredentialPolicy;

	expect(withinPermissions(policy, [scoped, exact, org])).toBe(true);
	expect(withinPermissions(policy, [wildcard, org])).toBe(true);
	expect(withinPermissions(policy, [scoped, org])).toBe(false);
	expect(withinPermissions(policy, [scoped, exact])).toBe(false);
	expect(withinPermissions(policy, [npmWrite, exact, org])).toBe(false);
	expect(withinPermissions(policy, [scoped, { ...exact, access: 'stage' }, org])).toBe(false);
	expect(withinPermissions(policy, [scoped, { ...exact, ecosystem: 'cargo' }, org])).toBe(false);
	expect(withinPermissions({ ...policy, organizations: ['team', 'other'] }, [scoped, exact, org])).toBe(false);
	expect(withinPermissions({ ...policy, organizationAccess: 'write' }, [scoped, exact, org])).toBe(false);
	expect(withinPermissions({ ...policy, packages: ['*'] }, [scoped, exact, org])).toBe(false);
	expect(withinPermissions({ ...policy, packageAccess: 'stage' }, [scoped, exact, org])).toBe(true);
	expect(withinPermissions({ ...policy, packageAccess: 'none' }, [org])).toBe(true);
	expect(withinPermissions({}, [scoped, exact, org])).toBe(false);
});

test('selecting a token for a scope requires coverage of the entire scope', () => {
	const scope = { ecosystem: 'npm', scope: '@example', access: 'write' } as const;
	const candidates = [
		{ alias: 'exact', policy: { ecosystem: 'npm', packageAccess: 'write', packages: ['@example/tool'] } },
		{ alias: 'read', policy: { ecosystem: 'npm', packageAccess: 'read', scopes: [scope.scope] } },
		{ alias: 'other', policy: { ecosystem: 'npm', packageAccess: 'write', scopes: ['@other'] } },
		{ alias: 'scope', policy: { ecosystem: 'npm', packageAccess: 'write', scopes: [scope.scope] } },
		{ alias: 'all', policy: { ecosystem: 'npm', packageAccess: 'write', packages: ['*'] } },
	] satisfies { alias: string; policy: CredentialPolicy }[];
	expect(selectCredential(candidates.slice(0, 3), scope, now)).toBeUndefined();
	expect(selectCredential(candidates.filter(({ alias }) => alias !== 'scope'), scope, now)).toBe('all');
	expect(selectCredential(candidates, scope, now)).toBe('scope');
	expect(selectCredential(candidates, { ecosystem: 'npm', package: '*', access: 'write' }, now)).toBe('all');
});

test('selection favors lower permissions and narrower coverage in a stable order', () => {
	const policies: { alias: string; policy?: CredentialPolicy }[] = [
		{ alias: 'unclassified' },
		{
			alias: 'expired',
			policy: { ecosystem: 'npm', packageAccess: 'read', packages: [npmRead.package], expiresAt: now },
		},
		{ alias: 'all', policy: { ecosystem: 'npm', packageAccess: 'read', packages: ['*', npmRead.package] } },
		{ alias: 'scope', policy: { ecosystem: 'npm', packageAccess: 'read', scopes: ['@example'] } },
		{ alias: 'write', policy: { ecosystem: 'npm', packageAccess: 'write', packages: [npmRead.package] } },
		{ alias: 'two', policy: { ecosystem: 'npm', packageAccess: 'read', packages: [npmRead.package, 'second'] } },
		{ alias: 'z-read', policy: { ecosystem: 'npm', packageAccess: 'read', packages: [npmRead.package] } },
		{ alias: 'a-read', policy: { ecosystem: 'npm', packageAccess: 'read', packages: [npmRead.package] } },
	];
	expect(selectCredential(policies, npmRead, now)).toBe('a-read');
	expect(selectCredential([...policies].reverse(), npmRead, now)).toBe('a-read');
	expect(selectCredential(policies, npmWrite, now)).toBe('write');
	expect(selectCredential(policies, { ...npmRead, package: '@example/other' }, now)).toBe('scope');
	expect(selectCredential(policies, { ...npmWrite, package: '@example/other' }, now)).toBeUndefined();
});
