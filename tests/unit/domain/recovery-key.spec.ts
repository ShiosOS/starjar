import { describe, expect, it } from "vitest";
import {
  decodeRecoveryKey,
  encodeRecoveryKey,
  formatQrPayload,
  parseQrPayload,
} from "../../../src/shared/domain/privacy/recovery-key";
import { DomainError } from "../../../src/shared/domain/shared/errors";

function sampleKey(seed = 1): Uint8Array {
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) {
    bytes[i] = (i * 17 + seed * 31) & 0xff;
  }
  return bytes;
}

describe("RecoveryKey Base32 + CRC-16 codec", () => {
  it("round-trips a 256-bit key cleanly and formats in 5-character dashed groups", () => {
    const raw = sampleKey(3);
    const formatted = encodeRecoveryKey(raw);
    expect(formatted).toMatch(/^[A-Z2-7]{5}(-[A-Z2-7]{5}){10}$/);

    const decoded = decodeRecoveryKey(formatted);
    expect(decoded).toEqual(raw);
  });

  it("accepts lowercase and arbitrary spaces/hyphens when decoding", () => {
    const raw = sampleKey(7);
    const formatted = encodeRecoveryKey(raw).toLowerCase().replace(/-/g, " ");
    expect(decodeRecoveryKey(formatted)).toEqual(raw);
  });

  it("rejects any single-character corruption via CRC-16 checksum", () => {
    const formatted = encodeRecoveryKey(sampleKey(11));
    const replacement = formatted.startsWith("A") ? "B" : "A";
    const corrupted = `${replacement}${formatted.slice(1)}`;
    expect(() => decodeRecoveryKey(corrupted)).toThrow(DomainError);
  });

  it("rejects keys with invalid byte length or illegal Base32 characters", () => {
    expect(() => encodeRecoveryKey(new Uint8Array(16))).toThrow(DomainError);
    expect(() => decodeRecoveryKey("NOT-A-VALID-KEY")).toThrow(DomainError);
    expect(() => decodeRecoveryKey("00000-11111-88888-99999")).toThrow(DomainError);
  });

  it("round-trips QR payloads and accepts raw recovery keys as fallback", () => {
    const raw = sampleKey(19);
    const qrPayload = formatQrPayload(raw);
    expect(qrPayload.startsWith("our-points:v1:")).toBe(true);
    expect(parseQrPayload(qrPayload)).toEqual(raw);
    expect(parseQrPayload(encodeRecoveryKey(raw))).toEqual(raw);
  });
});
