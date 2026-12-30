import { Effect, Schema } from 'effect';
import { isMap, isScalar, isSeq } from 'yaml';
import { looseSchema } from '@/domain/parsing/schema-result.ts';
import { githubActionsYamlDocument, yamlData } from '@/domain/parsing/yaml.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { mutableRecord, mutableStruct } from '@/kernel/schema/structs.ts';

const actionSchema = mutableStruct({
	inputs: Schema.optional(
		Schema.NullOr(mutableRecord(Schema.String, mutableStruct({ required: looseSchema, default: looseSchema }))),
	),
	outputs: Schema.optional(Schema.NullOr(mutableRecord(Schema.String, Schema.Unknown))),
});

export type Bump = 'major' | 'minor' | 'patch';
export interface Contract {
	inputs: Map<string, boolean>;
	outputs: Set<string>;
}

export const sourcePrefix = 'packages/actions/actions/';

export const actionManifest = Effect.fnUntraced(function*(path: string, source: string) {
	const document = githubActionsYamlDocument(source);
	if (document.errors.length) return yield* precondition(`${path}: ${document.errors.join('\n')}`);
	const data = yield* Effect.try({
		try: () => yamlData(document),
		catch: error => precondition(`${path}: ${error}`),
	});
	const action = yield* Schema.decodeUnknownEffect(actionSchema)(data).pipe(
		Effect.mapError(error => precondition(`${path}: ${error.message}`)),
	);
	const contract: Contract = {
		inputs: new Map(
			Object.entries(action.inputs ?? {}).map(([name, input]) =>
				[name, input.required === true && input.default === undefined] as const
			),
		),
		outputs: new Set(Object.keys(action.outputs ?? {})),
	};
	const steps = document.getIn(['runs', 'steps']);
	let changed = false;
	if (isSeq(steps)) {
		const prefix = `$/${sourcePrefix}`;
		for (const step of steps.items) {
			if (!isMap(step)) continue;
			const uses = step.get('uses', true);
			if (!isScalar(uses) || typeof uses.value !== 'string' || !uses.value.startsWith(prefix)) continue;
			uses.value = `$/actions/${uses.value.slice(prefix.length)}`;
			changed = true;
		}
	}
	return { contract, content: changed ? document.toString({ lineWidth: 0 }) : source };
});

export function bump(previous: Map<string, Contract>, next: Map<string, Contract>): Bump {
	let level: Bump = 'patch';
	for (const [name, before] of previous) {
		const after = next.get(name);
		if (!after) return 'major';
		for (const output of before.outputs) if (!after.outputs.has(output)) return 'major';
		for (const [input, required] of after.inputs) {
			const old = before.inputs.get(input);
			if (required && old !== true) return 'major';
			if (old === undefined) level = 'minor';
		}
		for (const input of before.inputs.keys()) if (!after.inputs.has(input)) return 'major';
		for (const output of after.outputs) if (!before.outputs.has(output)) level = 'minor';
	}
	for (const name of next.keys()) if (!previous.has(name)) level = 'minor';
	return level;
}
