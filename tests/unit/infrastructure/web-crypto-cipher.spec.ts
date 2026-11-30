import { describe, expect, it } from "vitest";
import type { AadContext } from "../../../src/shared/domain/privacy/cipher-envelope";
import { createWebCryptoCipher } from "../../../src/client/adapters/web-crypto-cipher";

describe("WebCrypto AES-256-GCM cipher with AAD binding", () => {
  const cipher = createWebCryptoCipher();

  it("encrypts and decrypts JSON payloads using unique random IVs", async () => {
    const key = cipher.generateRawKey();
    const aad: AadContext = { entity: "household", id: "primary", field: "profile" };
    const secret = { partnerAName: "Alex", currencyName: "Stars", currencyEmoji: "✨" };

    const env1 = await cipher.encryptJson(key, aad, secret);
    const env2 = await cipher.encryptJson(key, aad, secret);

    expect(env1.iv).not.toBe(env2.iv);
    expect(env1.ct).not.toContain("Alex");
    expect(env1.ct).not.toContain("Stars");

    const decrypted = await cipher.decryptJson(key, aad, env1);
    expect(decrypted).toEqual(secret);
  });

  it("rejects decryption when AAD entity, id, or field does not match (prevents ciphertext swapping)", async () => {
    const key = cipher.generateRawKey();
    const originalAad: AadContext = { entity: "quest", id: "quest-1", field: "payload" };
    const envelope = await cipher.encryptJson(key, originalAad, { title: "Secret quest" });

    await expect(
      cipher.decryptJson(key, { entity: "quest", id: "quest-2", field: "payload" }, envelope),
    ).rejects.toThrow();

    await expect(
      cipher.decryptJson(key, { entity: "quest", id: "quest-1", field: "note" }, envelope),
    ).rejects.toThrow();

    await expect(
      cipher.decryptJson(key, { entity: "reward", id: "quest-1", field: "payload" }, envelope),
    ).rejects.toThrow();
  });

  it("computes deterministic, non-reversible 32-char hex fingerprints that differ per key", async () => {
    const keyA = cipher.generateRawKey();
    const keyB = cipher.generateRawKey();

    const fpA1 = await cipher.computeFingerprint(keyA);
    const fpA2 = await cipher.computeFingerprint(keyA);
    const fpB = await cipher.computeFingerprint(keyB);

    expect(fpA1).toMatch(/^[0-9a-f]{32}$/);
    expect(fpA1).toBe(fpA2);
    expect(fpA1).not.toBe(fpB);
  });
});
