import { expect, test } from 'bun:test';
import { Effect } from 'effect';
import { discover } from '@/discovery/domain/discover.ts';
import type { Snapshot } from '@/domain/inventory.ts';
import { fileSource } from '@/domain/version-tags.ts';
import { npmManager } from '@/publication/registries/npm.ts';
import { planRelease } from '@/release/domain/planning/managers.ts';

const root = `\
{
\t"name": "app",
\t"version": "1.2.3",
\t"keywords": ["x509", "pem"],
\t"dependencies": { "lib": "^1.2.3" },
\t"files": ["dist", "CHANGELOG.md"]
}
`;
const lib = `\
{
  "name": "lib",
  "version": "1.2.3",
  "files": ["dist"]
}
`;
const site = `\
{
  "name": "site",
  "private": true,
  "devDependencies": { "lib": "~1.2.3" }
}
`;

function snapshot(): Snapshot {
	const files = { 'package.json': root, 'packages/lib/package.json': lib, 'site/package.json': site };
	return {
		repository: { id: 1, name: 'example/app', defaultBranch: 'master' },
		sha: 'a'.repeat(40),
		files,
		paths: Object.keys(files),
	};
}

test('npm version and dependency edits change only the edited values', async () => {
	const source = snapshot();
	const planned = await Effect.runPromise(planRelease(source, discover(source, ['npm']), { version: '1.3.0' }));
	const after = new Map(planned.edits.map(edit => [edit.path, edit.after]));
	expect(after.get('package.json')).toBe(
		root.replace('"version": "1.2.3"', '"version": "1.3.0"').replace('"lib": "^1.2.3"', '"lib": "^1.3.0"'),
	);
	expect(after.get('packages/lib/package.json')).toBe(lib.replace('"version": "1.2.3"', '"version": "1.3.0"'));
	expect(after.get('site/package.json')).toBe(site.replace('"lib": "~1.2.3"', '"lib": "~1.3.0"'));
});

test('npm, JSON versionFiles and lockfile edits preserve the BOM and surrounding text', async () => {
	const files = {
		'package.json': '\uFEFF{"name":"app","version":"1.2.3","description":"keep\uFEFFthis"}\r\n',
		'package-lock.json':
			'\uFEFF{"name":"app","lockfileVersion":3,"version":"1.2.3","packages":{"":{"version":"1.2.3"}}}\r\n',
	};
	const source = { ...snapshot(), files, paths: Object.keys(files) };
	const inventory = discover(source, ['npm']);
	expect(inventory.packages.map(pkg => pkg.name)).toEqual(['app']);
	const planned = await Effect.runPromise(planRelease(source, inventory, { version: '1.3.0' }, undefined, undefined, [
		{ path: 'package.json', format: 'json', key: ['version'], template: '{version}' },
	]));
	expect(planned.edits).toEqual(expect.arrayContaining(
		Object.entries(files).map(([path, before]) => ({ path, before, after: before.replaceAll('1.2.3', '1.3.0') })),
	));
});

test('an npm manifest without a version gets one line and keeps the rest of its text', async () => {
	const { editVersion } = npmManager;
	if (!editVersion) throw new Error('the npm adapter edits versions');
	const edit = (before: string) =>
		Effect.runPromise(
			editVersion({ source: fileSource('package.json', 'version'), before, version: '2.0.0', packages: [] }),
		);
	expect(
		await edit(`\
{
\t"name": "a",
\t"files": ["a", "b"]
}
`),
	).toBe(
		`\
{
\t"name": "a",
\t"version": "2.0.0",
\t"files": ["a", "b"]
}
`,
	);
	expect(
		await edit(`\
{\r
  "files": ["a", "b"]\r
}\r
`),
	).toBe(
		`\
{\r
  "files": ["a", "b"],\r
  "version": "2.0.0"\r
}\r
`,
	);
	expect(await edit('{}\n')).toBe(`\
{
  "version": "2.0.0"
}
`);
});
