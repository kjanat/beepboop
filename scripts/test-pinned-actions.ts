import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { $ } from 'bun';

// The published minor tags move. Fetch specific distribution commits for reproducible compatibility tests.
const snapshots = {
	'v1.0': '45d5e5b84a319bc066cc3239ee1c6d79e737ec3c',
	'v1.1': '90bcde2f0a83748b49aace6710cba55f4273b75f',
	'v1.2': '4eff7b6b3eec8141385ece140aa9393f6d15dc5b',
	'v1.3': 'add8c91570ba4b04df1eba131bc8eefe31ad07f8',
	'v1.4': '21dad9de46b069202b1349b3c77892d89bb44838',
	'v1.5': '777fc64f25382e0bfa6fa386b05dd73716d99021',
	'v1.6': '36720c127ca101d85b449b13bff3b8bff1b5f557',
	'v1.7': 'e5888317b54f086318e3b6d49cd77a68c7cd905e',
	'v1.8': '765ddc5c7e6a61ac9ff9be83c192e10046799fc8',
	'v1.9': 'fa06cdc534bd685644e2f0ade39d5c5e70a3b983',
	'v1.10': 'c4af9e3d2aa11baef621db99536d15bb6d88e3da',
	'v1.11': '819c09471557438126f60898bace9e542b1db100',
	'v1.12': '307b3971a2038f358a829e03e9858f11b649ba99',
	'v1.13': '3d849810dcdf8aa2fe6696a2de49c7e09fe26b5a',
	'v1.14': 'f633ed4b80bf7db4c03adf955973acab20b8f167',
	'v1.15': 'b1b124d9e8bd778e2add713cf654aaf65ec49fd7',
	'v1.16': '36586c90914060807dda048527e6cb85372a0305',
	'v1.17': 'b972df1e0e6b206ac4b3cfda9d81c3838e115ead',
};

const directory = mkdtempSync(join(tmpdir(), 'beepboop-pinned-actions-'));
const archive = join(directory, 'distributions.git');
const fixtures = join(directory, 'fixtures');
try {
	await $`git init --quiet --bare ${archive}`;
	const commits = Object.values(snapshots);
	await $`git -C ${archive} fetch --quiet --depth=1 --no-tags https://github.com/kjanat/beepboop.git ${commits}`;
	for (const [tag, commit] of Object.entries(snapshots)) {
		const destination = join(fixtures, tag);
		mkdirSync(destination, { recursive: true });
		// v1.0 shipped TypeScript modules. Later clients are self-contained bundles.
		const files = ['actions/runtime/client.ts*'];
		if (tag === 'v1.0') {
			files.push(
				'actions/runtime/protocol.ts',
				'src/model.ts',
				'src/contract/ids.ts',
				'src/contract/semver.ts',
				'src/domain/http-date.ts',
				'src/tooling/github-output.ts',
				'tsconfig.json',
			);
		}
		await $`git -C ${archive} archive ${commit} ${files} | tar -xf - -C ${destination}`;
	}

	// Run archived actions without the deploy job's environment or .env files.
	let passed = 0;
	const child = Bun.spawn([
		process.execPath,
		'test',
		'--no-env-file',
		'--no-install',
		'--preload',
		join(import.meta.dir, '../test/preload.ts'),
		join(import.meta.dir, 'pinned-actions.test.ts'),
	], {
		cwd: fixtures,
		env: { PATH: process.env.PATH, TMPDIR: directory },
		ipc(message) {
			if (typeof message === 'number') passed = message;
		},
		stdio: ['inherit', 'inherit', 'inherit'],
	});
	const code = await child.exited;
	if (code !== 0 || child.signalCode) throw new Error(`Pinned actions failed (${child.signalCode ?? code})`);
	if (!passed || passed !== commits.length * 2) throw new Error(`Incomplete pinned action matrix (${passed} cases)`);
} finally {
	rmSync(directory, { recursive: true, force: true });
}
