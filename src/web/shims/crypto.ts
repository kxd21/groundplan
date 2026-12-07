/** `node:crypto` for the browser build: SHA-256 and UUIDs, nothing else. */
import { sha256 } from '@noble/hashes/sha256';
import { Buffer } from 'buffer';

type Input = string | Uint8Array | ArrayBufferView;

function toBytes(data: Input, encoding?: string): Uint8Array {
  if (typeof data === 'string') return Buffer.from(data, (encoding as BufferEncoding) ?? 'utf8');
  if (data instanceof Uint8Array) return data;
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

export function createHash(algorithm: string) {
  if (algorithm.toLowerCase() !== 'sha256') {
    throw new Error(`hash ${algorithm} is not available in the browser build`);
  }
  const hash = sha256.create();
  const api = {
    update(data: Input, encoding?: string) {
      hash.update(toBytes(data, encoding));
      return api;
    },
    digest(encoding?: string) {
      const out = Buffer.from(hash.digest());
      return encoding ? out.toString(encoding as BufferEncoding) : out;
    },
  };
  return api;
}

export function randomUUID(): string {
  return globalThis.crypto.randomUUID();
}

export function randomBytes(size: number): Buffer {
  const out = new Uint8Array(size);
  globalThis.crypto.getRandomValues(out);
  return Buffer.from(out);
}

const unavailable = (what: string) => () => {
  throw new Error(`${what} is not available in the browser build`);
};

/** Signed catalogue and app updates are desktop-only. */
export const createPublicKey = unavailable('signature checking');
export const sign = unavailable('signing');
export const verify = unavailable('signature checking');

export default { createHash, randomUUID, randomBytes, createPublicKey, sign, verify };
