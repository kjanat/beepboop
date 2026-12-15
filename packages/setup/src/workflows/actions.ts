import type { Document, Scalar } from 'yaml';
import { visit } from 'yaml';
import { githubActionsYamlDocument } from '@/domain/parsing/yaml.ts';

export const actionRefs = {
	cratesAuth: 'rust-lang/crates-io-auth-action@v1',
	setupBun: 'oven-sh/setup-bun@v2',
	checkout: 'actions/checkout@v7',
	setupGo: 'actions/setup-go@v7',
	upload: 'actions/upload-artifact@v7',
	download: 'actions/download-artifact@v8',
	attest: 'actions/attest@v4',
	sbom: 'anchore/sbom-action@v0',
	mise: 'jdx/mise-action@v5',
	install: 'taiki-e/install-action@v2',
} as const;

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
	const body = rendered.replace(/\n+$/, '');
	return original.endsWith('\n') ? `${body}\n` : body;
}
