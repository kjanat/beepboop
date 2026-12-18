import { Context, Effect, Layer } from 'effect';
import { fromPromise, fromSync } from '@/domain/problems/classify.ts';
import type { Readable } from '@/domain/problems/decoding.ts';
import { readOne } from '@/domain/problems/decoding.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import type { Singleton, Write } from '@/persistence/durable/keyspace.ts';
import { deletion, Keyspace } from '@/persistence/durable/keyspace.ts';

export interface Unreadable {
	readonly kind: 'unreadable';
	readonly value: unknown;
	readonly error: string;
}
export type Stored<A> = Readable<A> | Unreadable;
export type Entry<A> = Stored<A> & { readonly key: string; readonly id: string };

function stored<A>(decode: (value: unknown) => A, value: unknown): Stored<A> {
	return readOne(value, decode, (raw, error): Unreadable => ({ kind: 'unreadable', value: raw, error }));
}

const batchSize = 128;

export class DurableStorage extends Context.Service<DurableStorage, {
	readonly get: <A>(space: Keyspace<A>, id: string) => Effect.Effect<A | undefined, DomainError>;
	readonly find: <A>(space: Keyspace<A>, id: string) => Effect.Effect<Stored<A> | undefined, DomainError>;
	readonly has: <A>(space: Keyspace<A>, id: string) => Effect.Effect<boolean, DomainError>;
	readonly list: <A>(
		space: Keyspace<A>,
		limit?: number,
		after?: string,
	) => Effect.Effect<{ readonly id: string; readonly value: A }[], DomainError>;
	readonly entries: <A>(space: Keyspace<A>, limit?: number) => Effect.Effect<Entry<A>[], DomainError>;
	readonly ids: <A>(space: Keyspace<A>) => Effect.Effect<string[], DomainError>;
	readonly values: (keys: readonly string[]) => Effect.Effect<Map<string, unknown>, DomainError>;
	readonly put: <A>(space: Keyspace<A>, id: string, value: A) => Effect.Effect<void, DomainError>;
	readonly remove: <A>(space: Keyspace<A>, id: string) => Effect.Effect<void, DomainError>;
	readonly removeAll: <A>(space: Keyspace<A>, ids: readonly string[]) => Effect.Effect<void, DomainError>;
	readonly read: <A>(singleton: Singleton<A>) => Effect.Effect<A | undefined, DomainError>;
	readonly peek: <A>(singleton: Singleton<A>) => Effect.Effect<Stored<A> | undefined, DomainError>;
	readonly write: <A>(singleton: Singleton<A>, value: A) => Effect.Effect<void, DomainError>;
	readonly clear: <A>(singleton: Singleton<A>) => Effect.Effect<void, DomainError>;
	readonly writeAll: (writes: readonly Write[]) => Effect.Effect<void, DomainError>;
	readonly transaction: (batches: readonly (readonly Write[])[]) => Effect.Effect<void, DomainError>;
	readonly alarm: Effect.Effect<number | null, DomainError>;
	readonly setAlarm: (at: number) => Effect.Effect<void, DomainError>;
	readonly dump: Effect.Effect<Write[], DomainError>;
}>()('beepboopbot/persistence/DurableStorage') {
	static layer(storage: DurableObjectStorage): Layer.Layer<DurableStorage> {
		const raw = (key: string) => fromPromise((): Promise<unknown> => storage.get(key));
		const listed = (prefix: string, limit?: number, startAfter?: string) =>
			fromPromise(() =>
				storage.list({ prefix, ...(limit === undefined ? {} : { limit }), ...(startAfter ? { startAfter } : {}) })
			);
		const transaction = (batches: readonly (readonly Write[])[]) =>
			fromPromise(() =>
				storage.transaction(async txn => {
					for (const writes of batches) {
						const entries = [...new Map(writes.map(write => [write.key, write.value]))];
						const removed = entries.flatMap(([key, value]) => value === deletion ? [key] : []);
						const saved = entries.filter(([, value]) => value !== deletion);
						for (let i = 0; i < saved.length; i += batchSize) {
							await txn.put(Object.fromEntries(saved.slice(i, i + batchSize)));
						}
						for (let i = 0; i < removed.length; i += batchSize) {
							await txn.delete(removed.slice(i, i + batchSize));
						}
					}
				})
			);
		const decoded = <A>(decode: (value: unknown) => A, key: string) =>
			raw(key).pipe(Effect.flatMap(value => value === undefined ? Effect.undefined : fromSync(() => decode(value))));
		const found = <A>(decode: (value: unknown) => A, key: string) =>
			raw(key).pipe(Effect.map(value => value === undefined ? undefined : stored(decode, value)));
		const remove = (key: string) => fromPromise(() => storage.delete(key)).pipe(Effect.asVoid);
		return Layer.succeed(DurableStorage, {
			get: (space, id) => decoded(space.decode, Keyspace.key(space, id)),
			find: (space, id) => found(space.decode, Keyspace.key(space, id)),
			has: (space, id) => raw(Keyspace.key(space, id)).pipe(Effect.map(value => value !== undefined)),
			list: (space, limit, after) =>
				listed(space.prefix, limit, after === undefined ? undefined : Keyspace.key(space, after)).pipe(
					Effect.flatMap(entries =>
						fromSync(() =>
							[...entries].map(([key, value]) => ({ id: Keyspace.id(space, key), value: space.decode(value) }))
						)
					),
				),
			entries: (space, limit) =>
				listed(space.prefix, limit).pipe(
					Effect.map(entries =>
						[...entries].map(([key, value]) => ({ ...stored(space.decode, value), key, id: Keyspace.id(space, key) }))
					),
				),
			ids: space =>
				listed(space.prefix).pipe(Effect.map(entries => [...entries.keys()].map(key => Keyspace.id(space, key)))),
			values: keys => fromPromise(() => storage.get<unknown>([...keys])),
			put: (space, id, value) => fromPromise(() => storage.put(Keyspace.key(space, id), value)),
			remove: (space, id) => remove(Keyspace.key(space, id)),
			removeAll: (space, ids) =>
				fromPromise(() => storage.delete(ids.map(id => Keyspace.key(space, id)))).pipe(Effect.asVoid),
			read: singleton => decoded(singleton.decode, singleton.key),
			peek: singleton => found(singleton.decode, singleton.key),
			write: (singleton, value) => fromPromise(() => storage.put(singleton.key, value)),
			clear: singleton => remove(singleton.key),
			writeAll: writes =>
				writes.length > batchSize || writes.some(write => write.value === deletion)
					? transaction([writes])
					: fromPromise(() => storage.put(Object.fromEntries(writes.map(write => [write.key, write.value])))),
			transaction,
			alarm: fromPromise(() => storage.getAlarm()),
			setAlarm: at => fromPromise(() => storage.setAlarm(at)),
			dump: fromPromise(() => storage.list()).pipe(
				Effect.map(entries => [...entries].map(([key, value]) => ({ key, value }))),
			),
		});
	}
}
