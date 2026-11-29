import type { BinaryBuild, BinaryTarget } from '@/domain/binary-platforms.ts';
import type { ReservedOperation } from '@/domain/release-operation.ts';
import type { ConfigurableStart } from '@/domain/release-start.ts';
import type { SetupChoices } from '@/domain/setup-choices-and-requests.ts';
import type { ApprovalPolicy, TriggerHandover, VersionBump, Versioning, VersionPrMerge } from '@/domain/setup-terms.ts';
import type { StreamName } from '@/domain/stream-name.ts';

export type SetupWorkflow = NonNullable<SetupChoices['streams'][number]['release']>;
export type SetupPreparationWorkflow = NonNullable<SetupChoices['streams'][number]['prepare']>;
export type SetupOperation = NonNullable<SetupChoices['streams'][number]['operations']>[number];

export type { TriggerHandover, Versioning };
export type SetupOption =
	| { kind: 'package'; stream: StreamName; package: string }
	| { kind: 'workflow'; stream: StreamName; operation: ReservedOperation; file: string; job?: string }
	| { kind: 'versioning'; stream: StreamName; value: Versioning }
	| { kind: 'approval'; stream: StreamName; value: ApprovalPolicy }
	| { kind: 'start'; stream: StreamName; value: ConfigurableStart }
	| { kind: 'bump'; stream: StreamName; value: VersionBump }
	| { kind: 'versionPrMerge'; stream: StreamName; value: VersionPrMerge }
	| { kind: 'triggers'; stream: StreamName; operation: ReservedOperation; value: TriggerHandover }
	| { kind: 'binary'; stream: StreamName; build: BinaryBuild; targets: BinaryTarget[] }
	| { kind: 'target'; stream: StreamName; target: BinaryTarget };
export interface SetupEdit {
	repositoryId: number;
	number: number;
	head: string;
	body: string;
	choices: SetupChoices;
	due: number;
}
