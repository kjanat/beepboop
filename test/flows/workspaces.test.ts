import { expect, test } from 'bun:test';
import { bearer } from '@root/test/support/http.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Effect, Schema, Struct } from 'effect';
import type { Contract, Decoded, Encoded, ValidationContext } from '@/kernel/schema/structs.ts';
import {
	decodeSync,
	looseStruct,
	mapped,
	mutableArray,
	mutableStruct,
	refined,
	safeDecode,
	schemaIssues,
	strictStruct,
	withValidation,
} from '@/kernel/schema/structs.ts';

let world: World;
eachWorld(created => {
	world = created;
});

const inventory = mutableStruct({
	inventory: mutableStruct({
		packages: mutableArray(mutableStruct({
			manager: Schema.String,
			name: Schema.String,
			manifest: Schema.String,
			publication: looseStruct({ kind: Schema.String }),
		})),
	}),
});
async function packages(files: Record<string, string>) {
	const repository = world.github.create('octo/workspace', files);
	const api = bearer(world, await world.cliSession());
	const discovered = await api('/api/repositories/discover', { repository: repository.name });
	expect(discovered.status).toBe(200);
	return decodeSync(inventory, discovered.body).inventory.packages.map(pkg => [
		pkg.manager,
		pkg.name,
		pkg.manifest,
		pkg.publication.kind,
		...(typeof pkg.publication.reason === 'string' ? [pkg.publication.reason] : []),
	]).sort((left, right) => String(left[2]).localeCompare(String(right[2])));
}

test('Cargo workspace members under vendor are discovered, with the path dependencies Cargo adds', async () => {
	expect(
		await packages({
			'Cargo.toml':
				`\
[workspace]
members = ["crates/*", "vendor/sqlparser"]
exclude = ["vendor/sqlparser/bench"]

[workspace.package]
version = "0.1.0"

[workspace.dependencies]
sqlparser = { package = "fsql-sqlparser", path = "vendor/sqlparser", version = "0.1.0" }
`,
			'crates/fsql/Cargo.toml':
				`\
[package]
name = "fsql"
version.workspace = true

[dependencies]
sqlparser = { workspace = true }
`,
			'vendor/sqlparser/Cargo.toml':
				`\
[package]
name = "fsql-sqlparser"
version.workspace = true

[dependencies]
sqlparser_derive = { path = "derive", version = "0.6.0", optional = true }

[dev-dependencies]
bench = { path = "bench" }
`,
			'vendor/sqlparser/derive/Cargo.toml':
				`\
[package]
name = "sqlparser_derive"
version = "0.6.0"
publish = false
`,
			'vendor/sqlparser/bench/Cargo.toml': `\
[package]
name = "sqlparser_bench"
version = "0.1.0"
`,
			'vendor/sqlparser/fuzz/Cargo.toml': `\
[package]
name = "fuzz"
version = "0.1.0"
`,
			'vendor/other/Cargo.toml': `\
[package]
name = "other"
version = "0.1.0"
`,
		}),
	).toEqual([
		['cargo', 'fsql', 'crates/fsql/Cargo.toml', 'registry'],
		['cargo', 'fsql-sqlparser', 'vendor/sqlparser/Cargo.toml', 'registry'],
		['cargo', 'sqlparser_derive', 'vendor/sqlparser/derive/Cargo.toml', 'excluded', 'publish-disabled'],
	]);
});

test('npm and Bun workspaces under vendor are discovered and unclaimed fixtures stay out', async () => {
	expect(
		await packages({
			'package.json': '{"name":"root","private":true,"workspaces":["vendor/*","!vendor/skipped"]}',
			'vendor/lib/package.json': '{"name":"vendored-lib","version":"1.0.0"}',
			'vendor/skipped/package.json': '{"name":"skipped","version":"1.0.0"}',
			'fixtures/demo/package.json': '{"name":"demo","version":"1.0.0"}',
		}),
	).toEqual([
		['npm', 'root', 'package.json', 'excluded', 'private'],
		['npm', 'vendored-lib', 'vendor/lib/package.json', 'registry'],
	]);
});

test('pnpm workspaces under fixtures are discovered', async () => {
	expect(
		await packages({
			'package.json': '{"name":"root","private":true}',
			'pnpm-workspace.yaml': `\
packages:
  - fixtures/published
`,
			'fixtures/published/package.json': '{"name":"published","version":"1.0.0"}',
			'fixtures/other/package.json': '{"name":"other","version":"1.0.0"}',
		}),
	).toEqual([
		['npm', 'published', 'fixtures/published/package.json', 'registry'],
		['npm', 'root', 'package.json', 'excluded', 'private'],
	]);
});

test('uv workspace members under testdata are discovered', async () => {
	expect(
		await packages({
			'pyproject.toml':
				`\
[project]
name = "root"
version = "1.0.0"

[tool.uv.workspace]
members = ["testdata/*"]
exclude = ["testdata/skipped"]
`,
			'testdata/bench/pyproject.toml': `\
[project]
name = "bench"
version = "1.0.0"
`,
			'testdata/skipped/pyproject.toml': `\
[project]
name = "skipped"
version = "1.0.0"
`,
		}),
	).toEqual([
		['pypi', 'root', 'pyproject.toml', 'registry'],
		['pypi', 'bench', 'testdata/bench/pyproject.toml', 'registry'],
	]);
});
