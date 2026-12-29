import { parseXml, XmlElement, XmlError, XmlText } from '@rgrove/parse-xml';
import { Result } from 'effect';
import { parentDirectory, walkRelative } from '@/kernel/path/relative-path.ts';
import { re2 } from '@/kernel/text/re2.ts';

const sharedProperties = 'Directory.Build.props';
const sharedTargets = 'Directory.Build.targets';

export interface Property {
	/** Undefined when the value depends on something that only a build knows. */
	value: string | undefined;
	raw: string;
	name: string;
	file: string;
	element: XmlElement;
	/** The property that held the text when this one was set to `$(Name)`. */
	origin: Property | undefined;
}
/** MSBuild ignores the case of property names. */
export class Properties {
	private readonly entries = new Map<string, Property>();
	private readonly conditional = new Set<string>();
	/** False when a file that the project imports is not in the snapshot. */
	complete = true;
	/** What is wrong with the files that are not valid. */
	readonly problems = new Map<string, string>();
	constructor(private readonly project: string) {}
	find(name: string): Property | undefined {
		return this.entries.get(name.toLowerCase());
	}
	/** The property, unless its text is or becomes empty. MSBuild treats that as not set. */
	given(name: string): Property | undefined {
		const property = this.find(name);
		return property?.value === '' ? undefined : property;
	}
	/** Whether a build can set the property, also when only the build can tell. */
	possible(name: string): boolean {
		return this.uncertain(name) || this.given(name) !== undefined;
	}
	/** Whether a build can set the property to true, also when only the build can tell. */
	possiblyTrue(name: string): boolean {
		const property = this.given(name);
		return this.uncertain(name)
			|| property !== undefined && (property.value === undefined || property.value.toLowerCase() === 'true');
	}
	private uncertain(name: string): boolean {
		return !this.complete || this.conditional.has(name.toLowerCase());
	}
	skip(element: XmlElement): void {
		this.conditional.add(element.name.toLowerCase());
	}
	value(name: string): string | undefined {
		return this.find(name)?.value;
	}
	names(): string[] {
		return [...this.entries.values()].map(property => property.name);
	}
	set(element: XmlElement, file: string): void {
		const raw = element.text.trim();
		const reference = re2(/^\$\(([A-Za-z_][\w-]*)\)$/).exec(raw)?.[1];
		this.entries.set(element.name.toLowerCase(), {
			name: element.name,
			raw,
			value: this.expand(raw, file),
			file,
			element,
			origin: reference === undefined ? undefined : this.origin(reference),
		});
	}
	/** Follows `$(Name)` to the property that holds the text. */
	origin(name: string): Property | undefined {
		const property = this.find(name);
		return property?.origin ?? property;
	}
	/** The repository path of a reference in a project file. MSBuild accepts backslashes on every system. */
	path(reference: string, file: string): string | undefined {
		const expanded = this.expand(reference, file)?.replaceAll('\\', '/');
		if (!expanded) return undefined;
		const { path, escaped } = walkRelative(expanded.startsWith('/') ? '' : parentDirectory(file), expanded);
		return escaped ? undefined : path;
	}
	/** Fills in the properties of a text in `file`. A folder starts at the root of the repository. */
	private expand(raw: string, file: string): string | undefined {
		const builtIn: Readonly<Record<string, string>> = {
			msbuildprojectname: projectName(this.project),
			msbuildthisfiledirectory: `/${parentDirectory(file)}/`,
			msbuildprojectdirectory: `/${parentDirectory(this.project)}`,
		};
		let known = true;
		const value = raw.replace(re2(/\$\(([A-Za-z_][\w-]*)\)/g), (_, name: string) => {
			const found = builtIn[name.toLowerCase()] ?? this.value(name);
			known &&= found !== undefined;
			return found ?? '';
		});
		return known && !value.includes('$(') ? value : undefined;
	}
}

/** Fails with what is wrong with the file, and where. */
export function parseProject(source: string): Result.Result<XmlElement, string> {
	try {
		const { root } = parseXml(source, { includeOffsets: true });
		return root?.name === 'Project' ? Result.succeed(root) : Result.fail('the root element is not Project');
	} catch (error) {
		if (error instanceof XmlError) return Result.fail(error.message.split('\n', 1)[0] ?? error.message);
		throw error;
	}
}
export function elements(parent: XmlElement, name?: string): XmlElement[] {
	return parent.children.filter((child): child is XmlElement =>
		child instanceof XmlElement && (name === undefined || child.name === name)
	);
}
/**
 * Undefined when only a build can tell. Without a build, the only known condition is the one that lets the command line
 * or an earlier file set a property.
 */
export function conditionHolds(element: XmlElement, properties: Properties): boolean | undefined {
	const condition = element.attributes.Condition?.trim();
	if (!condition) return true;
	const name = re2(/^'\$\(([A-Za-z_][\w-]*)\)'\s*==\s*''$/).exec(condition)?.[1];
	if (name === undefined) return undefined;
	const property = properties.given(name);
	return property === undefined || (property.value === undefined ? undefined : false);
}
function setProperties(group: XmlElement, file: string, properties: Properties): void {
	const read = conditionHolds(group, properties);
	if (read === false) return;
	for (const property of elements(group)) {
		const holds = conditionHolds(property, properties);
		if (read && holds) properties.set(property, file);
		else if (holds !== false) properties.skip(property);
	}
}
/** Only a build can tell which branch of a `Choose` counts. */
function skipProperties(parent: XmlElement, properties: Properties): void {
	for (const element of elements(parent)) {
		if (element.name === 'PropertyGroup') { for (const property of elements(element)) properties.skip(property); }
		else skipProperties(element, properties);
	}
}
export function ownProperties(project: XmlElement, file: string): Properties {
	const properties = new Properties(file);
	for (const group of elements(project, 'PropertyGroup')) setProperties(group, file, properties);
	return properties;
}
export function projectName(path: string): string {
	return path.slice(path.lastIndexOf('/') + 1).replace(re2(/\.[^.]+$/), '');
}

/** MSBuild reads only the closest shared file. That file can import the next one. */
function closest(files: Readonly<Record<string, string>>, directory: string, name: string): string | undefined {
	for (let current = directory;; current = parentDirectory(current)) {
		const path = current ? `${current}/${name}` : name;
		if (files[path] !== undefined) return path;
		if (!current) return undefined;
	}
}
type Files = Readonly<Record<string, string>>;
/** The repository path of an imported file, when the file is there. */
function present(files: Files, file: string, reference: string, properties: Properties): string | undefined {
	const above = re2(/^\$\(\[MSBuild\]::GetPathOfFileAbove\('?([\w.-]+)'?/i).exec(reference)?.[1];
	const directory = parentDirectory(file);
	const path = above === undefined
		? properties.path(reference, file)
		: directory
		? closest(files, parentDirectory(directory), above)
		: undefined;
	return path !== undefined && files[path] !== undefined ? path : undefined;
}
/** The file that `Exists(...)` tests, when that is the whole condition. */
function testedFile({ attributes: { Condition: condition = '' } }: XmlElement): string | undefined {
	return re2(/\)\s*(?:and|or)\b/i).test(condition)
		? undefined
		: re2(/^\s*Exists\(\s*'?(.+?)'?\s*\)\s*$/i).exec(condition)?.[1];
}
/** Whether MSBuild reads the imports of an `Import` or `ImportGroup`. Undefined when only a build can tell. */
function importHolds(files: Files, file: string, element: XmlElement, properties: Properties): boolean | undefined {
	const tested = testedFile(element);
	return tested === undefined
		? conditionHolds(element, properties)
		: present(files, file, tested, properties) !== undefined;
}
function imported(files: Files, file: string, element: XmlElement, properties: Properties): string | undefined {
	if (conditionHolds(element, properties) === false) return undefined;
	const { Project: reference = '' } = element.attributes;
	const path = present(files, file, reference, properties);
	// The project works without the file when the condition tests the same file.
	if (testedFile(element) === reference) return path;
	const read = importHolds(files, file, element, properties);
	if (!read || path === undefined) properties.complete = false;
	return read ? path : undefined;
}

/** Reads the properties of a project in the order in which MSBuild sets them. */
export function projectProperties(files: Readonly<Record<string, string>>, path: string): Properties {
	const properties = new Properties(path);
	const read = new Set<string>();
	const evaluate = (file: string | undefined) => {
		const source = file === undefined ? undefined : files[file];
		if (file === undefined || source === undefined || read.has(file)) return;
		read.add(file);
		const project = parseProject(source);
		if (Result.isFailure(project)) {
			properties.complete = false;
			properties.problems.set(file, project.failure);
			return;
		}
		evaluateElements(project.success, file);
	};
	const evaluateElements = (parent: XmlElement, file: string) => {
		for (const element of elements(parent)) {
			if (element.name === 'PropertyGroup') setProperties(element, file, properties);
			else if (element.name === 'Import') evaluate(imported(files, file, element, properties));
			else if (element.name === 'ImportGroup') {
				const read = importHolds(files, file, element, properties);
				if (read) evaluateElements(element, file);
				else if (read === undefined) properties.complete = false;
			} else if (element.name === 'Choose') skipProperties(element, properties);
		}
	};
	const directory = parentDirectory(path);
	evaluate(closest(files, directory, sharedProperties));
	evaluate(path);
	const targets = properties.given('ImportDirectoryBuildTargets');
	if (!targets || targets.value?.toLowerCase() === 'true') evaluate(closest(files, directory, sharedTargets));
	else if (targets.value === undefined) properties.complete = false;
	return properties;
}

function sameProperty(project: XmlElement, name: string): XmlElement[] {
	return elements(project, 'PropertyGroup').flatMap(group => elements(group)).filter(element =>
		element.name.toLowerCase() === name.toLowerCase()
	);
}
/** `Version`, or `Version[2]` for the second of several in a file. Only the whole project tells which one counts. */
export function propertyKey({ name, element }: Property): string {
	const project = element.parent?.parent;
	const same = project instanceof XmlElement ? sameProperty(project, name) : [];
	return same.length > 1 ? `${name}[${same.indexOf(element) + 1}]` : name;
}

/** Replaces the text of a property and leaves every other byte of the file as it is. */
export function editProperty(source: string, key: string, value: string): string | undefined {
	const [, name = key, position] = re2(/^(.+)\[(\d+)\]$/).exec(key) ?? [];
	const project = parseProject(source);
	const same = Result.isSuccess(project) ? sameProperty(project.success, name) : [];
	const element = position === undefined ? same.length === 1 ? same[0] : undefined : same[Number(position) - 1];
	const [text, ...others] = element?.children ?? [];
	if (!(text instanceof XmlText) || others.length || text.text.includes('$(')) return undefined;
	const written = source.slice(text.start, text.end);
	// The parser leaves comments and CDATA marks out of the text.
	if (written.includes('<')) return undefined;
	return source.slice(0, text.start) + written.replace(written.trim(), value) + source.slice(text.end);
}
