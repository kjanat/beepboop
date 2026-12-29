import { Effect } from 'effect';

export const actionVersions = new Map([
	['rust-lang/crates-io-auth-action', 'v1'],
	['NuGet/login', 'v1'],
	['oven-sh/setup-bun', 'v2'],
	['actions/checkout', 'v7'],
	['actions/setup-go', 'v7'],
	['actions/upload-artifact', 'v7'],
	['actions/download-artifact', 'v8'],
	['actions/attest', 'v4'],
	['anchore/sbom-action', 'v0'],
	['jdx/mise-action', 'v5'],
	['taiki-e/install-action', 'v2'],
]);

export function testActionRef(repository: string) {
	const version = actionVersions.get(repository);
	if (!version) throw new Error(`Unexpected action ${repository}`);
	return `${repository}@${version}`;
}

export const testActionMajor = (repository: string) => Effect.succeed(testActionRef(repository));
