import { Predicate } from 'effect';
import { precondition } from '@/domain/problems/domain-error.ts';

/** Use own mapping keys and numeric array indexes for both selection and mutation. */
export function versionFieldAt(data: unknown, path: readonly (string | number)[]) {
	for (const [index, key] of path.entries()) {
		if (
			!Predicate.isObjectOrArray(data) || Array.isArray(data) !== (typeof key === 'number')
			|| !Object.hasOwn(data, key)
		) {
			throw precondition('Version field is missing');
		}
		const value: unknown = Reflect.get(data, key);
		if (index === path.length - 1) {
			if (typeof value !== 'string') throw precondition('Version field must be a scalar string');
			return { parent: data, key, value };
		}
		data = value;
	}
	throw precondition('Version field is missing');
}
