import { Result } from 'effect';
import { validTagPrefix } from '@/domain/catalog.ts';
import type { SetupChoices } from '@/domain/setup-choices-and-requests.ts';
import type { SetupPlan } from '@/domain/setup-plan.ts';
import type { VersionFileRule } from '@/domain/version-file-rules.ts';
import { maximumTextVersionPatternLength } from '@/domain/version-file-rules.ts';
import { repositoryRelativePath } from '@/kernel/path/relative-path.ts';
import { re2 } from '@/kernel/text/re2.ts';
import { Refused } from '@/ui/browser/dom.ts';
import { element, hint, label, rowList, select, text } from '@/ui/browser/setup-controls.ts';

type Stream = SetupChoices['streams'][number];

function refused(message: string) {
	return Result.fail(new Refused({ message }));
}

function versionSourceEditor(parent: HTMLElement, initial: Stream['versionSource']) {
	const source = select(parent, 'Current version source', [
		['packages', 'Use the package versions'],
		['tags', 'Read the version from Git tags'],
	], initial ? 'tags' : 'packages');
	source.dataset.field = 'versionSource';
	const tagOptions = element('div');
	parent.append(tagOptions);
	const prefix = text(tagOptions, 'Tag prefix to read', initial?.prefix ?? 'v');
	const example = hint(tagOptions, '');
	function refresh() {
		tagOptions.hidden = source.value !== 'tags';
		prefix.disabled = tagOptions.hidden;
		example.textContent = `Matches tags such as ${prefix.value}1.2.3.`;
	}
	source.addEventListener('change', refresh);
	prefix.addEventListener('input', refresh);
	refresh();
	return {
		read: () => {
			if (source.value !== 'tags') return Result.succeed(undefined);
			if (!validTagPrefix(prefix.value)) return refused('Enter a valid Git tag prefix, such as v or cli-v.');
			return Result.succeed({ kind: 'tags' as const, prefix: prefix.value });
		},
	};
}

function companionEditor(parent: HTMLElement, plan: SetupPlan, initial: Stream['companionModules']) {
	const modules = new Map(plan.inventory.packages.flatMap((pkg, index) => {
		const id = plan.packageIds[index];
		return id && pkg.manager === 'go' && pkg.versionSource?.kind === 'tags'
			? [[id, `${pkg.name} (${pkg.manifest})`] as const]
			: [];
	}));
	const box = element('fieldset');
	box.dataset.field = 'companionModules';
	box.append(element('legend', 'Tag companion Go modules'));
	hint(box, 'Each release pushes a version tag for every selected Go module at the release commit.');
	const choices = [...new Set([...initial ?? [], ...modules.keys()])].map(id => {
		const input = element('input');
		input.type = 'checkbox';
		input.checked = initial?.includes(id) ?? false;
		label(box, modules.get(id) ?? id, input);
		return { id, input };
	});
	box.hidden = choices.length === 0;
	parent.append(box);
	return {
		read: () => {
			const values = choices.filter(entry => entry.input.checked).map(entry => entry.id);
			return Result.succeed(values.length || initial ? values : undefined);
		},
	};
}

function multiline(parent: HTMLElement, title: string, initial = '') {
	const control = element('textarea');
	control.rows = 1;
	control.spellcheck = false;
	control.value = initial;
	label(parent, title, control);
	// Browsers normalize CRLF in textareas. Preserve a configured delimiter until it is edited.
	const displayed = control.value;
	return { control, value: () => control.value === displayed ? initial : control.value };
}

function keyPath(parent: HTMLElement, initial: (string | number)[], format: HTMLSelectElement) {
	return rowList(parent, {
		field: 'key',
		title: 'Nested field',
		add: 'Add key',
		remove: 'Remove key',
		values: initial,
	}, (row, part) => {
		const type = select(row, 'Key type', [
			['property', 'Property name'],
			['index', 'Array index'],
		], typeof part === 'number' ? 'index' : 'property');
		const name = multiline(row, 'Property name', typeof part === 'string' ? part : '');
		const index = text(row, 'Array index', String(typeof part === 'number' ? part : 0));
		index.type = 'number';
		index.min = '0';
		index.step = '1';
		function refresh() {
			const toml = format.value === 'toml';
			type.disabled = toml;
			if (type.parentElement) type.parentElement.hidden = toml;
			index.disabled = toml || type.value !== 'index';
			name.control.disabled = !index.disabled;
			if (name.control.parentElement) name.control.parentElement.hidden = name.control.disabled;
			if (index.parentElement) index.parentElement.hidden = index.disabled;
		}
		format.addEventListener('change', refresh);
		type.addEventListener('change', refresh);
		refresh();
		return (): Result.Result<string | number, Refused> => {
			if (!index.disabled) {
				const value = index.valueAsNumber;
				return Number.isInteger(value) && value >= 0
					? Result.succeed(value)
					: refused('Enter an array index of zero or greater.');
			}
			if (!name.value()) return refused('Enter a property name for the version field.');
			if (format.value === 'toml' && !re2(/^[A-Za-z0-9_-]+$/).test(name.value())) {
				return refused('Use letters, numbers, underscores or hyphens in a TOML key.');
			}
			return Result.succeed(name.value());
		};
	});
}

function versionFile(row: HTMLElement, initial: VersionFileRule | undefined) {
	const path = text(row, 'File path', initial?.path);
	path.placeholder = 'path/to/file';
	const format = select(row, 'File format', [
		['json', 'JSON'],
		['yaml', 'YAML'],
		['toml', 'TOML'],
		['literal', 'Text between two markers'],
		['pattern', 'Text matched by a regular expression'],
		['keep-a-changelog', 'Keep a Changelog'],
	], initial?.format === 'text' ? 'pattern' in initial ? 'pattern' : 'literal' : initial?.format ?? 'json');
	const keyed = element('fieldset'), literal = element('fieldset'), regex = element('fieldset');
	keyed.className = 'setup-group-body';
	literal.append(element('legend', 'Text around the version'));
	regex.append(element('legend', 'Match the version'));
	row.append(keyed, literal, regex);
	const keys = keyPath(keyed, initial && 'key' in initial ? initial.key : ['version'], format);
	const prefix = multiline(literal, 'Text before the version', initial && 'prefix' in initial ? initial.prefix : '');
	const suffix = multiline(literal, 'Text after the version', initial && 'suffix' in initial ? initial.suffix : '');
	const pattern = multiline(regex, 'Regular expression', initial && 'pattern' in initial ? initial.pattern : '');
	pattern.control.placeholder = 'version=(?<version>[0-9.]+)';
	pattern.control.maxLength = maximumTextVersionPatternLength;
	hint(regex, 'Use an RE2 expression with a named capture group called version.');
	const options = element('details');
	options.append(element('summary', 'Version file options'));
	row.append(options);
	const group = text(options, 'Version group (optional)', initial?.group);
	const template = multiline(
		options,
		'Value to write',
		initial && 'template' in initial ? initial.template : '{version}',
	);
	template.control.maxLength = 1000;
	const templateHelp = hint(options, 'Use {version} where the release version should appear.');
	function refresh() {
		const changelog = format.value === 'keep-a-changelog';
		for (
			const [section, visible] of [
				[keyed, ['json', 'yaml', 'toml'].includes(format.value)],
				[literal, format.value === 'literal'],
				[regex, format.value === 'pattern'],
			] as const
		) {
			section.hidden = !visible;
			section.disabled = !visible;
		}
		template.control.disabled = changelog;
		if (template.control.parentElement) template.control.parentElement.hidden = changelog;
		templateHelp.hidden = changelog;
	}
	format.addEventListener('change', refresh);
	refresh();
	return (): Result.Result<VersionFileRule, Refused> => Result.gen(function*() {
		if (!repositoryRelativePath(path.value)) {
			return yield* refused('Enter a repository-relative file path, such as docs/version.yaml.');
		}
		const location = { path: path.value, ...(group.value ? { group: group.value } : {}) };
		if (format.value === 'keep-a-changelog') return { ...location, format: 'keep-a-changelog' as const };
		const common = { ...location, template: template.value() };
		if (format.value === 'literal') {
			if (!prefix.value() || !suffix.value()) return yield* refused('Enter the text before and after the version.');
			return { ...common, format: 'text' as const, prefix: prefix.value(), suffix: suffix.value() };
		}
		if (format.value === 'pattern') {
			if (!pattern.value()) return yield* refused('Enter a regular expression for the version.');
			return { ...common, format: 'text' as const, pattern: pattern.value() };
		}
		const key = yield* keys.read();
		if (!key?.length) return yield* refused('Add at least one key for the version field.');
		if (format.value === 'toml') {
			return { ...common, format: 'toml' as const, key: key.map(String) };
		}
		return { ...common, format: format.value === 'yaml' ? 'yaml' as const : 'json' as const, key };
	});
}

export function versionEditors(parent: HTMLElement, plan: SetupPlan, stream: Stream) {
	return {
		versionSource: versionSourceEditor(parent, stream.versionSource),
		versionFiles: rowList(parent, {
			field: 'versionFiles',
			title: 'Additional version files',
			add: 'Add version file',
			remove: 'Remove version file',
			values: stream.versionFiles,
		}, versionFile),
		companionModules: companionEditor(parent, plan, stream.companionModules),
	};
}
