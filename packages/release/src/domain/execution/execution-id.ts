import { Schema } from 'effect';

export const executionIdentifier = Schema.String.pipe(Schema.brand('ExecutionId'));
export type ExecutionId = typeof executionIdentifier.Type;
