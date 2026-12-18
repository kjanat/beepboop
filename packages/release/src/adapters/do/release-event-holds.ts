import { Keyspace } from '@/persistence/durable/keyspace.ts';
import { Keys } from '@/release/adapters/do/keys.ts';

const marker = 'storage-migration:release-event-holds';
const batch = 128;

// Runs before the coordinator accepts requests. Only empty records are removed,
// so an interrupted migration can rebuild the complete index on the next start.
export async function migrateReleaseEventHolds(
	storage: Pick<DurableObjectStorage, 'get' | 'list' | 'put' | 'delete'>,
): Promise<void> {
	if (await storage.get(marker) === true) return;
	const stops = await storage.list({ prefix: Keys.releaseStopped.prefix });
	if (!stops.size) return;
	const empty: string[] = [];
	const events = new Map<string, Set<string>>();
	for (const [key, value] of stops) {
		const holds = Keys.releaseStopped.decode(value);
		if (!holds.length) empty.push(key);
		for (const hold of holds) {
			for (const id of hold.events) {
				const owners = events.get(id) ?? new Set<string>();
				owners.add(hold.owner);
				events.set(id, owners);
			}
		}
	}
	const index = [...events].map(([id, owners]) => [Keyspace.key(Keys.releaseEventHeld, id), [...owners]]);
	for (let i = 0; i < index.length; i += batch) {
		await storage.put(Object.fromEntries(index.slice(i, i + batch)));
	}
	for (let i = 0; i < empty.length; i += batch) {
		await storage.delete(empty.slice(i, i + batch));
	}
	await storage.put(marker, true);
}
