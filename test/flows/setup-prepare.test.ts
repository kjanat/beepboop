import { expect, test } from 'bun:test';
import { testActionRef } from '@root/test/support/action-refs.ts';
import { Result, Schema } from 'effect';
import { parse, stringify } from 'yaml';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { decodeSync, looseStruct } from '@/kernel/schema/structs.ts';
import { integrateWorkflow } from '@/setup/workflows/integrate.ts';

const file = 'prepare.yml';
const path = `.github/workflows/${file}`;
const context = '${{ steps.beepboop.outputs.context }}';
const uses = 'kjanat/beepboop/actions/prepare@v1';
const apply = { uses, with: { mode: 'apply', context } };
const submit = { uses, with: { mode: 'submit', context } };
const combined = { name: 'Apply and submit release changes', uses, with: { mode: 'combined', context } };
const namedApply = { ...apply, name: 'Apply release changes' };
const namedSubmit = { ...submit, name: 'Submit release changes' };
const check = { name: 'Prepare and validate', run: 'go test ./...' };

function workflow(...steps: unknown[]) {
	return stringify({ on: 'workflow_dispatch', jobs: { prepare: { 'runs-on': 'ubuntu-latest', steps } } });
}

function integrate(source?: string, commands = '') {
	const files: Record<string, string> = source ? { [path]: source } : {};
	const snapshot = {
		repository: { id: 1, name: 'octo/widget', defaultBranch: 'master' },
		sha: 'a'.repeat(40),
		files,
		paths: Object.keys(files),
	};
	const result = integrateWorkflow(testActionRef, snapshot, defaultStreamName, 'prepare', {
		file,
		existingTriggers: 'keep-and-report',
		commands,
		publicationSteps: {},
	}, []);
	if (Result.isFailure(result)) throw result.failure;
	return result.success;
}

const schema = looseStruct({ jobs: looseStruct({ prepare: looseStruct({ steps: Schema.Array(Schema.Unknown) }) }) });

function expectSteps(expected: unknown[], source?: string, commands = '') {
	const result = integrate(source, commands);
	expect(result.blockers).toEqual([]);
	const { steps } = decodeSync(schema, parse(result.content)).jobs.prepare;
	expect(steps[2]).toMatchObject({ with: { ref: '${{ fromJSON(steps.beepboop.outputs.context).sourceSha }}' } });
	expect(steps.slice(3)).toEqual(expected);
	const repeated = integrate(result.content, commands);
	expect(repeated.blockers).toEqual([]);
	expect(repeated.content).toBe(result.content);
	return result.content;
}

test('prepare combines adjacent actions when no commands run after checkout', () => {
	expectSteps([combined], undefined, '  \n');
	expectSteps([combined], workflow(apply, submit));
});

test('adding commands to a new or combined workflow wraps them in named prepare actions', () => {
	const expected = [namedApply, check, namedSubmit];
	expectSteps(expected, undefined, check.run);
	expectSteps(expected, workflow(apply, submit), check.run);
	const existing = expectSteps([combined]);
	expectSteps(expected, existing, check.run);
});

test('existing checks keep apply and submit separate even without configured commands', () => {
	const validate = { run: 'mise run check' };
	const expected = [namedApply, validate, namedSubmit];
	expectSteps(expected, workflow(validate));
	expectSteps(expected, workflow(apply, validate, submit));
});

test('customized adjacent actions keep their step identities and conditions', () => {
	const first = { ...apply, name: 'Update version', id: 'update' };
	const last = { ...submit, name: 'Submit version', if: "steps.update.outcome == 'success'" };
	expectSteps([first, last], workflow(first, last));
});

test('older action pins keep their original modes and revision', () => {
	const pin = `kjanat/beepboop/actions/prepare@${'b'.repeat(40)}`;
	expectSteps(
		[{ ...namedApply, uses: pin }, { ...namedSubmit, uses: pin }],
		workflow({ ...apply, uses: pin }, { ...submit, uses: pin }),
	);
});

test('a combined action cannot run before checkout of the planned commit', () => {
	const { steps } = decodeSync(schema, parse(integrate().content)).jobs.prepare;
	const early = workflow(combined, ...steps.slice(0, 3));
	expect(integrate(early).blockers.join()).toContain('checkout');
});

for (
	const [problem, steps] of [
		['combined with a split pair', [combined, apply, submit]],
		['duplicate combined', [combined, combined]],
		['duplicate apply', [apply, apply, submit]],
		['reversed pair', [submit, apply]],
		['missing submit', [apply]],
		['wrong begin context', [{ uses, with: { mode: 'combined', context: '${{ steps.other.outputs.context }}' } }]],
	] as const
) {
	test(`prepare rejects ${problem}`, () => {
		expect(integrate(workflow(...steps)).blockers.join()).toContain(
			'one combined step or an ordered apply and submit pair',
		);
	});
}
