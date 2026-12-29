import { expect, test } from 'bun:test';
import { Effect } from 'effect';
import {
	binaryCandidates,
	cargoBinaryNames,
	goMainSources,
	unixDependencies,
} from '@/discovery/domain/analysis/binary-candidates.ts';
import { unsettableVersion } from '@/discovery/domain/analysis/go-version.ts';
import { discover } from '@/discovery/domain/discover.ts';
import { buildSnapshot } from '@/discovery/snapshot/builder.ts';
import type { BinaryBuild, BinaryCandidate, VersionDeclaration } from '@/domain/binary-platforms.ts';
import { candidateOf, leftOut, supportedTargets, unconfigured } from '@/domain/binary-platforms.ts';
import type { Snapshot } from '@/domain/inventory.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { binaryRelease } from '@/setup/suggest.ts';

function snapshot(files: Record<string, string>, extra: string[] = []): Snapshot {
	return {
		repository: { id: 1, name: 'octo/example', defaultBranch: 'master' },
		sha: 'a'.repeat(40),
		files,
		paths: [...Object.keys(files), ...extra],
	};
}
function candidates(files: Record<string, string>, extra: string[] = []) {
	const source = snapshot(files, extra);
	return binaryCandidates(source, discover(source));
}

test('a crate with src/main.rs or a [[bin]] target proposes each binary for every platform', () => {
	expect(candidates({
		'Cargo.toml': `\
[package]
name = "tool"
version = "1.0.0"
edition = "2024"

[[bin]]
name = "helper"
path = "src/helper.rs"
`,
	}, ['src/main.rs'])).toEqual([
		{
			package: 'pkg:cargo/tool',
			build: { toolchain: 'cargo', name: 'helper', manifest: 'Cargo.toml', asset: '{name}-{rust.target}{ext}' },
			targets: supportedTargets('cargo'),
		},
		{
			package: 'pkg:cargo/tool',
			build: { toolchain: 'cargo', name: 'tool', manifest: 'Cargo.toml', asset: '{name}-{rust.target}{ext}' },
			targets: supportedTargets('cargo'),
		},
	]);
	expect(candidates({
		'Cargo.toml': `\
[package]
name = "library"
version = "1.0.0"
`,
	}, ['src/lib.rs'])).toEqual([]);
});

test('an unpublished workspace crate discovers its conventional Cargo binaries', () => {
	const manifest = 'crates/wit-cli/Cargo.toml';
	const found = candidates({
		'Cargo.toml': `\
[workspace]
members = ["crates/*"]
[workspace.package]
edition = "2024"
`,
		[manifest]: `\
[package]
name = "wit-cli"
version = "0.0.0"
edition.workspace = true
publish = false
`,
	}, [
		'crates/wit-cli/src/bin/wit.rs',
		'crates/wit-cli/src/bin/inspect/main.rs',
		'crates/wit-cli/src/bin/inspect/helper.rs',
		'crates/wit-cli/src/bin/.ignored.rs',
		'crates/wit-cli/examples/example.rs',
	]);
	expect(found.map(({ build }) => [build.name, build.toolchain === 'cargo' ? build.manifest : undefined])).toEqual([
		['wit', manifest],
		['inspect', manifest],
	]);
});

test('Cargo binary autodiscovery respects manifest targets and the edition default', () => {
	const names = (edition: string, config = '') =>
		cargoBinaryNames(
			snapshot({
				'Cargo.toml': `\
[package]
name = "tool"
version = "1.0.0"
${edition}${config}
[[bin]]
name = "renamed"
path = "./src/bin/old.rs"
[[bin]]
name = "declared"
`,
			}, ['src/main.rs', 'src/bin/old.rs', 'src/bin/declared.rs', 'src/bin/helper/main.rs']),
			'Cargo.toml',
		);
	expect(names('')).toEqual(['renamed', 'declared']);
	expect(names('', 'autobins = true\n')).toEqual(['renamed', 'declared', 'tool', 'helper']);
	expect(names('edition = "2024"\n')).toEqual(['renamed', 'declared', 'tool', 'helper']);
	expect(names('edition = "2024"\n', 'autobins = false\n')).toEqual(['renamed', 'declared']);
});

test('an unconditional Unix-only dependency leaves out the Windows targets and says why', () => {
	const [candidate] = candidates({
		'Cargo.toml': `\
[package]
name = "tool"
version = "1.0.0"

[dependencies]
nix = "0.30"
`,
	}, ['src/main.rs']);
	expect(candidate?.targets).toEqual(supportedTargets('cargo').filter(target => !target.startsWith('windows-')));
	expect(candidate?.reason).toBe('tool depends on nix, which build only for Unix');
	expect(candidate && leftOut(candidate)).toBe(
		'tool leaves out Windows: tool depends on nix, which build only for Unix.',
	);
});

test('rustix limits targets only with features beyond its Windows support, and target dependencies stay out', () => {
	const tool = (dependencies: string) =>
		snapshot({
			'Cargo.toml': `\
[package]
name = "tool"
version = "1.0.0"

${dependencies}`,
		}, ['src/main.rs']);
	expect(unixDependencies(
		tool(`\
[dependencies]
rustix = { version = "1", features = ["net"] }
`),
		'Cargo.toml',
	))
		.toEqual([]);
	expect(
		unixDependencies(
			tool(`\
[dependencies]
rustix = { version = "1", features = ["process", "fs"] }
`),
			'Cargo.toml',
		),
	)
		.toEqual(['rustix (fs, process)']);
	expect(unixDependencies(
		tool(`\
[target.'cfg(unix)'.dependencies]
nix = "0.30"
`),
		'Cargo.toml',
	)).toEqual([]);
});

test('Go main packages under cmd and at the module root are proposed, internal, testdata and nested modules are not', () => {
	const found = candidates({
		'go.mod': `\
module github.com/octo/example

go 1.26
`,
		'tools/go.mod': 'module tools\n',
	}, [
		'main.go',
		'cmd/client/main.go',
		'internal/gen/main.go',
		'cmd/testdata/fixture/main.go',
		'tools/lint/main.go',
	]);
	expect(
		found.filter(candidate => candidate.package === 'pkg:golang/github.com/octo/example').map(candidate =>
			candidate.build
		),
	)
		.toEqual([
			{ toolchain: 'go', name: 'example', module: '.', package: '.', asset: '{name}-{go.os}-{go.arch}{ext}' },
			{ toolchain: 'go', name: 'client', module: '.', package: './cmd/client', asset: '{name}-{go.os}-{go.arch}{ext}' },
		]);
});

test('a package-level main.version that -X cannot set is reported with its type, others are not', () => {
	const cases: [string, VersionDeclaration | undefined][] = [
		['var version = "dev"', undefined],
		['var version string', undefined],
		['var version string = `dev`', undefined],
		['var version = string(build)', undefined],
		['var version = commit()', undefined],
		[
			`\
var version = &cli.Command{
\tName: "version",
}`,
			{ kind: 'var', type: '*cli.Command' },
		],
		['var version cli.Command', undefined],
		['var version Unknown', undefined],
		['var version int', { kind: 'var', type: 'int' }],
		['var version *string', { kind: 'var', type: '*string' }],
		['var version any', { kind: 'var', type: 'any' }],
		['var version = []string{"a"}', { kind: 'var', type: '[]string' }],
		['var version = 3', { kind: 'var', type: 'int' }],
		['var version = 1.5', { kind: 'var', type: 'float64' }],
		["var version = 'v'", { kind: 'var', type: 'rune' }],
		['var version = true', { kind: 'var', type: 'bool' }],
		[
			`\
var (
\tcommit = "abc"
\tversion = 2
)`,
			{ kind: 'var', type: 'int' },
		],
		[
			`\
var (
\tcommit string
\tversion string
)`,
			undefined,
		],
		['var commit, version = "abc", 7', { kind: 'var', type: 'int' }],
		['var commit, version = pair()', undefined],
		['const version = "dev"', { kind: 'const' }],
		[
			`\
const (
\tname = "tool"
\tversion = "dev"
)`,
			{ kind: 'const' },
		],
		[
			`\
var version =
\t3`,
			{ kind: 'var', type: 'int' },
		],
		[
			`\
func main() {
\tprintln()
\tvar version = 1
\t_ = version
}`,
			undefined,
		],
		['var name = "a;var version = true;" // ;var version = true', undefined],
		[
			`\
/*;var version = true;*/
var raw = \`;var version = true;\``,
			undefined,
		],
		[
			`\
var name = 1 /*
*/var version = true`,
			{ kind: 'var', type: 'bool' },
		],
		['type version struct{}', undefined],
		['var version = info{}.String()', undefined],
		['var version = []string{"1.0"}[0]', undefined],
		['var version = -1', { kind: 'var', type: 'int' }],
		['var version = -1.5', { kind: 'var', type: 'float64' }],
		[
			`\
var x = 1.
var version = 2`,
			{ kind: 'var', type: 'int' },
		],
		['var version (string)', undefined],
		[
			`\
type V = string
var version V`,
			undefined,
		],
		[
			`\
type (
\tV = string
)
var version V`,
			undefined,
		],
		[
			`\
type V string
var version V`,
			{ kind: 'var', type: 'V' },
		],
		[
			`\
type A = string
type B = A
var version B`,
			undefined,
		],
		[
			`\
type A = (string)
var version A`,
			undefined,
		],
		[
			`\
type A = (int)
var version A`,
			{ kind: 'var', type: 'A' },
		],
		[
			`\
type A = int
type B = A
var version B`,
			{ kind: 'var', type: 'B' },
		],
		[
			`\
type A = B
type B = A
var version A`,
			undefined,
		],
		[
			`\
const true = "dev"
var version = true`,
			undefined,
		],
		[
			`\
var (
\tfalse = "dev"
)
var version = false`,
			undefined,
		],
		[
			`\
type bool = string
var version = true`,
			{ kind: 'var', type: 'bool' },
		],
		[
			`\
type chanñ = string
var version chanñ`,
			undefined,
		],
		['var version = ñ{}', { kind: 'var', type: 'ñ' }],
	];
	for (const [source, expected] of cases) {
		expect([
			source,
			unsettableVersion([[
				'main.go',
				`\
package main

${source}
`,
			]]),
		]).toEqual([
			source,
			expected && { ...expected, file: 'main.go' },
		]);
	}
});

test('Go files outside the main package build do not decide main.version, and aliases resolve across files', () => {
	const declared = `\
package main

var version = 1
`;
	expect(unsettableVersion([[
		'gen.go',
		`\
//go:build ignore

${declared}`,
	]])).toBeUndefined();
	expect(unsettableVersion([[
		'gen.go',
		`\
// +build ignore

${declared}`,
	]])).toBeUndefined();
	expect(
		unsettableVersion([
			[
				'a_tools.go',
				`\
//go:build tools

${declared}`,
			],
			[
				'main.go',
				`\
package main

var version string
`,
			],
		]),
	).toBeUndefined();
	expect(unsettableVersion([[
		'version.go',
		`\
// +build linux

${declared}`,
	]])).toBeUndefined();
	expect(unsettableVersion([[
		'gen.go',
		`\
\t//go:build ignore

${declared}`,
	]])).toBeUndefined();
	expect(unsettableVersion([[
		'main.go',
		`\
package  /* p */  main

var version = 1
`,
	]])).toEqual({
		kind: 'var',
		type: 'int',
		file: 'main.go',
	});
	expect(
		unsettableVersion([
			[
				'main.go',
				`\
package main

var version V
`,
			],
			[
				'types.go',
				`\
//go:build windows

package main

type V struct{}
`,
			],
		]),
	).toBeUndefined();
	for (
		const source of [
			`\
package main

// #include <stdio.h>
import "C"

var version = 1
`,
			`\
package main

import (
\t"fmt"
\t"C"
)

var version = 1
`,
			`\
package main

import("C")

var version = 1
`,
			`\
package main

import "C" // C bindings

var version = 1
`,
			`\
package main

import "C"/* C */

var version = 1
`,
			`\
package main
import /* bindings */ "C"
var version = 1
`,
			`\
package main

import (
\t"fmt" /* x */; _ "C"
)

var version = 1
`,
			`\
package main

import "\\x43"

var version = 1
`,
			`\
package main

import \`C\`

var version = 1
`,
			`\
package main

import
"C"

var version = 1
`,
			`\
package main

import /*
*/ "C"

var version = 1
`,
		]
	) {
		expect([source, unsettableVersion([['cgo.go', source], ['main.go', 'package main\n']])]).toEqual([
			source,
			undefined,
		]);
	}
	for (
		const source of [
			`\
package main

import "Cfg"

var version = 1
`,
			`\
package main

var s = \`
import "C"
\`

var version = 1
`,
		]
	) {
		expect([source, unsettableVersion([['main.go', source]])]).toEqual([source, {
			kind: 'var',
			type: 'int',
			file: 'main.go',
		}]);
	}
	const shadows: [string, string, string][] = [
		['var version int', 'types_windows.go', 'type int = string'],
		['var version = true', 'types_windows.go', 'const true = "dev"'],
		[
			'var version = true',
			'shadow.go',
			`\
const
true = "dev"`,
		],
		[
			'var version int',
			'shadow.go',
			`\
type
int = string`,
		],
		[
			'var version = true',
			'shadow.go',
			`\
var
true = "dev"`,
		],
		[
			'var version = false',
			'shadow.go',
			`\
const
(
\tfalse = "dev"
)`,
		],
		[
			'var version = true',
			'shadow.go',
			`\
var ñvar = 1
var x = ñvar
const true = "dev"`,
		],
		[
			'var version = true',
			'shadow.go',
			`\
var xñ = 1
var y = xñ
const true = "dev"`,
		],
		[
			'var version = true',
			'shadow.go',
			`\
var éif = 1
var z = éif
const true = "dev"`,
		],
		['var version = true', 'shadow.go', 'const ñ, true = "a", "dev"'],
	];
	for (const [version, file, declaration] of shadows) {
		expect([
			declaration,
			unsettableVersion([
				[
					'main.go',
					`\
package main

${version}
`,
				],
				[
					file,
					`\
package main

${declaration}
`,
				],
			]),
		]).toEqual([declaration, undefined]);
	}
	expect(
		[
			`\
package main

var version int
`,
			`\
package main

var version = true
`,
			`\
package main

var version = 1
`,
		].map(source => unsettableVersion([['main.go', source], ['bindata.go', undefined]])),
	).toEqual([undefined, undefined, { kind: 'var', type: 'int', file: 'main.go' }]);
	for (const file of ['version_windows.go', 'v_linux_arm64.go', 'cmd/x/version_amd64.go']) {
		expect([file, unsettableVersion([[file, declared]])]).toEqual([file, undefined]);
	}
	for (const file of ['linux.go', 'version_tools.go', 'cmd/x_windows/version.go']) {
		expect([file, unsettableVersion([[file, declared]])]).toEqual([file, { kind: 'var', type: 'int', file }]);
	}
	expect(unsettableVersion([[
		'doc.go',
		`\
package other

var version = 1
`,
	]])).toBeUndefined();
	expect(unsettableVersion([['main.go', declared]])).toEqual({ kind: 'var', type: 'int', file: 'main.go' });
	expect(
		unsettableVersion([
			[
				'main.go',
				`\
package main

var version V
`,
			],
			[
				'types.go',
				`\
package main

type V = string
`,
			],
		]),
	).toBeUndefined();
	expect(goMainSources(['go.mod', 'main.go', 'gen.go', '_old.go', '.#main.go', 'cmd/_x/main.go'])).toEqual([
		'main.go',
		'gen.go',
	]);
});

test('a Go binary names the file that declares an unsettable main.version', () => {
	const source: Snapshot = {
		...snapshot({
			'go.mod': `\
module github.com/octo/example

go 1.26
`,
		}, [
			'cmd/tool/main.go',
			'cmd/tool/version.go',
			'cmd/other/main.go',
		]),
		goSources: {
			'cmd/tool/main.go': `\
package main

func main() {}
`,
			'cmd/tool/version.go': `\
package main

const version = "dev"
`,
			'cmd/other/main.go': `\
package main

var version = "dev"

func main() {}
`,
		},
	};
	expect(
		binaryCandidates(source, discover(source)).map(candidate => [candidate.build.name, candidate.unsettableVersion]),
	)
		.toEqual([['tool', { kind: 'const', file: 'cmd/tool/version.go' }], ['other', undefined]]);
});

test('a Go package with an unread or symlinked source leaves main.version = true unresolved', () => {
	const source: Snapshot = {
		...snapshot({
			'go.mod': `\
module github.com/octo/example

go 1.26
`,
		}, [
			'cmd/read/main.go',
			'cmd/unread/main.go',
			'cmd/unread/bindata.go',
			'cmd/linked/main.go',
		]),
		links: ['cmd/linked/shared.go'],
		goSources: {
			'cmd/read/main.go': `\
package main

var version = true
`,
			'cmd/unread/main.go': `\
package main

var version = true
`,
			'cmd/linked/main.go': `\
package main

var version = true
`,
		},
	};
	expect(
		binaryCandidates(source, discover(source)).map(candidate => [candidate.build.name, candidate.unsettableVersion]),
	).toEqual([
		['read', { kind: 'var', type: 'bool', file: 'cmd/read/main.go' }],
		['unread', undefined],
		['linked', undefined],
	]);
});

test('Go packages that share a binary name stay candidates, and the proposal takes the first', () => {
	const source: Snapshot = {
		...snapshot({ 'a/go.mod': 'module example/a\n', 'b/go.mod': 'module example/b\n' }, [
			'a/cmd/tool/main.go',
			'b/cmd/tool/main.go',
		]),
		goSources: {
			'a/cmd/tool/main.go': `\
package main

func main() {}
`,
			'b/cmd/tool/main.go': `\
package main

var version int

func main() {}
`,
		},
	};
	const found = binaryCandidates(source, discover(source));
	const second: BinaryBuild = {
		toolchain: 'go',
		name: 'second-tool',
		module: 'b',
		package: './cmd/tool',
		asset: '{name}-{go.os}-{go.arch}{ext}',
	};
	expect([
		found.map(candidate => candidate.build.toolchain === 'go' && candidate.build.module),
		candidateOf(found, second)?.unsettableVersion,
		binaryRelease(found).builds.map(build => build.toolchain === 'go' && build.module),
		unconfigured(found, [second]).map(candidate => candidate.build.toolchain === 'go' && candidate.build.module),
	]).toEqual([['a', 'b'], { kind: 'var', type: 'int', file: 'b/cmd/tool/main.go' }, ['a'], ['a']]);
});

test('a configured build finds its candidate whether its paths start with ./ or not', () => {
	const goBuild: Extract<BinaryBuild, { toolchain: 'go' }> = {
		toolchain: 'go',
		name: 'signer',
		module: 'client',
		package: './cmd/signer',
		asset: '{name}',
	};
	const cargoBuild: Extract<BinaryBuild, { toolchain: 'cargo' }> = {
		toolchain: 'cargo',
		name: 'tool',
		manifest: 'a/Cargo.toml',
		asset: '{name}',
	};
	const go: BinaryCandidate = { package: 'pkg:golang/example/client', build: goBuild, targets: [] };
	const cargo: BinaryCandidate = { package: 'pkg:cargo/a', build: cargoBuild, targets: [] };
	expect([
		candidateOf([go, cargo], { ...goBuild, module: './client' }),
		candidateOf([go, cargo], { ...goBuild, module: './client/', package: './cmd/./signer' }),
		candidateOf([go, cargo], { ...cargoBuild, manifest: './a/Cargo.toml' }),
		candidateOf([go, cargo], { ...goBuild, module: 'client2' }),
		candidateOf([go, cargo], { ...cargoBuild, manifest: 'b/Cargo.toml' }),
	]).toEqual([go, go, cargo, undefined, undefined]);
});

test('the snapshot reads Go sources of main packages within the discovery file limit', async () => {
	const build = (paths: string[]) =>
		Effect.runPromise(buildSnapshot({
			repository: { id: 1, name: 'octo/example', defaultBranch: 'master' },
			sha: 'a'.repeat(40),
			entries: paths.map(path => ({ path, type: 'blob', mode: '100644' })),
			read: path =>
				path === 'bindata.go'
					? precondition('Unsupported file')
					: Effect.succeed(path.endsWith('go.mod') ? 'module example\n' : `// ${path}\n`),
			tags: () => Effect.succeed([]),
		}));
	const built = await build([
		'go.mod',
		'main.go',
		'version.go',
		'bindata.go',
		'main_test.go',
		'internal/gen/main.go',
		'pkg/lib.go',
		'fixtures/app/go.mod',
		'fixtures/app/main.go',
	]);
	expect(built.goSources).toEqual({ 'main.go': '// main.go\n', 'version.go': '// version.go\n' });
	const manifests = Array.from({ length: 399 }, (_, index) => `m${index}/go.mod`);
	const limited = await build([...manifests, 'm0/cmd/a/main.go', 'm0/cmd/b/main.go']);
	expect(Object.keys(limited.goSources ?? {})).toEqual(['m0/cmd/a/main.go']);
	expect(await build(['tool/go.mod', 'tool/lib.go', 'main.go'])).not.toHaveProperty('goSources');
});
