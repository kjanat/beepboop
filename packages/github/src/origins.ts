export const githubApiOrigin = 'https://api.github.com';
export const githubUploadsOrigin = 'https://uploads.github.com';
export const githubWebOrigin = 'https://github.com';
export const githubUserAgent = 'beepboop';

export function githubWebUrl(value: string | URL): URL | undefined {
	const url = typeof value === 'string' ? URL.parse(value) : value;
	return url?.origin === githubWebOrigin && !url.username && !url.password ? url : undefined;
}
