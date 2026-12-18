import { re2 } from '@/kernel/text/re2.ts';
export const shaPattern = /^[0-9a-f]{40}$/;
export const sha256DigestPattern = re2(/^sha256:[a-f0-9]{64}$/);
export const sha256HexPattern = re2(/^[a-f0-9]{64}$/);
export const identifierPattern = /^[a-z][a-z0-9-]{0,63}$/;
