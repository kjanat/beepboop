import type { Result } from 'effect';
import { Effect } from 'effect';
import type { Document, Scalar } from 'yaml';
import { visit } from 'yaml';
import { githubActionsYamlDocument } from '@/domain/parsing/yaml.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { re2 } from '@/kernel/text/re2.ts';

export const actionRepositories = {
	cratesAuth: 'rust-lang/crates-io-auth-action',
	nugetLogin: 'NuGet/login',
	setupBun: 'oven-sh/setup-bun',
	checkout: 'actions/checkout',
	setupGo: 'actions/setup-go',
	upload: 'actions/upload-artifact',
	download: 'actions/download-artifact',
	attest: 'actions/attest',
	sbom: 'anchore/sbom-action',
	mise: 'jdx/mise-action',
	install: 'taiki-e/install-action',
} as const;

/** The GitHub Actions variable with the nuget.org user who made the trusted publishing policy. */
export const nugetUserVariable = 'NUGET_USER';

export type ActionRef = (repository: string) => string;
export type ResolveAction = (repository: string) => Effect.Effect<string, DomainError>;

export function workflowRenderer(resolve: ResolveAction) {
	const resolved = new Map<string, string>();
	return Effect.fnUntraced(function*<A>(render: (ref: ActionRef) => Result.Result<A, DomainError>) {
		// Discover the actions actually generated, including conditional toolchains.
		// Only the second render can leave this function when any refs are missing.
		const missing = new Set<string>();
		const draft = yield* Effect.fromResult(render(repository => {
			const ref = resolved.get(repository);
			if (ref) return ref;
			missing.add(repository);
			return `${repository}@HEAD`;
		}));
		if (!missing.size) return draft;
		const refs = yield* Effect.forEach(
			missing,
			repository => resolve(repository).pipe(Effect.map(ref => [repository, ref] as const)),
			{ concurrency: 4 },
		);
		for (const [repository, ref] of refs) resolved.set(repository, ref);
		return yield* Effect.fromResult(render(repository => {
			const ref = resolved.get(repository);
			if (!ref) throw new Error(`Missing action reference for ${repository}`);
			return ref;
		}));
	});
}

export function renderWorkflow(document: Document): string {
	return document.toString({ lineWidth: 0 });
}

function endsInKeptBlock(rendered: string): boolean {
	const scalars: Scalar[] = [];
	visit(githubActionsYamlDocument(rendered), {
		Scalar(_, scalar) {
			scalars.push(scalar);
		},
	});
	const last = scalars.at(-1);
	return (last?.type === 'BLOCK_LITERAL' || last?.type === 'BLOCK_FOLDED')
		&& typeof last.value === 'string' && last.value.endsWith('\n\n');
}

export function matchEnding(rendered: string, original: string | undefined): string {
	if (original === undefined || endsInKeptBlock(rendered)) return rendered;
	const body = rendered.replace(re2(/\n+$/), '');
	return original.endsWith('\n') ? `${body}\n` : body;
}
