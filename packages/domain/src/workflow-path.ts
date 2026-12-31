export const workflowDirectory = '.github/workflows/';

export function workflowPath(file: string): string;
/** Undefined for an operation without a workflow, which no run on GitHub matches. */
export function workflowPath(file: string | undefined): string | undefined;
export function workflowPath(file: string | undefined): string | undefined {
	return file === undefined ? undefined : `${workflowDirectory}${file}`;
}

export function isWorkflowPath(path: string): boolean {
	return path.startsWith(workflowDirectory);
}

export function workflowRef(repository: string, file: string, ref: string): string;
export function workflowRef(repository: string, file: string | undefined, ref: string): string | undefined;
export function workflowRef(repository: string, file: string | undefined, ref: string): string | undefined {
	return file === undefined ? undefined : `${repository}/${workflowPath(file)}@${ref}`;
}
