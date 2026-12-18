import { re2 } from '@/kernel/text/re2.ts';
export const sections = [
	'overview',
	'repositories',
	'packages',
	'notifications',
	'releases',
	'executions',
	'winget',
	'secrets',
	'activity',
	'security',
] as const;
export type Section = (typeof sections)[number];

export interface SectionPage {
	path: string;
	nav: string;
	title: string;
	description: string;
}

export const sectionPages = {
	overview: {
		path: '/',
		nav: 'Overview',
		title: 'Release overview',
		description: 'Follow releases from preparation to every required publication.',
	},
	repositories: {
		path: '/repositories',
		nav: 'Repositories',
		title: 'Repositories',
		description: 'Connect a project and review how its packages reach their users.',
	},
	packages: {
		path: '/packages',
		nav: 'Packages',
		title: 'Packages',
		description: 'Watch the packages you publish and the ones your repositories depend on.',
	},
	notifications: {
		path: '/notifications',
		nav: 'Notifications',
		title: 'Notifications',
		description: 'Choose where package releases are announced.',
	},
	releases: {
		path: '/releases',
		nav: 'Prepare a release',
		title: 'Prepare a release',
		description: 'Select a repository and release stream to prepare a version change or start a release.',
	},
	executions: {
		path: '/executions',
		nav: 'Workflow runs',
		title: 'Workflow runs',
		description: 'Track workflow runs, review publication failures and retry releases.',
	},
	winget: {
		path: '/winget',
		nav: 'WinGet',
		title: 'WinGet submissions',
		description: 'Submit published releases to microsoft/winget-pkgs and follow their review.',
	},
	secrets: {
		path: '/secrets',
		nav: 'Credentials',
		title: 'Credentials',
		description: 'Store publishing credentials and choose which workflows may use them.',
	},
	activity: {
		path: '/activity',
		nav: 'Activity',
		title: 'Activity',
		description: 'Review workflow runs and access changes.',
	},
	security: {
		path: '/security',
		nav: 'Authenticators',
		title: 'Authenticators and CLI sessions',
		description: 'Manage authenticators and sign out CLI sessions.',
	},
} as const satisfies Record<Section, SectionPage>;

export function sectionAt(path: string): Section | undefined {
	const normalized = path.replace(re2(/\/$/), '') || '/';
	return sections.find(entry => sectionPages[entry].path === normalized);
}

export const dashboardPaths: ReadonlySet<string> = new Set(sections.map(entry => sectionPages[entry].path));

export function executionHref(id: string): string {
	const encoded = encodeURIComponent(id);
	return `${sectionPages.executions.path}?execution=${encoded}#${encoded}`;
}
