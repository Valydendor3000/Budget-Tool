// FILE: src/utils/crypto.ts  (TypeScript)
export type EncBlob = { iv: Uint8Array; salt: Uint8Array; ct: Uint8Array };

export async function deriveKey(pass: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder().encode(pass);
  const baseKey = await crypto.subtle.importKey('raw', enc, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 150_000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptData(key: CryptoKey, bytes: Uint8Array, salt: Uint8Array): Promise<EncBlob> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
  return { iv, salt, ct };
}

export async function decryptData(key: CryptoKey, blob: EncBlob): Promise<ArrayBuffer> {
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: blob.iv }, key, blob.ct);
}
