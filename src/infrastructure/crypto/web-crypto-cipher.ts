import type { CipherPort } from "../../application/privacy/crypto-port";
import {
  formatAad,
  type AadContext,
  type CipherEnvelope,
} from "../../domain/privacy/cipher-envelope";
import { DomainError } from "../../domain/shared/errors";

const KEY_BYTE_LENGTH = 32;
const IV_BYTE_LENGTH = 12;
const FINGERPRINT_DOMAIN_TAG = "our-points-keycheck-v1";

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(segment: string): Uint8Array {
  const padded = segment.replace(/-/g, "+").replace(/_/g, "/");
  const remainder = padded.length % 4;
  if (remainder === 1) {
    throw new DomainError("INVALID_INPUT", "Invalid Base64URL ciphertext encoding.");
  }
  const normalized = remainder === 0 ? padded : padded + "=".repeat(4 - remainder);
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toHex(bytes: Uint8Array): string {
  let hex = "";
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function importAesKey(rawKey: Uint8Array, usages: ("encrypt" | "decrypt")[]) {
  if (rawKey.length !== KEY_BYTE_LENGTH) {
    throw new DomainError("INVALID_INPUT", "AES-256-GCM key must be 32 bytes.");
  }
  return crypto.subtle.importKey("raw", toArrayBuffer(rawKey), { name: "AES-GCM" }, false, usages);
}

export function createWebCryptoCipher(): CipherPort {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  return {
    generateRawKey(): Uint8Array {
      const bytes = new Uint8Array(KEY_BYTE_LENGTH);
      crypto.getRandomValues(bytes);
      return bytes;
    },

    async computeFingerprint(rawKey: Uint8Array): Promise<string> {
      if (rawKey.length !== KEY_BYTE_LENGTH) {
        throw new DomainError("INVALID_INPUT", "Key must be 32 bytes to compute fingerprint.");
      }
      const tagBytes = encoder.encode(FINGERPRINT_DOMAIN_TAG);
      const combined = new Uint8Array(rawKey.length + tagBytes.length);
      combined.set(rawKey, 0);
      combined.set(tagBytes, rawKey.length);
      const digest = await crypto.subtle.digest("SHA-256", toArrayBuffer(combined));
      return toHex(new Uint8Array(digest).subarray(0, 16));
    },

    async encryptJson(
      rawKey: Uint8Array,
      aad: AadContext,
      value: unknown,
    ): Promise<CipherEnvelope> {
      const key = await importAesKey(rawKey, ["encrypt"]);
      const iv = new Uint8Array(IV_BYTE_LENGTH);
      crypto.getRandomValues(iv);
      const additionalData = encoder.encode(formatAad(aad));
      const plaintext = encoder.encode(JSON.stringify(value));

      const ciphertext = await crypto.subtle.encrypt(
        {
          name: "AES-GCM",
          iv: toArrayBuffer(iv),
          additionalData: toArrayBuffer(additionalData),
        },
        key,
        toArrayBuffer(plaintext),
      );

      return {
        v: 1,
        iv: toBase64Url(iv),
        ct: toBase64Url(new Uint8Array(ciphertext)),
      };
    },

    async decryptJson(
      rawKey: Uint8Array,
      aad: AadContext,
      envelope: CipherEnvelope,
    ): Promise<unknown> {
      const key = await importAesKey(rawKey, ["decrypt"]);
      const iv = fromBase64Url(envelope.iv);
      if (iv.length !== IV_BYTE_LENGTH) {
        throw new DomainError("INVALID_INPUT", "Invalid AES-GCM IV length.");
      }
      const ciphertext = fromBase64Url(envelope.ct);
      const additionalData = encoder.encode(formatAad(aad));

      const plaintext = await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: toArrayBuffer(iv),
          additionalData: toArrayBuffer(additionalData),
        },
        key,
        toArrayBuffer(ciphertext),
      );

      return JSON.parse(decoder.decode(new Uint8Array(plaintext)));
    },
  };
}
