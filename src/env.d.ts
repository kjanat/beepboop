/// <reference types="astro/client" />
declare namespace App {
	interface Locals {
		actor?: string;
		cfContext?: ExecutionContext;
	}
}

declare namespace Cloudflare {
	interface Env {
		// cf types cannot infer the RPC class for a Durable Object bound by Worker name.
		AUTOMATION: import('@/automation/service.ts').AutomationBindings['AUTOMATION'];
	}
}
