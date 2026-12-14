import type { GitHubRead } from '@/github/transport.ts';

export interface VerificationContext {
	repository: string;
	github: GitHubRead;
}
