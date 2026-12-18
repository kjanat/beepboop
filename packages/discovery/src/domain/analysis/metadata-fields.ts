import { re2 } from '@/kernel/text/re2.ts';
export const readmeFile = re2(/^readme(?:\.[^/]*)?$/i);
export const licenseFile = re2(/^(?:licen[cs]e|copying)[^/]*$/i);

export function filled(value: unknown): boolean {
	return typeof value === 'string' && value.trim() !== '';
}

export function lacking(fields: Record<string, boolean>): string[] {
	return Object.entries(fields).flatMap(([field, present]) => present ? [] : [field]);
}
