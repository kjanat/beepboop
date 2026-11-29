import { digestHex } from '@/kernel/crypto/digest.ts';

export const shaPattern = /^[0-9a-f]{40}$/;
export const sha256DigestPattern = /^sha256:[a-f0-9]{64}$/;
export const sha256HexPattern = /^[a-f0-9]{64}$/;
export const identifierPattern = /^[a-z][a-z0-9-]{0,63}$/;
export function sha256Hex(value: string | ArrayBuffer): Promise<string> {
	return digestHex('SHA-256', value);
}
