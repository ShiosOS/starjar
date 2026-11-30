import { env } from "cloudflare:workers";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import type { CipherEnvelope } from "../../../src/domain/privacy/cipher-envelope";
import { createWorkerApp, type WorkerEnv } from "../../../src/infrastructure/cloudflare/worker";

const cipherEnvelopeSchema = v.object({
  v: v.literal(1),
  iv: v.string(),
  ct: v.string(),
});

const householdStateResponseSchema = v.union([
  v.object({ initialized: v.literal(false) }),
  v.object({
    initialized: v.literal(true),
    household: v.object({
      assignerSlot: v.picklist(["partner_a", "partner_b"]),
      balance: v.number(),
      keyFingerprint: v.string(),
      encryptedProfile: cipherEnvelopeSchema,
      timezone: v.string(),
      version: v.number(),
      updatedAt: v.number(),
    }),
  }),
]);

describe("Story 1.3: Household Initialization & Encrypted Profile Persistence", () => {
  const FINGERPRINT = "abcdef0123456789abcdef0123456789";

  function createDevEnv(): WorkerEnv {
    return {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };
  }

  it("initializes household once, stores only ciphertext, and enforces Assigner-only profile updates", async () => {
    const app = createWorkerApp();
    const testEnv = createDevEnv();

    const beforeRes = await app.request(
      "http://example.com/api/household",
      { headers: { "X-Dev-Partner": "partner_a" } },
      testEnv,
    );
    expect(beforeRes.status).toBe(200);
    expect(v.parse(householdStateResponseSchema, await beforeRes.json())).toEqual({
      initialized: false,
    });

    const initialEnvelope: CipherEnvelope = {
      v: 1,
      iv: "aXZfMTIzNDU2Nzg5MDEy",
      ct: "ZW5jcnlwdGVkX3Byb2ZpbGVfdjE",
    };

    const initRes = await app.request(
      "http://example.com/api/household/init",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Partner": "partner_a",
        },
        body: JSON.stringify({
          assignerSlot: "partner_a",
          keyFingerprint: FINGERPRINT,
          encryptedProfile: initialEnvelope,
          timezone: "America/Los_Angeles",
        }),
      },
      testEnv,
    );
    expect(initRes.status).toBe(201);
    const initialized = v.parse(householdStateResponseSchema, await initRes.json());
    expect(initialized.initialized).toBe(true);
    if (initialized.initialized) {
      expect(initialized.household.assignerSlot).toBe("partner_a");
      expect(initialized.household.balance).toBe(0);
      expect(initialized.household.keyFingerprint).toBe(FINGERPRINT);
      expect(initialized.household.encryptedProfile).toEqual(initialEnvelope);
      expect(initialized.household.version).toBe(1);
    }

    const duplicateRes = await app.request(
      "http://example.com/api/household/init",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Partner": "partner_b",
        },
        body: JSON.stringify({
          assignerSlot: "partner_b",
          keyFingerprint: FINGERPRINT,
          encryptedProfile: initialEnvelope,
          timezone: "UTC",
        }),
      },
      testEnv,
    );
    expect(duplicateRes.status).toBe(409);

    const updatedEnvelope: CipherEnvelope = {
      v: 1,
      iv: "aXZfdXBkYXRlZF85ODc2",
      ct: "ZW5jcnlwdGVkX3Byb2ZpbGVfdjI",
    };

    const earnerUpdateRes = await app.request(
      "http://example.com/api/household/profile",
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Partner": "partner_b",
        },
        body: JSON.stringify({
          encryptedProfile: updatedEnvelope,
          timezone: "America/New_York",
        }),
      },
      testEnv,
    );
    expect(earnerUpdateRes.status).toBe(403);

    const assignerUpdateRes = await app.request(
      "http://example.com/api/household/profile",
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Partner": "partner_a",
        },
        body: JSON.stringify({
          encryptedProfile: updatedEnvelope,
          timezone: "America/New_York",
        }),
      },
      testEnv,
    );
    expect(assignerUpdateRes.status).toBe(200);
    const updated = v.parse(householdStateResponseSchema, await assignerUpdateRes.json());
    expect(updated.initialized).toBe(true);
    if (updated.initialized) {
      expect(updated.household.encryptedProfile).toEqual(updatedEnvelope);
      expect(updated.household.timezone).toBe("America/New_York");
      expect(updated.household.version).toBe(2);
    }

    const partnerBReadRes = await app.request(
      "http://example.com/api/household",
      { headers: { "X-Dev-Partner": "partner_b" } },
      testEnv,
    );
    expect(partnerBReadRes.status).toBe(200);
    const readByB = v.parse(householdStateResponseSchema, await partnerBReadRes.json());
    expect(readByB).toEqual(updated);
  });
});
