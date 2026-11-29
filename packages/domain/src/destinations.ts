import type { ManagerDestinationId, RegistryDestinationId } from '@/domain/catalog.ts';
import { channelDestinationIds, destinationLabels } from '@/domain/catalog.ts';

export type ManifestDestinationId = 'winget';
export type Destination =
	| { kind: 'registry'; id: RegistryDestinationId; label: string }
	| { kind: 'manifest'; id: ManifestDestinationId; label: string };

export function registryDestination(id: RegistryDestinationId): Destination {
	return { kind: 'registry', id, label: destinationLabels[id] };
}
export const winget: Destination = { kind: 'manifest', id: 'winget', label: destinationLabels.winget };

export type Channel =
	| {
		destination: 'homebrew';
		kind: 'cask' | 'formula';
		repository: string;
		directory: string;
		name: string;
		manifest: string;
	}
	| { destination: 'scoop'; repository: string; directory: string; name: string; manifest: string }
	| { destination: 'aur'; name: string; manifest: string };
export type RepositoryChannel = Exclude<Channel, { destination: 'aur' }>;
export function channelManifestFile(channel: RepositoryChannel): string {
	return `${channel.name}.${channel.destination === 'scoop' ? 'json' : 'rb'}`;
}
export function channelKey(channel: Channel): string {
	return channel.destination === 'aur'
		? `aur:${channel.name}`
		: `${channel.destination}:${channel.repository}/${channel.directory}/${channel.name}`;
}
export function tracksBranch(channel: Channel): boolean {
	return channel.destination === 'aur' && channel.name.endsWith('-git');
}

export type RegistryState =
	| { state: 'published'; version: string }
	| { state: 'missing' }
	| { state: 'failed'; reason: string }
	| { state: 'unchecked' };
export const registryStateNames = ['published', 'missing', 'failed', 'unchecked'] as const satisfies readonly RegistryState[
	'state'
][];
export type RegistryStateName = (typeof registryStateNames)[number];
export type ChannelOutcome = Channel & (RegistryState | { state: 'tracking' });
export type RegistryOutcome = ({ destination: ManagerDestinationId } & RegistryState) | ChannelOutcome;
export function isChannelOutcome(outcome: RegistryOutcome): outcome is ChannelOutcome {
	return channelDestinationIds.some(id => id === outcome.destination);
}

export const notificationDestinationIdPattern = /^[\w-]{1,64}$/;
