import { Schema } from 'effect';
import { permissionLevels } from '@/github/app.ts';

export const requestedPermissions = Schema.Record(Schema.String, Schema.Literals(permissionLevels));
