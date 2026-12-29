import { isRecord } from '@/kernel/collections/records.ts';

export const executionIdInput = 'beepboop_execution_id';
export const operationInput = 'beepboop_operation';
export const releaseTagInput = 'beepboop_release_tag';
export const titleInput = 'beepboop_title';

export function taggedRecoveryInputs(inputs: Readonly<Record<string, unknown>>): boolean {
	const provided = [executionIdInput, releaseTagInput, titleInput];
	return provided.every(name => {
		const input = inputs[name];
		return isRecord(input) && input.type === 'string';
	})
		&& Object.entries(inputs).every(([name, value]) =>
			provided.includes(name) || !isRecord(value) || value.required !== true || Object.hasOwn(value, 'default')
		);
}
