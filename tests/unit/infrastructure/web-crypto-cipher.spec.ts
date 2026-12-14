import { describe, expect, it } from "vitest";
import { formatAad, type AadContext } from "../../../src/shared/domain/privacy/cipher-envelope";
import { createWebCryptoCipher } from "../../../src/client/adapters/web-crypto-cipher";

describe("WebCrypto AES-256-GCM cipher with AAD binding", () => {
  const cipher = createWebCryptoCipher();

  it("encrypts and decrypts JSON payloads using unique random IVs", async () => {
    const key = cipher.generateRawKey();
    const aad: AadContext = { entity: "household", id: "primary", field: "profile" };
    const secret = { memberAName: "Alex", currencyName: "Stars", currencyEmoji: "✨" };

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

  it("keeps jar-primary AAD backwards compatible while cryptographically binding non-primary Jars", async () => {
    expect(formatAad({ entity: "quest", id: "q1", field: "payload" })).toBe(
      "starjar:v1:quest:q1:payload",
    );
    expect(formatAad({ entity: "quest", id: "q1", field: "payload", jarId: "jar-primary" })).toBe(
      "starjar:v1:quest:q1:payload",
    );
    expect(formatAad({ entity: "quest", id: "q1", field: "payload", jarId: "jar-charlie" })).toBe(
      "starjar:v1:jar:jar-charlie:quest:q1:payload",
    );
    expect(() =>
      formatAad({ entity: "quest", id: "q1", field: "payload", jarId: "   " }),
    ).toThrow();
    expect(() => formatAad({ entity: "quest", id: "q1:inject", field: "payload" })).toThrow();
    expect(() => formatAad({ entity: "quest", id: "q1", field: "payload:extra" })).toThrow();
    expect(() =>
      formatAad({ entity: "quest", id: "q1", field: "payload", jarId: "jar:bad" }),
    ).toThrow();
    expect(() => formatAad({ entity: "quest", id: "q1 bad", field: "payload" })).toThrow();
    expect(() => formatAad({ entity: "quest", id: "q1\n", field: "payload" })).toThrow();

    const sharedKey = cipher.generateRawKey();
    const primaryEnvelope = await cipher.encryptJson(
      sharedKey,
      { entity: "quest", id: "q1", field: "payload" },
      { title: "Primary Jar Task" },
    );

    await expect(
      cipher.decryptJson(
        sharedKey,
        { entity: "quest", id: "q1", field: "payload", jarId: "jar-primary" },
        primaryEnvelope,
      ),
    ).resolves.toEqual({ title: "Primary Jar Task" });

    await expect(
      cipher.decryptJson(
        sharedKey,
        { entity: "quest", id: "q1", field: "payload", jarId: "jar-charlie" },
        primaryEnvelope,
      ),
    ).rejects.toThrow();

    const charlieEnvelope = await cipher.encryptJson(
      sharedKey,
      { entity: "quest", id: "q1", field: "payload", jarId: "jar-charlie" },
      { title: "Charlie Jar Task" },
    );

    await expect(
      cipher.decryptJson(
        sharedKey,
        { entity: "quest", id: "q1", field: "payload", jarId: "jar-dana" },
        charlieEnvelope,
      ),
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
