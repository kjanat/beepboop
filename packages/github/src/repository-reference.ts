import { Effect } from 'effect';
import gitUp from 'git-up';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { repositoryNamePattern } from '@/domain/repository-name.ts';
import { re2 } from '@/kernel/text/re2.ts';

export interface RepositoryReference {
	owner?: string;
	name: string;
}
function pathReference(pathname: string, allowSubpath: boolean): Required<RepositoryReference> | undefined {
	const [, owner, name, ...subpath] = pathname.replace(re2(/\/+$/), '').split('/');
	if (!owner || !name || (!allowSubpath && subpath.length)) return undefined;
	const repository = name.length > 4 ? name.replace(re2(/\.git$/i), '') : name;
	return repositoryNamePattern.test(`${owner}/${repository}`) ? { owner, name: repository } : undefined;
}

function githubHost(host: string): boolean {
	return ['github.com', 'www.github.com'].includes(host.toLowerCase());
}

function scpReference(value: string): Required<RepositoryReference> | undefined {
	// git-up also treats git@github.com/owner/repo as SSH; require the supported SCP form.
	if (!value.toLowerCase().startsWith('git@github.com:') || value.includes('#')) return undefined;
	try {
		const parsed = gitUp(value);
		if (
			parsed.protocol !== 'ssh' || parsed.resource.toLowerCase() !== 'github.com' || parsed.user.toLowerCase() !== 'git'
			|| parsed.hash || parsed.search
		) return undefined;
		return pathReference(parsed.pathname, false);
	} catch {
		return undefined;
	}
}

export function remoteRepositoryReference(input: string): Required<RepositoryReference> | undefined {
	const parsed = URL.parse(input);
	if (parsed && ['https:', 'http:', 'ssh:'].includes(parsed.protocol)) {
		if (!githubHost(parsed.hostname)) return undefined;
		return pathReference(parsed.pathname, true);
	}
	return scpReference(input.trim());
}

export function repositoryReference(input: string): Effect.Effect<RepositoryReference, DomainError> {
	const value = input.trim().replace(re2(/\/+$/), '');
	const shorthand = ['github.com/', 'www.github.com/'].some(prefix => value.toLowerCase().startsWith(prefix));
	const url = URL.parse(shorthand ? `https://${value}` : value);
	if (
		url && ['https:', 'http:'].includes(url.protocol)
		&& githubHost(url.hostname) && !url.username && !url.password && !url.port
	) {
		const located = pathReference(url.pathname, true);
		if (located) return Effect.succeed(located);
	}
	const scp = scpReference(value);
	if (scp) return Effect.succeed(scp);
	const parts = value.replace(re2(/\.git$/), '').split('/');
	if (parts.length === 1 && parts[0] && re2(/^[\w.-]+$/).test(parts[0])) return Effect.succeed({ name: parts[0] });
	const [owner, name] = parts;
	if (parts.length === 2 && repositoryNamePattern.test(value.replace(re2(/\.git$/), '')) && owner && name) {
		return Effect.succeed({ owner, name });
	}
	return Effect.fail(precondition('Enter a repository as name, owner/name or a GitHub URL'));
}
export function repositoryName(
	input: string,
	defaultOwner: Effect.Effect<string, DomainError>,
): Effect.Effect<string, DomainError> {
	return Effect.gen(function*() {
		const reference = yield* repositoryReference(input);
		return `${reference.owner ?? (yield* defaultOwner)}/${reference.name}`;
	});
}
