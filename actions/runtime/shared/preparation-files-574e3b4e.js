// @bun
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, closeSync, constants, fstatSync, lstatSync, mkdtempDisposableSync, openSync, readSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { expandEdit } from "./compact-edit-56719062.js";
import { errorMessage } from "./host-environment-fc8e96b4.js";
import { repositoryRelativePath } from "./relative-path-a237ec16.js";
// packages/actions/src/preparation-files.ts
const chunkSize = 65536;
function preparationTarget(root, path) {
	if (!repositoryRelativePath(path)) throw new Error("Unsafe planned edit path");
	const target = resolve(root, path);
	const part = relative(root, realpathSync(dirname(target)));
	if (part === ".." || part.startsWith(`..${sep}`) || isAbsolute(part) || lstatSync(target).isSymbolicLink()) throw new Error("Planned edit escapes the checkout");
	return target;
}
function withInput(path, use) {
	const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
	try {
		const stat = fstatSync(fd);
		if (!stat.isFile()) throw new Error(`Expected a regular preparation file: ${path}`);
		if (stat.size > 4194304) throw new Error(`Preparation file exceeds 4 MiB: ${path}`);
		const value = use(fd, stat.size, stat.mode);
		if (fstatSync(fd).size !== stat.size) throw new Error(`Preparation file changed during read: ${path}`);
		return value;
	} finally {
		closeSync(fd);
	}
}
function read(fd, at, bytes) {
	for (let offset = 0; offset < bytes.length;) {
		const count = readSync(fd, bytes, offset, bytes.length - offset, at + offset);
		if (!count) throw new Error("Preparation file changed during read");
		offset += count;
	}
	return bytes;
}
function text(bytes) {
	return new TextDecoder("utf-8", {
		fatal: true,
		ignoreBOM: true
	}).decode(bytes);
}
function readText(path) {
	return withInput(path, (fd, size) => text(read(fd, 0, new Uint8Array(size))));
}
function chunks(fd, from, to, consume) {
	const block = new Uint8Array(Math.min(chunkSize, to - from));
	for (let pos = from; pos < to; pos += block.length) consume(read(fd, pos, block.subarray(0, to - pos)));
}
function blob(size) {
	return createHash("sha1").update(`blob ${size}\0`);
}
function stage(edit, contextFile, target, output) {
	withInput(target, (source, size, mode) => {
		const s = edit.splice;
		if (!s) {
			const { after } = expandEdit(edit, text(read(source, 0, new Uint8Array(size))));
			writeFileSync(output, after, { flag: "wx" });
		} else {
			if (size !== s.size) throw new Error(`${edit.path} changed since planning`);
			const length = size - s.remove + (s.artifact?.size ?? Buffer.byteLength(s.insert));
			if (length > 4194304) throw new Error(`Preparation file exceeds 4 MiB: ${edit.path}`);
			const before = blob(size), after = blob(length);
			const fd = openSync(output, "wx", 384);
			try {
				const append = (bytes) => {
					after.update(bytes);
					writeFileSync(fd, bytes);
				};
				const copy = (bytes) => {
					before.update(bytes);
					append(bytes);
				};
				chunks(source, 0, s.offset, copy);
				chunks(source, s.offset, s.offset + s.remove, (bytes) => before.update(bytes));
				if (s.artifact) {
					if (!contextFile || s.insert) throw new Error(`Invalid artifact splice for ${edit.path}`);
					const { digest, size: expected } = s.artifact;
					withInput(`${contextFile}.${digest}`, (insert, actual) => {
						if (actual !== expected) throw new Error(`Artifact size mismatch for ${edit.path}`);
						chunks(insert, 0, actual, append);
					});
				} else append(Buffer.from(s.insert));
				chunks(source, s.offset + s.remove, size, copy);
				if (before.digest("hex") !== s.beforeOid) throw new Error(`${edit.path} changed since planning`);
				if (after.digest("hex") !== s.afterOid) throw new Error(`Planned output mismatch: ${edit.path}`);
			} finally {
				closeSync(fd);
			}
		}
		chmodSync(output, mode & 511);
	});
}
function applyEdits(root, edits, contextFile) {
	using directory = mkdtempDisposableSync(join(root, ".beepboop-"));
	const writes = edits.map((edit, i) => {
		const output = join(directory.path, String(i));
		stage(edit, contextFile, preparationTarget(root, edit.path), output);
		return {
			path: edit.path,
			output
		};
	});
	for (const { path, output } of writes) try {
		renameSync(output, preparationTarget(root, path));
	} catch (cause) {
		throw new Error(`Failed to replace ${path}. Retry from a fresh checkout of sourceSha. ${errorMessage(cause)}`, { cause });
	}
}
function lockArtifact(fd, size) {
	const hash = createHash("sha256");
	chunks(fd, 0, size, (bytes) => hash.update(bytes));
	return {
		digest: hash.digest("hex"),
		size
	};
}
function oid(fd, size) {
	const hash = blob(size);
	chunks(fd, 0, size, (bytes) => hash.update(bytes));
	return hash.digest("hex");
}
function lockSplice(before, size, after, length) {
	const limit = Math.min(size, length);
	const left = new Uint8Array(chunkSize), right = new Uint8Array(chunkSize);
	function common(end, count) {
		let matched = 0;
		while (matched < count) {
			const n = Math.min(chunkSize, count - matched);
			read(before, end ? size - matched - n : matched, left.subarray(0, n));
			read(after, end ? length - matched - n : matched, right.subarray(0, n));
			for (let i = 0; i < n; i++) {
				const index = end ? n - i - 1 : i;
				if (left[index] !== right[index]) return matched + i;
			}
			matched += n;
		}
		return matched;
	}
	const continuation = (pos) => pos < length && ((read(after, pos, right.subarray(0, 1))[0] ?? 0) & 192) === 128;
	let offset = common(false, limit);
	while (offset && continuation(offset)) offset--;
	let tail = common(true, limit - offset);
	while (tail && continuation(length - tail)) tail--;
	const insertLength = length - offset - tail;
	if (insertLength >= 32768) return;
	const insert = text(read(after, offset, new Uint8Array(insertLength)));
	return {
		beforeOid: oid(before, size),
		afterOid: oid(after, length),
		size,
		offset,
		remove: size - offset - tail,
		insert
	};
}
function preparedLock(root, sourceSha, path, target, budget) {
	return withInput(target, (after, length) => {
		const upload = () => ({
			path,
			artifact: lockArtifact(after, length)
		});
		if (!length) throw new Error(`Empty preparation lockfile: ${path}`);
		if (budget <= 0) return upload();
		if (length < 32768) {
			const file = {
				path,
				content: text(read(after, 0, new Uint8Array(length)))
			};
			return Buffer.byteLength(JSON.stringify(file)) <= budget ? file : upload();
		}
		using directory = mkdtempDisposableSync(join(tmpdir(), "beepboop-lock-"));
		const before = openSync(join(directory.path, "source"), "wx+", 384);
		try {
			const result = spawnSync("git", [
				"cat-file",
				"blob",
				`${sourceSha}:${path}`
			], {
				cwd: root,
				stdio: [
					"ignore",
					before,
					"pipe"
				]
			});
			if (result.status !== 0) throw new Error(`Cannot read lockfile ${path}: ${result.error?.message ?? result.stderr?.toString()} (exit ${result.status}, signal ${result.signal})`);
			const size = fstatSync(before).size;
			if (size < 32768 || size > 4194304) return upload();
			const splice = lockSplice(before, size, after, length);
			if (!splice || Buffer.byteLength(JSON.stringify(splice)) > budget) return upload();
			return {
				path,
				splice
			};
		} finally {
			closeSync(before);
		}
	});
}
export { applyEdits, lockArtifact, preparationTarget, preparedLock, readText };

//# sourceMappingURL=preparation-files-574e3b4e.js.map