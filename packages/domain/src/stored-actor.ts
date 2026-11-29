import { Schema } from 'effect';
import { formatActor, parseActor, systemComponents } from '@/domain/audit.ts';
import { mapped, mutableStruct } from '@/kernel/schema/structs.ts';

export const actorSchema = Schema.Union([
	mutableStruct({ kind: Schema.Literal('admin'), subject: Schema.String }),
	mutableStruct({
		kind: Schema.Literal('run'),
		runId: Schema.Finite,
		repositoryId: Schema.Finite,
		runAttempt: Schema.Finite,
	}),
	mutableStruct({ kind: Schema.Literal('run'), runId: Schema.Finite }),
	mutableStruct({ kind: Schema.Literal('system'), component: Schema.Literals(systemComponents) }),
	mutableStruct({ kind: Schema.Literal('setup'), execution: Schema.String }),
	mutableStruct({ kind: Schema.Literal('setup-publishing') }),
	mutableStruct({ kind: Schema.Literal('merge'), login: Schema.String }),
	mutableStruct({ kind: Schema.Literal('notification'), destination: Schema.String }),
	mutableStruct({ kind: Schema.Literal('action-start'), repository: Schema.String, runId: Schema.Finite }),
]);

export const actorText = mapped(Schema.String, actorSchema, value => parseActor(value), formatActor);

export const storedActor = Schema.Union([actorSchema, actorText]);
