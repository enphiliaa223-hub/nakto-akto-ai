export const INTERNAL_PASSWORD_AAD: string;
export const SESSION_TOKEN_AAD: string;
export function parseEncryptionKey(raw: string): Buffer;
export function encryptValue(
  plaintext: string,
  rawKey: string,
  aad: string,
): string;
export function decryptValue(
  payload: string,
  rawKey: string,
  aad: string,
): string;
