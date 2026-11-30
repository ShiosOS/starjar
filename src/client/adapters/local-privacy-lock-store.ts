import { createStore, get, set } from "idb-keyval";
import * as v from "valibot";
import type { PrivacyLockPort } from "../application/ports";
import {
  DEFAULT_PRIVACY_LOCK_CONFIG,
  type PrivacyLockConfig,
} from "../../shared/domain/device/device-preferences";

const PRIVACY_LOCK_KEY = "privacy-lock";
const PBKDF2_ITERATIONS = 100_000;

const privacyLockSchema = v.object({
  pinEnabled: v.boolean(),
  pinSaltHex: v.nullable(v.string()),
  pinHashHex: v.nullable(v.string()),
  blurOnBackground: v.boolean(),
});

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) {
    out += byte.toString(16).padStart(2, "0");
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const length = Math.floor(hex.length / 2);
  const buffer = new ArrayBuffer(length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < length; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function createLocalPrivacyLockStore(): PrivacyLockPort {
  const store = createStore("our-points-device-prefs", "prefs");
  const encoder = new TextEncoder();
  let memoryFallback: PrivacyLockConfig = DEFAULT_PRIVACY_LOCK_CONFIG;

  return {
    async load(): Promise<PrivacyLockConfig> {
      try {
        const stored = await get<unknown>(PRIVACY_LOCK_KEY, store);
        const parsed = v.safeParse(privacyLockSchema, stored);
        if (parsed.success) {
          memoryFallback = parsed.output;
          return parsed.output;
        }
        return DEFAULT_PRIVACY_LOCK_CONFIG;
      } catch (_error) {
        return memoryFallback;
      }
    },

    async save(config: PrivacyLockConfig): Promise<void> {
      try {
        await set(PRIVACY_LOCK_KEY, config, store);
        memoryFallback = config;
      } catch (_error) {
        memoryFallback = config;
      }
    },

    generateSaltHex(): string {
      const salt = new Uint8Array(16);
      crypto.getRandomValues(salt);
      return bytesToHex(salt);
    },

    async hashPin(pin: string, saltHex: string): Promise<string> {
      const keyMaterial = await crypto.subtle.importKey(
        "raw",
        encoder.encode(`our-points:v1:pin:${pin}`),
        { name: "PBKDF2" },
        false,
        ["deriveBits"],
      );
      const derivedBits = await crypto.subtle.deriveBits(
        {
          name: "PBKDF2",
          salt: hexToBytes(saltHex),
          iterations: PBKDF2_ITERATIONS,
          hash: "SHA-256",
        },
        keyMaterial,
        256,
      );
      return bytesToHex(new Uint8Array(derivedBits));
    },
  };
}
