import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export function zip(files: Record<string, Uint8Array>, directories: string[] = []): Buffer {
	const directory = mkdtempSync(join(tmpdir(), 'beepboop-distribution-artifact-'));
	try {
		for (const path of directories) mkdirSync(join(directory, path), { recursive: true });
		for (const [path, content] of Object.entries(files)) {
			mkdirSync(dirname(join(directory, path)), { recursive: true });
			writeFileSync(join(directory, path), content);
			chmodSync(join(directory, path), 0o644);
		}
		const result = spawnSync('zip', ['-q', '-r', '-', '.'], { cwd: directory });
		if (result.status !== 0) throw new Error(`Could not create ZIP fixture: ${result.stderr.toString()}`);
		return result.stdout;
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}
