import type { LedgerManager } from '@/domain/publication-ledger-protocol.ts';

export const registryVariables = {
	npm: ['NODE_AUTH_TOKEN', 'NPM_TOKEN'],
	cargo: ['CARGO_REGISTRY_TOKEN'],
	pypi: ['UV_PUBLISH_TOKEN'],
	nuget: ['NUGET_API_KEY'],
} as const satisfies Record<LedgerManager, readonly string[]>;

/** A workflow chooses a tool, never the environment variable that receives the token. */
export function publisherAuth(tool: string | undefined) {
	switch (tool) {
		case 'cargo':
			return { ecosystem: 'cargo', variables: registryVariables.cargo } as const;
		case 'npm':
			return { ecosystem: 'npm', variables: registryVariables.npm } as const;
		case 'bun':
			return { ecosystem: 'npm', variables: ['NPM_CONFIG_TOKEN'] } as const;
	}
}
