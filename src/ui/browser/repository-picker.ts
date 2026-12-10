import { clearFieldError } from '@/ui/browser/dom.ts';

export function enhanceRepositoryPicker(picker: HTMLElement): void {
	const select = picker.querySelector('select');
	const label = picker.querySelector('label');
	if (!select || !label || select.hidden) return;

	const search = document.createElement('input');
	search.id = `${select.id}-search`;
	search.autocomplete = 'off';
	search.spellcheck = false;
	search.required = select.required;
	search.placeholder = select.options[0]?.disabled ? select.options[0].text : 'Search repositories';
	search.setAttribute('role', 'combobox');
	search.setAttribute('aria-autocomplete', 'list');
	search.setAttribute('aria-expanded', 'false');
	const panel = document.createElement('div');
	panel.className = 'repository-picker-results';
	panel.hidden = true;
	const list = document.createElement('ul');
	list.id = `${select.id}-options`;
	list.setAttribute('role', 'listbox');
	list.setAttribute('aria-label', 'Repositories');
	search.setAttribute('aria-controls', list.id);
	const empty = document.createElement('p');
	empty.setAttribute('role', 'status');
	empty.textContent = 'No matching repositories';
	panel.append(list, empty);

	const options = [...select.options].filter(option => !option.disabled);
	let matches: HTMLOptionElement[] = [];
	let active = -1;
	let editing = false;

	const close = () => {
		panel.hidden = true;
		search.setAttribute('aria-expanded', 'false');
		search.removeAttribute('aria-activedescendant');
		const selected = select.selectedOptions[0];
		search.value = selected && !selected.disabled ? selected.text : '';
		search.setCustomValidity('');
		editing = false;
	};
	const highlight = (index: number) => {
		active = index;
		for (const [position, row] of [...list.children].entries()) {
			row.setAttribute('aria-selected', String(index < 0 ? matches[position]?.selected === true : position === index));
		}
		const row = list.children[index];
		if (row) {
			search.setAttribute('aria-activedescendant', row.id);
		} else search.removeAttribute('aria-activedescendant');
	};
	const choose = (option: HTMLOptionElement) => {
		const changed = select.value !== option.value;
		select.value = option.value;
		close();
		if (search.form && search.validity.valid) clearFieldError(search, search.form);
		if (changed) select.dispatchEvent(new Event('change', { bubbles: true }));
	};
	const render = (query: string) => {
		const term = query.trim().toLowerCase();
		matches = options.filter(option => option.text.toLowerCase().includes(term));
		list.replaceChildren(...matches.map((option, index) => {
			const row = document.createElement('li');
			row.id = `${list.id}-${index}`;
			row.setAttribute('role', 'option');
			row.textContent = option.text;
			row.addEventListener('mousedown', event => event.preventDefault());
			row.addEventListener('click', () => choose(option));
			return row;
		}));
		empty.hidden = matches.length > 0;
		list.hidden = !matches.length;
		panel.hidden = false;
		panel.scrollTop = 0;
		search.setAttribute('aria-expanded', 'true');
		highlight(editing && matches.length ? 0 : -1);
	};

	label.htmlFor = search.id;
	select.hidden = true;
	select.required = false;
	select.after(search, panel);
	close();
	search.addEventListener('focus', () => {
		render('');
		search.select();
	});
	search.addEventListener('click', () => {
		if (panel.hidden) render('');
		if (!editing) search.select();
	});
	search.addEventListener('input', () => {
		editing = true;
		search.setCustomValidity(search.required && !select.value ? 'Choose a repository from the list.' : '');
		render(search.value);
	});
	search.addEventListener('change', event => event.stopPropagation());
	search.addEventListener('keydown', event => {
		if (event.isComposing) return;
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			if (panel.hidden) render('');
			if (!matches.length) return;
			const next = event.key === 'ArrowDown'
				? Math.min(active + 1, matches.length - 1)
				: active < 0
				? matches.length - 1
				: Math.max(active - 1, 0);
			highlight(next);
			list.children[next]?.scrollIntoView({ block: 'nearest' });
		} else if (event.key === 'Escape' && !panel.hidden) {
			event.preventDefault();
			event.stopPropagation();
			close();
			search.select();
		} else if (event.key === 'Enter' && !panel.hidden && (editing || active >= 0)) {
			event.preventDefault();
			const option = matches[active];
			if (option) choose(option);
		}
	});
	search.addEventListener('blur', close);
	select.addEventListener('change', close);
	select.form?.addEventListener('reset', () => queueMicrotask(close));
}
