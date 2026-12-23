import { bindings, defineConfig, exports, triggers } from 'cf/config';

const workerName = 'beepboop';
const workflowName = 'beepboop-release';

export default defineConfig({
	accountId: '83a61abe8741defe835d035b1f4e49af',
	worker: {
		name: workerName,
		compatibilityDate: '2026-10-20',
		compatibilityFlags: ['nodejs_compat', 'enable_abortsignal_rpc', 'enable_request_signal'],
		entrypoint: 'src/index.ts',
		workersDev: false,
		previewUrls: false,
		observability: {
			enabled: true,
			headSamplingRate: 1,
			redactQueryString: false,
			logs: {
				enabled: true,
				headSamplingRate: 1,
				invocationLogs: true,
				persist: true,
			},
			traces: {
				enabled: true,
				headSamplingRate: 1,
				persist: true,
			},
			issues: {
				enabled: true,
			},
		},
		domains: ['beepboop.kjanat.dev'],
		triggers: [
			triggers.scheduled({
				schedule: '*/10 * * * *',
			}),
			triggers.queue({
				deadLetterQueue: 'beepboop-notifications-dead-letters',
				maxRetries: 4,
				name: 'beepboop-notifications',
			}),
			triggers.queue({
				maxRetries: 0,
				name: 'beepboop-notifications-dead-letters',
			}),
		],
		env: {
			APPLICATION_ORIGIN: bindings.text('https://beepboop.kjanat.dev'),
			OPENAUTH_ISSUER: bindings.text('https://auth.kjanat.com'),
			OPENAUTH_CLIENT_ID: bindings.text('beepboop'),
			OWNER_ID: bindings.text('6353477'),
			ADMIN_SUBJECT: bindings.text('57513d5461547c30a38d12deeed83320'),
			VAULT_ACTIVE_KEY: bindings.text('v1'),
			GITHUB_APP_ID: bindings.secret(),
			GITHUB_APP_PRIVATE_KEY: bindings.secret(),
			GITHUB_WEBHOOK_SECRET: bindings.secret(),
			VAULT_KEYS: bindings.secret(),
			PREPARATION_ARTIFACTS: bindings.r2({ name: 'beepboop-preparation-artifacts' }),
			PREPARATION_ARTIFACT_RECOVERY_DAYS: bindings.text('report'),
			DB: bindings.d1({
				name: 'beepboop',
				id: '19241404-a424-4771-8093-0c13a22b0958',
			}),
			NOTIFICATION_QUEUE: bindings.queue({
				name: 'beepboop-notifications',
			}),
			SIGNER: bindings.worker({
				worker: 'gpg-signing-service',
				exportName: 'Signer',
			}),
			AUTOMATION: bindings.durableObject({
				worker: workerName,
				exportName: 'AutomationCoordinator',
			}),
			PUBLISH_BUDGET: bindings.durableObject({
				worker: workerName,
				exportName: 'PublishBudget',
			}),
			RELEASE_WORKFLOW: bindings.workflow({
				name: workflowName,
				worker: workerName,
				exportName: 'ReleaseWorkflow',
			}),
		},
		exports: {
			AutomationCoordinator: exports.durableObject({
				storage: 'sqlite',
			}),
			PublishBudget: exports.durableObject({
				storage: 'sqlite',
			}),
			ReleaseWorkflow: exports.workflow({
				name: workflowName,
			}),
		},
	},
});
