export const actionsPublicationSourcePaths = [
	'bun.lock',
	'bunfig.toml',
	'mise.toml',
	'package.json',
	'tsconfig.json',
	'packages/actions',
	'packages/contract',
	'packages/discovery',
	'packages/domain',
	'packages/github',
	'packages/host',
	'packages/kernel',
	'packages/publication',
	'src/tooling/actions',
	'src/tooling/runtime.ts',
] as const;

export const actionsRuntimeEntrypoints = [
	'changelog-notes',
	'client',
	'generate-homebrew',
	'generate-scoop',
	'generate-winget',
	'prepare',
	'publish',
	'pull-request',
	'upload-release-assets',
] as const;
