import { re2 } from '@/kernel/text/re2.ts';

/** NuGet drops build metadata, leading zeros and a fourth part of zero, and adds missing parts. */
export function normalizedNugetVersion(version: string): string {
	const [main = ''] = version.split('+');
	const dash = main.indexOf('-');
	const numbers = (dash < 0 ? main : main.slice(0, dash)).split('.');
	if (!numbers.every(part => re2(/^\d+$/).test(part))) return version;
	const parts = numbers.map(part => part.replace(re2(/^0+(\d)/), '$1'));
	while (parts.length < 3) parts.push('0');
	if (parts.length === 4 && parts[3] === '0') parts.pop();
	return parts.join('.') + (dash < 0 ? '' : main.slice(dash));
}
