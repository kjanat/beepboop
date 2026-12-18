import { Effect, Schema } from 'effect';
import { upstream } from '@/domain/problems/domain-error.ts';
import { base64 } from '@/kernel/crypto/base64.ts';
import { responseJson } from '@/kernel/http/body.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { re2 } from '@/kernel/text/re2.ts';
import { registryRequest } from '@/publication/registries/verification.ts';

const npm = 'https://registry.npmjs.org';
const cargo = 'https://crates.io/api/v1/crates';
const slsa = 'https://slsa.dev/provenance/v1';

const npmVersion = Schema.Struct({
	name: Schema.String,
	version: Schema.String,
	dist: Schema.Struct({ integrity: Schema.String }),
	_npmUser: Schema.Struct({ trustedPublisher: Schema.Struct({ id: Schema.Literal('github') }) }),
});
const attestations = Schema.Struct({
	attestations: Schema.Array(Schema.Struct({
		predicateType: Schema.String,
		bundle: Schema.Struct({ dsseEnvelope: Schema.Struct({ payload: Schema.String }) }),
	})),
});
const provenance = Schema.StringFromBase64.pipe(Schema.decodeTo(Schema.fromJsonString(Schema.Struct({
	predicateType: Schema.Literal(slsa),
	subject: Schema.Tuple([Schema.Struct({
		name: Schema.String,
		digest: Schema.Struct({ sha512: Schema.Uint8ArrayFromHex }),
	})]),
	predicate: Schema.Struct({
		buildDefinition: Schema.Struct({
			externalParameters: Schema.Struct({
				workflow: Schema.Struct({ repository: Schema.String, path: Schema.String }),
			}),
		}),
		runDetails: Schema.Struct({
			metadata: Schema.Struct({ invocationId: Schema.String.check(Schema.isPattern(/\/attempts\/[1-9]\d*$/)) }),
		}),
	}),
}))));
const crateVersion = Schema.Struct({
	version: Schema.Struct({
		crate: Schema.String,
		num: Schema.String,
		yanked: Schema.Literal(false),
		checksum: Schema.NonEmptyString,
		trustpub_data: Schema.Struct({
			provider: Schema.Literal('github'),
			repository: Schema.String,
			run_id: Schema.String,
		}),
	}),
});

export const checkUnpublishedPackage = Effect.fnUntraced(
	function*(manager: 'npm' | 'cargo', name: string, request: Fetcher) {
		const url = `${manager === 'npm' ? npm : cargo}/${encodeURIComponent(name)}`;
		const response = yield* registryRequest(request, url);
		if (response.status === 404) return true;
		if (response.status === 200) return false;
		return yield* upstream('registry', `Could not verify ${name} on ${manager} (HTTP ${response.status}).`);
	},
	Effect.scoped,
	Effect.mapError(error => error.problem.code === 'upstream' ? error : upstream('registry', error.message)),
);

/** Only a confirmed 404 permits an offer or credential delivery. */
export function unpublishedPackage(manager: 'npm' | 'cargo', name: string, request: Fetcher): Effect.Effect<boolean> {
	return checkUnpublishedPackage(manager, name, request).pipe(Effect.orElseSucceed(() => false));
}

const metadata = Effect.fnUntraced(function*(request: Fetcher, url: string) {
	const response = yield* registryRequest(request, url);
	return response.status === 200 ? yield* responseJson(response) : undefined;
});

function runNumber(value: string) {
	const number = Number(value);
	return Number.isSafeInteger(number) && number > 0 && String(number) === value ? number : undefined;
}

/** Require registry-reported trusted publishing for this run. Token publishes can also have provenance. */
export function trustedPublisherRun(
	publication: { manager: string; name: string; version: string; digest?: string },
	repository: string,
	workflow: string,
	request: Fetcher,
): Effect.Effect<number | undefined> {
	return Effect.gen(function*() {
		if (!repository || !workflow) return undefined;
		const { manager, name, version, digest } = publication;
		const pkg = encodeURIComponent(name);
		const tag = encodeURIComponent(version);
		if (manager === 'cargo') {
			const { version: entry } = yield* Schema.decodeUnknownEffect(crateVersion)(
				yield* metadata(request, `${cargo}/${pkg}/${tag}`),
			);
			// crates.io identifies the Actions run directly, without exposing a workflow filename.
			return entry.crate === name && entry.num === version && (!digest || entry.checksum === digest)
					&& entry.trustpub_data.repository === repository
				? runNumber(entry.trustpub_data.run_id)
				: undefined;
		}
		if (manager !== 'npm') return undefined;
		const entry = yield* Schema.decodeUnknownEffect(npmVersion)(yield* metadata(request, `${npm}/${pkg}/${tag}`));
		if (entry.name !== name || entry.version !== version || (digest && entry.dist.integrity !== digest)) {
			return undefined;
		}
		const response = yield* Schema.decodeUnknownEffect(attestations)(
			yield* metadata(request, `${npm}/-/npm/v1/attestations/${pkg}@${tag}`),
		);
		const statements = response.attestations.filter(item => item.predicateType === slsa);
		const statement = statements[0];
		if (!statement || statements.length !== 1) return undefined;
		const { subject: [subject], predicate } = yield* Schema.decodeEffect(provenance)(
			statement.bundle.dsseEnvelope.payload,
		);
		const source = predicate.buildDefinition.externalParameters.workflow;
		const repo = `https://github.com/${repository}`;
		const path = workflow.startsWith('.github/workflows/') ? workflow : `.github/workflows/${workflow}`;
		const invocation = predicate.runDetails.metadata.invocationId;
		const prefix = `${repo}/actions/runs/`;
		if (!invocation.startsWith(prefix)) return undefined;
		const run = re2(/^([1-9][0-9]*)\/attempts\/[1-9][0-9]*$/).exec(invocation.slice(prefix.length))?.[1];
		return subject.name === `pkg:npm/${pkg.replaceAll('%2F', '/')}@${tag}`
				&& subject.digest.sha512.length === 64 && entry.dist.integrity === `sha512-${base64(subject.digest.sha512)}`
				&& source.repository === repo && source.path === path
				&& run
			? runNumber(run)
			: undefined;
	}).pipe(Effect.scoped, Effect.orElseSucceed(() => undefined));
}
