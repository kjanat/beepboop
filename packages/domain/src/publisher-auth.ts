import type { LedgerManager } from '@/domain/publication-ledger-protocol.ts';

export const registryVariables = {
	npm: ['NODE_AUTH_TOKEN', 'NPM_TOKEN'],
	cargo: ['CARGO_REGISTRY_TOKEN'],
	pypi: ['UV_PUBLISH_TOKEN'],
} as const satisfies Record<LedgerManager, readonly string[]>;

/** A workflow chooses a tool, never the environment variable that receives the token. */
export function publisherAuth(tool: string) {
	switch (tool) {
		case 'cargo':
		case 'npm':
			return { ecosystem: tool, variables: registryVariables[tool] } as const;
		case 'bun':
			return { ecosystem: 'npm', variables: ['NPM_CONFIG_TOKEN'] } as const;
	}
}
