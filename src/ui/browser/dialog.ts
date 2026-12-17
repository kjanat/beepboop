import { Effect } from 'effect';
import { node } from '@/ui/browser/dom.ts';

export function githubLink(label: string, href: string) {
	const link = node('a', label);
	link.href = href;
	link.target = '_blank';
	link.rel = 'noopener noreferrer';
	link.title = 'Open on GitHub in a new tab';
	return link;
}

export function ask(title: string, detail: string | HTMLElement, action: string, danger = true, dismiss = 'Cancel') {
	return Effect.callback<boolean>(resume => {
		const dialog = node('dialog');
		dialog.className = 'recovery-setup confirmation';
		const heading = node('h2', title);
		const body = typeof detail === 'string' ? node('p', detail) : detail;
		heading.id = crypto.randomUUID();
		body.id = crypto.randomUUID();
		dialog.setAttribute('aria-labelledby', heading.id);
		dialog.setAttribute('aria-describedby', body.id);
		const actions = node('form');
		actions.method = 'dialog';
		actions.className = 'actions';
		const cancel = node('button', dismiss);
		cancel.autofocus = true;
		const proceed = node('button', action);
		proceed.className = danger ? 'danger' : 'primary';
		proceed.value = 'confirm';
		actions.append(cancel, proceed);
		dialog.append(heading, body, actions);
		dialog.addEventListener('close', () => {
			dialog.remove();
			resume(Effect.succeed(dialog.returnValue === 'confirm'));
		}, { once: true });
		document.body.append(dialog);
		dialog.showModal();
		return Effect.sync(() => dialog.remove());
	});
}
