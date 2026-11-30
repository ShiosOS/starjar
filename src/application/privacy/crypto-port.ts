import type { AadContext, CipherEnvelope } from "../../domain/privacy/cipher-envelope";

export interface CipherPort {
  generateRawKey(): Uint8Array;
  computeFingerprint(rawKey: Uint8Array): Promise<string>;
  encryptJson(rawKey: Uint8Array, aad: AadContext, value: unknown): Promise<CipherEnvelope>;
  decryptJson(rawKey: Uint8Array, aad: AadContext, envelope: CipherEnvelope): Promise<unknown>;
}

export interface KeyStorePort {
  loadKey(scope: string): Promise<Uint8Array | null>;
  saveKey(scope: string, rawKey: Uint8Array): Promise<void>;
  clearKey(scope: string): Promise<void>;
}
