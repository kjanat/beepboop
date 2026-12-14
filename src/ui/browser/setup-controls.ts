import type { Schema } from 'effect';
import { Result } from 'effect';
import { credentialAliasPattern, githubSecretNamePattern } from '@/domain/credential-names.ts';
import { schemaIssues } from '@/kernel/schema/structs.ts';
import { node, Refused } from '@/ui/browser/dom.ts';

export const element = node;
export function hint(parent: HTMLElement, message: string) {
	const node = element('p', message);
	node.className = 'hint';
	parent.append(node);
	return node;
}
export function label(parent: HTMLElement, title: string, control: HTMLElement) {
	const wrapper = element('label', title);
	if (control instanceof HTMLInputElement && control.type === 'checkbox') {
		wrapper.className = 'check';
		wrapper.prepend(control);
	} else wrapper.append(control);
	parent.append(wrapper);
	return wrapper;
}
export function text(parent: HTMLElement, title: string, value = '') {
	const control = element('input');
	control.value = value;
	label(parent, title, control);
	return control;
}
export function option(value: string, title: string) {
	const node = element('option', title);
	node.value = value;
	return node;
}
export function select(parent: HTMLElement, title: string, entries: [string, string][], value: string) {
	const control = element('select');
	control.append(...entries.map(([value, title]) => option(value, title)));
	control.value = value;
	label(parent, title, control);
	return control;
}
export function issueText(error: Schema.SchemaError): string {
	const [issue] = schemaIssues(error);
	return issue ? `${issue.path.map(String).join('.') || 'value'}: ${issue.message}` : error.message;
}

export function rowList<T, R>(
	parent: HTMLElement,
	options: { field: string; title: string; add: string; remove: string; values: readonly T[] | undefined },
	render: (row: HTMLElement, initial: T | undefined) => () => Result.Result<R, Refused>,
) {
	const box = element('fieldset');
	box.dataset.field = options.field;
	box.className = 'setup-list';
	const rows = element('div');
	const add = element('button', options.add);
	add.type = 'button';
	box.append(element('legend', options.title), rows, add);
	parent.append(box);
	const readers = new Map<HTMLElement, () => Result.Result<R, Refused>>();
	function changed() {
		box.dispatchEvent(new Event('input', { bubbles: true }));
	}
	const updateLabels = () => {
		let position = 1;
		for (const entry of readers.keys()) {
			entry.querySelector(':scope > .setup-remove')?.setAttribute(
				'aria-label',
				`${options.remove} from ${options.title}, row ${position++}`,
			);
		}
	};
	function append(initial?: T) {
		const row = element('div');
		row.className = 'setup-list-row';
		rows.append(row);
		readers.set(row, render(row, initial));
		const remove = element('button', options.remove);
		remove.type = 'button';
		remove.className = 'setup-remove';
		remove.addEventListener('click', () => {
			readers.delete(row);
			row.remove();
			updateLabels();
			add.focus();
			changed();
		});
		row.append(remove);
		return row;
	}
	for (const value of options.values ?? []) append(value);
	updateLabels();
	add.addEventListener('click', () => {
		append().querySelector<HTMLElement>('input, select, textarea, button')?.focus();
		updateLabels();
		changed();
	});
	return {
		box,
		read: (): Result.Result<R[] | undefined, Refused> =>
			!readers.size && options.values === undefined
				? Result.succeed(undefined)
				: Result.all([...readers.values()].map(read => read())),
	};
}

export function credentialEditor(parent: HTMLElement, initial?: Readonly<Record<string, string>>) {
	const mappings = rowList(parent, {
		field: 'credentials',
		title: 'Workflow credentials',
		add: 'Map a credential',
		remove: 'Remove mapping',
		values: initial && Object.entries(initial),
	}, (row, mapping) => {
		const variable = text(row, 'Environment variable', mapping?.[0]);
		variable.placeholder = 'NPM_TOKEN';
		const alias = text(row, 'Stored credential name', mapping?.[1]);
		alias.placeholder = 'npm-token';
		alias.setAttribute('list', 'setup-credential-aliases');
		return () => {
			const name = variable.value.trim(), stored = alias.value.trim();
			if (!githubSecretNamePattern.test(name)) {
				return Result.fail(new Refused({ message: 'Enter an environment variable such as NPM_TOKEN.' }));
			}
			if (!credentialAliasPattern.test(stored)) {
				return Result.fail(new Refused({ message: 'Enter a stored credential name such as npm-token.' }));
			}
			return Result.succeed([name, stored] as const);
		};
	});
	if (initial && Object.keys(initial).length) {
		const access = hint(
			mappings.box,
			'After merge, the workflow stops receiving the removed variable. The credential grant stays active. ',
		);
		const grants = element('a', 'Revoke workflow access on the Credentials page');
		grants.href = '/secrets';
		access.append(grants, '.');
	}
	return {
		box: mappings.box,
		read: () => Result.gen(function*() {
			const entries = yield* mappings.read();
			if (!entries) return undefined;
			const mapped = Object.fromEntries(entries);
			if (Object.keys(mapped).length !== entries.length) {
				return yield* Result.fail(
					new Refused({ message: 'Choose a different environment variable for each credential.' }),
				);
			}
			return mapped;
		}),
	};
}
