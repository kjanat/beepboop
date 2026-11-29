import type { BinaryBuild, BinaryTarget } from '@/domain/binary-platforms.ts';
import type { ReservedOperation } from '@/domain/release-operation.ts';
import type { ApprovalPolicy, ConfigurableStart, VersionBump } from '@/domain/release-start.ts';
import type { SetupChoices } from '@/domain/setup-choices-and-requests.ts';
import type { TriggerHandover, Versioning, VersionPrMerge } from '@/domain/setup-terms.ts';

export type SetupWorkflow = NonNullable<SetupChoices['streams'][number]['prepare']>;
export type SetupOperation = NonNullable<SetupChoices['streams'][number]['operations']>[number];

export type { TriggerHandover, Versioning };
export type SetupOption =
	| { kind: 'package'; stream: string; package: string }
	| { kind: 'workflow'; stream: string; operation: ReservedOperation; file: string; job?: string }
	| { kind: 'versioning'; stream: string; value: Versioning }
	| { kind: 'approval'; stream: string; value: ApprovalPolicy }
	| { kind: 'start'; stream: string; value: ConfigurableStart }
	| { kind: 'bump'; stream: string; value: VersionBump }
	| { kind: 'versionPrMerge'; stream: string; value: VersionPrMerge }
	| { kind: 'triggers'; stream: string; operation: ReservedOperation; value: TriggerHandover }
	| { kind: 'binary'; stream: string; build: BinaryBuild; targets: BinaryTarget[] }
	| { kind: 'target'; stream: string; target: BinaryTarget };
export interface SetupEdit {
	repositoryId: number;
	number: number;
	head: string;
	body: string;
	choices: SetupChoices;
	due: number;
}
