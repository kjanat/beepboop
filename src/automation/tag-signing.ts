import { Clock, Context, Effect, Layer, Option } from 'effect';
import { Automation } from '@/automation/service.ts';
import { DomainError, precondition } from '@/domain/problems/domain-error.ts';
import type { PlannedRef, PlannedRefs, RefChange, RefPlan } from '@/domain/refs.ts';
import { plannedTagOid, tagObjectId, tagPayload } from '@/domain/refs.ts';
import { compareCommits } from '@/github/commit-resources.ts';
import { readGitRef } from '@/github/git-ref-resources.ts';
import type { RefUpdate } from '@/github/push-refs.ts';
import type { Signer } from '@/github/signing.ts';
import { TagSigner } from '@/github/signing.ts';
import type { GitHubRequests } from '@/github/transport.ts';
import { re2 } from '@/kernel/text/re2.ts';

const signerMissing = 'Signed tags require the signing service. Remove refs.signed to publish unsigned tags.';

const signingKey = Effect.fnUntraced(function*(signer: Signer) {
	const identity = yield* signer.identity;
	const user = re2(/^([^<>\n]+) <([^<>\s]+)>$/).exec(identity.userId);
	if (!user?.[1] || !user[2]) return yield* precondition('The signing key needs a user ID with a name and email');
	const seconds = Math.floor((yield* Clock.currentTimeMillis) / 1000);
	return {
		publicKey: identity.publicKey,
		name: user[1],
		email: user[2],
		seconds,
		tagger: `${identity.userId} ${seconds} +0000`,
	};
});

export const containsAncestry = Effect.fnUntraced(function*(
	gateway: GitHubRequests,
	repository: string,
	token: string,
	ancestry: string,
	head: string,
) {
	if (head === ancestry) return true;
	const compared = yield* compareCommits(gateway, repository, ancestry, head, token);
	return compared.status === 'ahead' && compared.merge_base_commit.sha === ancestry;
});

export class TagSigning extends Context.Service<TagSigning, {
	/** Decides about signing where the policy leaves it open: a new annotated tag is signed when a signer is available. */
	readonly sign: (plan: PlannedRefs, message?: string) => Effect.Effect<RefPlan, DomainError>;
	readonly publish: (
		repositoryId: number,
		plan: RefPlan,
		branch?: RefUpdate,
		beforeWrite?: Effect.Effect<void, DomainError>,
	) => Effect.Effect<void, DomainError>;
}>()('beepboop/automation/TagSigning') {
	static readonly layer = Layer.effect(
		TagSigning,
		Effect.gen(function*() {
			const { gateway } = yield* Automation;
			const signers = yield* TagSigner;
			const prepare = Effect.fnUntraced(function*(repository: string, repositoryId: number, change: RefChange) {
				const prefix = `object ${change.commit}\ntype commit\ntag ${change.name}\ntagger `;
				if (
					!change.annotated
					|| !change.object?.startsWith(prefix)
				) {
					return yield* precondition('Invalid planned tag name or target');
				}
				const parsed = re2(/^([^<>\n]+) <([^<>\s]+)> (\d+) \+0000\n\n([\s\S]+)$/).exec(
					change.object.slice(prefix.length),
				);
				const seconds = Number(parsed?.[3]);
				if (
					!parsed?.[1] || !parsed[2] || !parsed[4] || !Number.isSafeInteger(seconds) || seconds > 8_640_000_000_000
				) {
					return yield* precondition('Invalid planned tag object');
				}
				yield* gateway.prepareTag(repository, repositoryId, {
					name: change.name,
					commit: change.commit,
					message: parsed[4],
					tagger: {
						name: parsed[1],
						email: parsed[2],
						date: new Date(seconds * 1000).toISOString().replace('.000Z', 'Z'),
					},
					signed: change.signed,
					expectedOid: yield* tagObjectId(change.object),
				});
			});
			return TagSigning.of({
				sign: Effect.fnUntraced(function*(plan: PlannedRefs, message = `Release ${plan.version}`) {
					const needsObject = (change: PlannedRef) =>
						change.annotated && !change.object && (change.expected === null || change.replaces === true);
					const signable = plan.changes.some(change => needsObject(change) && change.signed !== false);
					const signer = signable ? yield* signers.current : Option.none<Signer>();
					const planned = plan.changes.map((change): RefChange => ({
						...change,
						signed: change.signed ?? (needsObject(change) && Option.isSome(signer)),
					}));
					if (Option.isNone(signer) && planned.some(change => needsObject(change) && change.signed)) {
						return yield* precondition(signerMissing);
					}
					const key = Option.isSome(signer) ? yield* signingKey(signer.value) : undefined;
					const seconds = Math.floor((yield* Clock.currentTimeMillis) / 1000);
					const changes = yield* Effect.forEach(
						planned,
						Effect.fnUntraced(function*(change) {
							if (!needsObject(change)) return change;
							if (!change.signed) {
								return {
									...change,
									object: tagPayload(
										change,
										`Release ${plan.version}`,
										`Beepboop <beepboop@users.noreply.github.com> ${seconds} +0000`,
									),
								};
							}
							if (!key || Option.isNone(signer)) return yield* precondition(signerMissing);
							const payload = tagPayload(change, message, key.tagger);
							const signature = yield* signer.value.sign(payload, `beepboop:${plan.repository}`);
							return { ...change, object: payload + signature + (signature.endsWith('\n') ? '' : '\n') };
						}),
					);
					return { ...plan, changes, ...(key ? { publicKey: key.publicKey } : {}) };
				}),
				publish: Effect.fnUntraced(function*(repositoryId, plan, branch, beforeWrite) {
					const { repository, distribution, versionTag } = plan;
					const targets = yield* Effect.forEach(
						plan.changes,
						Effect.fnUntraced(function*(change) {
							const oid = yield* plannedTagOid(change);
							if (!oid) return yield* precondition(`Invalid tag object for ${change.name}`);
							if (change.expected !== null && change.expected !== oid && !change.replaces) {
								return yield* precondition(`Unapproved tag movement for ${change.name}`);
							}
							return { change, oid };
						}),
					);
					const ancestry = distribution
						? {
							ref: `refs/heads/${distribution.branch}`,
							expected: distribution.expected,
							oid: distribution.ancestryCommit,
						}
						: branch;
					const inspect = Effect.fnUntraced(function*() {
						const refs = yield* gateway.tagRefs(repository, repositoryId);
						if (
							versionTag
							&& !refs.some(ref =>
								ref.name === versionTag.name && ref.oid === versionTag.oid && ref.commit === versionTag.commit
							)
						) {
							return yield* precondition(`Version tag ${versionTag.name} differs from the approved release`);
						}
						const updates: RefUpdate[] = [];
						const landed: string[] = [];
						for (const { change, oid } of targets) {
							const current = refs.find(ref => ref.name === change.name);
							const ref = `refs/tags/${change.name}`;
							if (current?.oid === oid && current.commit === change.commit) {
								if (change.annotated) {
									yield* gateway.verifyTag(repository, repositoryId, oid, change.name, change.commit, change.signed);
								}
								if (change.expected !== oid) landed.push(ref);
							} else if ((current?.oid ?? null) === change.expected && oid !== change.expected) {
								updates.push({ ref, expected: change.expected, oid });
							} else {
								return yield* precondition(
									`${ref} differs from the frozen plan (found ${current?.oid ?? 'absent'}, expected ${
										change.expected ?? 'absent'
									} or ${oid})`,
								);
							}
						}
						if (ancestry) {
							const token = yield* gateway.token(repository, repositoryId, { contents: 'read' });
							const head = yield* readGitRef(
								gateway,
								repository,
								'heads',
								ancestry.ref.slice('refs/heads/'.length),
								token,
							);
							const current = head?.object.sha ?? null;
							if (distribution?.landed) {
								if (
									head?.object.type !== 'commit'
									|| !(yield* containsAncestry(gateway, repository, token, ancestry.oid, head.object.sha))
								) return yield* precondition(`${ancestry.ref} no longer contains the distribution of this release`);
							} else if (current === ancestry.oid) landed.push(ancestry.ref);
							else if (current === ancestry.expected) updates.push(ancestry);
							else if (
								distribution && !updates.length && head?.object.type === 'commit'
								&& (yield* containsAncestry(gateway, repository, token, ancestry.oid, head.object.sha))
							) {
								// The merge landed and development continued. Never rewind the branch on a retry.
								landed.push(ancestry.ref);
							} else {
								return yield* precondition(
									`${ancestry.ref} differs from the frozen plan (found ${current ?? 'absent'})`,
								);
							}
						}
						if (updates.length && landed.length) {
							return yield* precondition(
								`Partial ref publication: ${landed.join(', ')} landed but ${updates[0]?.ref} did not`,
							);
						}
						return updates;
					});
					const updates = yield* inspect();
					if (!updates.length) return;
					if (beforeWrite) yield* beforeWrite;
					for (const { change, oid } of targets) {
						if (change.annotated && oid !== change.expected) yield* prepare(repository, repositoryId, change);
					}
					const result = yield* Effect.result(gateway.pushRefs(repository, repositoryId, updates));
					const observed = yield* Effect.result(inspect());
					if (observed._tag === 'Failure') {
						if (result._tag === 'Failure') {
							return yield* new DomainError({
								problem: result.failure.problem,
								cause: result.failure,
								message: `${result.failure.message}. Reconciliation failed: ${observed.failure.message}`,
							});
						}
						return yield* observed.failure;
					}
					if (observed.success.length) {
						if (result._tag === 'Failure') return yield* result.failure;
						return yield* precondition(`${observed.success[0]?.ref} did not land`);
					}
				}),
			});
		}),
	);
}
