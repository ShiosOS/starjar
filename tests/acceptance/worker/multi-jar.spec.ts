import { env } from "cloudflare:workers";
import * as v from "valibot";
import { beforeAll, describe, expect, it } from "vitest";
import type { JwksFetcher, RsaSigningJwk } from "../../../src/server/cloudflare/access-auth";
import { createWorkerApp, type WorkerEnv } from "../../../src/server/cloudflare/worker";
import {
  activityPageDtoSchema,
  adjustPointsResponseSchema,
  authenticatedMemberSchema,
  customThemeMutationDtoSchema,
  instanceMemberSchema,
  jarMemberSchema,
  jarSnapshotSchema,
  jarSummarySchema,
  jarSyncStateDtoSchema,
  questActionResponseSchema,
  questMutationDtoSchema,
  redemptionActionResponseSchema,
  rewardMutationDtoSchema,
  setActivityReactionResponseSchema,
  swapRolesResponseSchema,
} from "../../../src/shared/contracts/wire-schemas";
import type { CipherEnvelope } from "../../../src/shared/domain/privacy/cipher-envelope";

const SAMPLE_ENVELOPE: CipherEnvelope = {
  v: 1,
  iv: "c2FtcGxlX2l2XzEyMzQ",
  ct: "ZW5jcnlwdGVkX3BheWxvYWQ",
};

const UPDATED_ENVELOPE: CipherEnvelope = {
  v: 1,
  iv: "dXBkYXRlZF9pdl8xMjM0",
  ct: "dXBkYXRlZF9wYXlsb2Fk",
};

const FINGERPRINT_A = "0123456789abcdef0123456789abcdef";
const FINGERPRINT_B = "fedcba9876543210fedcba9876543210";

const memberListSchema = v.object({
  members: v.array(instanceMemberSchema),
});

const memberMutationSchema = v.object({
  member: instanceMemberSchema,
});

const jarListSchema = v.object({
  jars: v.array(jarSummarySchema),
});

const jarMutationSchema = v.object({
  jar: jarSnapshotSchema,
});

const addJarMemberResponseSchema = v.object({
  member: jarMemberSchema,
  members: v.array(jarMemberSchema),
  version: v.number(),
});

const removeJarMemberResponseSchema = v.object({
  removed: v.boolean(),
  members: v.array(jarMemberSchema),
  version: v.number(),
});

const deleteJarResponseSchema = v.object({
  deleted: v.boolean(),
  jarId: v.string(),
});

const jarSwapResponseSchema = v.object({
  household: swapRolesResponseSchema.entries.household,
  jar: jarSnapshotSchema,
  entries: swapRolesResponseSchema.entries.entries,
});

interface SigningFixture {
  readonly kid: string;
  readonly privateKey: CryptoKey;
  readonly publicJwk: RsaSigningJwk;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function createSigningFixture(kid: string): Promise<SigningFixture> {
  const generated = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  if (!("privateKey" in generated)) {
    throw new Error("Expected asymmetric CryptoKeyPair.");
  }
  const jwk = await crypto.subtle.exportKey("jwk", generated.publicKey);
  if (
    jwk instanceof ArrayBuffer ||
    jwk.kty !== "RSA" ||
    jwk.n === undefined ||
    jwk.e === undefined
  ) {
    throw new Error("Expected RSA JsonWebKey.");
  }
  return {
    kid,
    privateKey: generated.privateKey,
    publicJwk: { kty: "RSA", n: jwk.n, e: jwk.e, kid, alg: "RS256", use: "sig" },
  };
}

async function signAccessJwt(
  fixture: SigningFixture,
  email: string,
  teamDomain: string,
  aud: string,
  nowSeconds: number,
): Promise<string> {
  const encoder = new TextEncoder();
  const headerSegment = toBase64Url(
    encoder.encode(JSON.stringify({ alg: "RS256", typ: "JWT", kid: fixture.kid })),
  );
  const payloadSegment = toBase64Url(
    encoder.encode(
      JSON.stringify({
        email,
        aud: [aud],
        iss: `https://${teamDomain}`,
        exp: nowSeconds + 600,
      }),
    ),
  );
  const signingInput = `${headerSegment}.${payloadSegment}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    fixture.privateKey,
    encoder.encode(signingInput),
  );
  return `${signingInput}.${toBase64Url(new Uint8Array(signature))}`;
}

describe("Issue #64: Zero-Maintenance Access Auth, Member Invites, & Multi-Jar Backend", () => {
  const TEAM_DOMAIN = "family.cloudflareaccess.com";
  const AUD = "multi-jar-aud-tag";
  const NOW_SECONDS = 1_800_000_000;

  let signingKey: SigningFixture;

  beforeAll(async () => {
    signingKey = await createSigningFixture("kid-multijar");
  });

  function createProdAppAndEnv(): {
    app: ReturnType<typeof createWorkerApp>;
    workerEnv: WorkerEnv;
    authHeaders: (email: string) => Promise<Record<string, string>>;
  } {
    const jwksFetcher: JwksFetcher = () => Promise.resolve({ keys: [signingKey.publicJwk] });
    const app = createWorkerApp({
      jwksFetcher,
      nowSeconds: () => NOW_SECONDS,
    });
    const workerEnv: WorkerEnv = {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      ADMIN_EMAIL: "alice@family.test",
      CF_ACCESS_TEAM_DOMAIN: TEAM_DOMAIN,
      CF_ACCESS_AUD: AUD,
    };
    return {
      app,
      workerEnv,
      async authHeaders(email: string): Promise<Record<string, string>> {
        const token = await signAccessJwt(signingKey, email, TEAM_DOMAIN, AUD, NOW_SECONDS);
        return { "Cf-Access-Jwt-Assertion": token };
      },
    };
  }

  it("enforces fail-closed 404 for uninvited and revoked Cloudflare Access emails and admin-only permissions", async () => {
    const { app, workerEnv, authHeaders } = createProdAppAndEnv();

    const strangerRes = await app.request(
      "http://example.com/api/me",
      { headers: await authHeaders("stranger@family.test") },
      workerEnv,
    );
    expect(strangerRes.status).toBe(404);

    const aliceMeRes = await app.request(
      "http://example.com/api/me",
      { headers: await authHeaders("ALICE@family.test") },
      workerEnv,
    );
    expect(aliceMeRes.status).toBe(200);
    const aliceMe = v.parse(authenticatedMemberSchema, await aliceMeRes.json());
    expect(aliceMe.email).toBe("alice@family.test");
    expect(aliceMe.isAdmin).toBe(true);
    expect(aliceMe.canCreateJars).toBe(true);
    const aliceId = aliceMe.memberId ?? "";
    expect(aliceId.length).toBeGreaterThan(0);

    const selfRevokeRes = await app.request(
      `http://example.com/api/members/${aliceId}`,
      { method: "DELETE", headers: await authHeaders("alice@family.test") },
      workerEnv,
    );
    expect(selfRevokeRes.status).toBe(409);

    const inviteBobRes = await app.request(
      "http://example.com/api/members",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(await authHeaders("alice@family.test")),
        },
        body: JSON.stringify({ email: "bob@family.test" }),
      },
      workerEnv,
    );
    expect(inviteBobRes.status).toBe(201);
    const invitedBob = v.parse(memberMutationSchema, await inviteBobRes.json()).member;
    expect(invitedBob.email).toBe("bob@family.test");
    expect(invitedBob.isAdmin).toBe(false);
    expect(invitedBob.canCreateJars).toBe(false);

    const bobMeRes = await app.request(
      "http://example.com/api/me",
      { headers: await authHeaders("bob@family.test") },
      workerEnv,
    );
    expect(bobMeRes.status).toBe(200);
    const bobMe = v.parse(authenticatedMemberSchema, await bobMeRes.json());
    expect(bobMe.memberId).toBe(invitedBob.id);

    expect(
      (
        await app.request(
          "http://example.com/api/members",
          { headers: await authHeaders("bob@family.test") },
          workerEnv,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await app.request(
          "http://example.com/api/members",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(await authHeaders("bob@family.test")),
            },
            body: JSON.stringify({ email: "charlie@family.test" }),
          },
          workerEnv,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await app.request(
          "http://example.com/api/jars",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(await authHeaders("bob@family.test")),
            },
            body: JSON.stringify({
              earnerEmail: "charlie@family.test",
              keyFingerprint: FINGERPRINT_A,
              encryptedProfile: SAMPLE_ENVELOPE,
              timezone: "UTC",
            }),
          },
          workerEnv,
        )
      ).status,
    ).toBe(403);

    const promoteBobRes = await app.request(
      `http://example.com/api/members/${invitedBob.id}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(await authHeaders("alice@family.test")),
        },
        body: JSON.stringify({ canCreateJars: true }),
      },
      workerEnv,
    );
    expect(promoteBobRes.status).toBe(200);
    expect(v.parse(memberMutationSchema, await promoteBobRes.json()).member.canCreateJars).toBe(
      true,
    );

    expect(
      (
        await app.request(
          "http://example.com/api/members",
          { headers: await authHeaders("bob@family.test") },
          workerEnv,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await app.request(
          "http://example.com/api/members",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(await authHeaders("bob@family.test")),
            },
            body: JSON.stringify({ email: "charlie@family.test", canCreateJars: true }),
          },
          workerEnv,
        )
      ).status,
    ).toBe(403);

    const revokeBobRes = await app.request(
      `http://example.com/api/members/${invitedBob.id}`,
      { method: "DELETE", headers: await authHeaders("alice@family.test") },
      workerEnv,
    );
    expect(revokeBobRes.status).toBe(200);
    expect(
      v.parse(memberMutationSchema, await revokeBobRes.json()).member.revokedAt,
    ).not.toBeNull();

    const bobAfterRevokeRes = await app.request(
      "http://example.com/api/me",
      { headers: await authHeaders("bob@family.test") },
      workerEnv,
    );
    expect(bobAfterRevokeRes.status).toBe(404);
  });

  it("isolates chained hierarchies (Alice -> Bob, Bob -> Charlie) with 404 until explicitly added as Co-Organizer", async () => {
    const app = createWorkerApp();
    const devEnv: WorkerEnv = {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };

    async function req(
      path: string,
      email: string | null,
      init: { method?: string; body?: unknown; idempotencyKey?: string } = {},
    ): Promise<Response> {
      const headers: Record<string, string> = {};
      if (email !== null) {
        headers["X-Dev-Member-Email"] = email;
      }
      if (init.body !== undefined) {
        headers["Content-Type"] = "application/json";
      }
      if (init.idempotencyKey !== undefined) {
        headers["Idempotency-Key"] = init.idempotencyKey;
      }
      return app.request(
        `http://example.com${path}`,
        {
          method: init.method ?? "GET",
          headers,
          ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
        },
        devEnv,
      );
    }

    const meAlice = v.parse(authenticatedMemberSchema, await (await req("/api/me", null)).json());
    const aliceEmail = meAlice.email ?? "member-a@dev.local";
    const aliceId = meAlice.memberId ?? "member_a";

    const bob = v.parse(
      memberMutationSchema,
      await (
        await req("/api/members", aliceEmail, {
          method: "POST",
          body: { email: "bob@chain.test", canCreateJars: true },
        })
      ).json(),
    ).member;

    const jar1Res = await req("/api/jars", aliceEmail, {
      method: "POST",
      body: {
        id: "jar-alice-bob",
        earnerMemberId: bob.id,
        keyFingerprint: FINGERPRINT_A,
        encryptedProfile: SAMPLE_ENVELOPE,
        timezone: "UTC",
      },
    });
    expect(jar1Res.status).toBe(201);

    const jar2Res = await req("/api/jars", "bob@chain.test", {
      method: "POST",
      body: {
        id: "jar-bob-charlie",
        earnerEmail: "charlie@chain.test",
        keyFingerprint: FINGERPRINT_B,
        encryptedProfile: SAMPLE_ENVELOPE,
        timezone: "America/Los_Angeles",
      },
    });
    expect(jar2Res.status).toBe(201);
    const jar2 = v.parse(jarSummarySchema, await jar2Res.json());
    expect(jar2.jar.id).toBe("jar-bob-charlie");

    const aliceJars = v.parse(jarListSchema, await (await req("/api/jars", aliceEmail)).json());
    expect(aliceJars.jars.map((j) => j.jar.id)).toEqual(["jar-alice-bob"]);

    const bobJars = v.parse(jarListSchema, await (await req("/api/jars", "bob@chain.test")).json());
    expect(bobJars.jars.map((j) => `${j.jar.id}:${j.role}`)).toEqual([
      "jar-alice-bob:earner",
      "jar-bob-charlie:owner",
    ]);

    const charlieJars = v.parse(
      jarListSchema,
      await (await req("/api/jars", "charlie@chain.test")).json(),
    );
    expect(charlieJars.jars.map((j) => `${j.jar.id}:${j.role}`)).toEqual([
      "jar-bob-charlie:earner",
    ]);

    expect((await req("/api/jars/jar-bob-charlie/sync", aliceEmail)).status).toBe(404);
    expect((await req("/api/jars/jar-bob-charlie/quests", aliceEmail)).status).toBe(404);
    expect(
      (
        await req("/api/jars/jar-bob-charlie/points/adjust", aliceEmail, {
          method: "POST",
          idempotencyKey: "alice-probe-1",
          body: {
            kind: "bonus",
            amount: 5,
            entryId: "probe-entry",
            encryptedMeta: null,
          },
        })
      ).status,
    ).toBe(404);

    const addAliceRes = await req("/api/jars/jar-bob-charlie/members", "bob@chain.test", {
      method: "POST",
      body: { memberId: aliceId },
    });
    expect(addAliceRes.status).toBe(201);
    const added = v.parse(addJarMemberResponseSchema, await addAliceRes.json());
    expect(added.member.role).toBe("organizer");

    const aliceSyncJar2Res = await req("/api/jars/jar-bob-charlie/sync", aliceEmail);
    expect(aliceSyncJar2Res.status).toBe(200);
    const aliceSyncJar2 = v.parse(jarSyncStateDtoSchema, await aliceSyncJar2Res.json());
    expect(aliceSyncJar2.role).toBe("organizer");

    const aliceBonusRes = await req("/api/jars/jar-bob-charlie/points/adjust", aliceEmail, {
      method: "POST",
      idempotencyKey: "alice-bonus-charlie",
      body: {
        kind: "bonus",
        amount: 15,
        entryId: "entry-alice-to-charlie",
        encryptedMeta: SAMPLE_ENVELOPE,
      },
    });
    expect(aliceBonusRes.status).toBe(201);
    const aliceBonus = v.parse(adjustPointsResponseSchema, await aliceBonusRes.json());
    expect(aliceBonus.entry.actorMemberId).toBe(aliceId);
  });

  it("supports Co-Organizer shared daily actions with exact actorMemberId, Owner-only controls, role swap rules, and archived Jar read-only protection", async () => {
    const app = createWorkerApp();
    const devEnv: WorkerEnv = {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };

    async function req(
      path: string,
      email: string | null,
      init: { method?: string; body?: unknown; idempotencyKey?: string } = {},
    ): Promise<Response> {
      const headers: Record<string, string> = {};
      if (email !== null) {
        headers["X-Dev-Member-Email"] = email;
      }
      if (init.body !== undefined) {
        headers["Content-Type"] = "application/json";
      }
      if (init.idempotencyKey !== undefined) {
        headers["Idempotency-Key"] = init.idempotencyKey;
      }
      return app.request(
        `http://example.com${path}`,
        {
          method: init.method ?? "GET",
          headers,
          ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
        },
        devEnv,
      );
    }

    const adminMe = v.parse(authenticatedMemberSchema, await (await req("/api/me", null)).json());
    const adminEmail = adminMe.email ?? "member-a@dev.local";
    const mom = v.parse(
      memberMutationSchema,
      await (
        await req("/api/members", adminEmail, {
          method: "POST",
          body: { email: "mom@home.test", canCreateJars: true },
        })
      ).json(),
    ).member;
    const dad = v.parse(
      memberMutationSchema,
      await (
        await req("/api/members", adminEmail, {
          method: "POST",
          body: { email: "dad@home.test" },
        })
      ).json(),
    ).member;
    const kid = v.parse(
      memberMutationSchema,
      await (
        await req("/api/members", adminEmail, {
          method: "POST",
          body: { email: "kid@home.test" },
        })
      ).json(),
    ).member;

    const createRes = await req("/api/jars", "mom@home.test", {
      method: "POST",
      body: {
        id: "jar-kid",
        earnerMemberId: kid.id,
        coOrganizerIds: [dad.id],
        keyFingerprint: FINGERPRINT_A,
        encryptedProfile: SAMPLE_ENVELOPE,
        timezone: "UTC",
      },
    });
    expect(createRes.status).toBe(201);
    const createdJar = v.parse(jarSummarySchema, await createRes.json());
    expect(createdJar.members).toHaveLength(3);

    const momBonus = v.parse(
      adjustPointsResponseSchema,
      await (
        await req("/api/jars/jar-kid/points/adjust", "mom@home.test", {
          method: "POST",
          idempotencyKey: "mom-bonus-1",
          body: { kind: "bonus", amount: 20, entryId: "e-mom-bonus", encryptedMeta: null },
        })
      ).json(),
    );
    expect(momBonus.entry.actorMemberId).toBe(mom.id);

    const dadBonus = v.parse(
      adjustPointsResponseSchema,
      await (
        await req("/api/jars/jar-kid/points/adjust", "dad@home.test", {
          method: "POST",
          idempotencyKey: "dad-bonus-1",
          body: { kind: "bonus", amount: 10, entryId: "e-dad-bonus", encryptedMeta: null },
        })
      ).json(),
    );
    expect(dadBonus.entry.actorMemberId).toBe(dad.id);
    expect(dadBonus.household.balance).toBe(30);

    const momReact = v.parse(
      setActivityReactionResponseSchema,
      await (
        await req("/api/jars/jar-kid/activity/e-dad-bonus/reaction", "mom@home.test", {
          method: "PUT",
          body: { reaction: "❤️" },
        })
      ).json(),
    );
    expect(momReact.entry.reactions).toHaveLength(1);
    const dadReact = v.parse(
      setActivityReactionResponseSchema,
      await (
        await req("/api/jars/jar-kid/activity/e-dad-bonus/reaction", "dad@home.test", {
          method: "PUT",
          body: { reaction: "🎉" },
        })
      ).json(),
    );
    expect(dadReact.entry.reactions).toHaveLength(2);
    expect(dadReact.entry.reactions.map((r) => r.memberId).sort()).toEqual([dad.id, mom.id].sort());

    const questRes = await req("/api/jars/jar-kid/quests", "dad@home.test", {
      method: "POST",
      body: {
        id: "q-dishes",
        encryptedPayload: SAMPLE_ENVELOPE,
        points: 15,
        requiresApproval: true,
        recurrence: { type: "daily" },
      },
    });
    expect(questRes.status).toBe(201);
    expect(v.parse(questMutationDtoSchema, await questRes.json()).quest.id).toBe("q-dishes");

    const kidSubmitRes = await req("/api/jars/jar-kid/quests/q-dishes/complete", "kid@home.test", {
      method: "POST",
      idempotencyKey: "kid-submit-dishes",
      body: {
        entryId: "e-dishes-unused",
        submissionId: "sub-dishes",
        encryptedNote: SAMPLE_ENVELOPE,
        encryptedActivityMeta: null,
      },
    });
    expect(kidSubmitRes.status).toBe(200);

    const momJarsWithPending = v.parse(
      jarListSchema,
      await (await req("/api/jars", "mom@home.test")).json(),
    );
    expect(momJarsWithPending.jars[0]?.pendingApprovalsCount).toBe(1);

    const momApproveRes = await req("/api/jars/jar-kid/quests/q-dishes/approve", "mom@home.test", {
      method: "POST",
      idempotencyKey: "mom-approve-dishes",
      body: {
        entryId: "e-dishes-approved",
        encryptedApprovalNote: null,
        encryptedActivityMeta: SAMPLE_ENVELOPE,
      },
    });
    expect(momApproveRes.status).toBe(200);
    const approved = v.parse(questActionResponseSchema, await momApproveRes.json());
    expect(approved.entry?.actorMemberId).toBe(mom.id);
    expect(approved.household.balance).toBe(45);

    const rewardRes = await req("/api/jars/jar-kid/rewards", "dad@home.test", {
      method: "POST",
      body: {
        id: "r-movie",
        encryptedPayload: SAMPLE_ENVELOPE,
        cost: 20,
        stockRemaining: 5,
        cooldownHours: null,
      },
    });
    expect(rewardRes.status).toBe(201);
    expect(v.parse(rewardMutationDtoSchema, await rewardRes.json()).reward.id).toBe("r-movie");

    const redeemRes = await req("/api/jars/jar-kid/rewards/r-movie/redeem", "kid@home.test", {
      method: "POST",
      idempotencyKey: "kid-redeem-movie",
      body: {
        redemptionId: "red-movie-1",
        entryId: "e-redeem-movie",
        encryptedSnapshot: SAMPLE_ENVELOPE,
        encryptedActivityMeta: null,
      },
    });
    expect(redeemRes.status).toBe(201);
    const redeemed = v.parse(redemptionActionResponseSchema, await redeemRes.json());
    expect(redeemed.redemption.redeemedByMemberId).toBe(kid.id);
    expect(redeemed.entry?.actorMemberId).toBe(kid.id);
    expect(redeemed.household.balance).toBe(25);

    const fulfillRes = await req(
      "/api/jars/jar-kid/redemptions/red-movie-1/fulfill",
      "dad@home.test",
      {
        method: "POST",
        idempotencyKey: "dad-fulfill-movie",
        body: { encryptedResolvedNote: SAMPLE_ENVELOPE },
      },
    );
    expect(fulfillRes.status).toBe(200);

    const themeRes = await req("/api/jars/jar-kid/themes", "dad@home.test", {
      method: "POST",
      idempotencyKey: "dad-theme-1",
      body: { id: "theme-kid-1", encryptedPayload: SAMPLE_ENVELOPE },
    });
    expect(themeRes.status).toBe(201);
    expect(
      v.parse(customThemeMutationDtoSchema, await themeRes.json()).theme.createdByMemberId,
    ).toBe(dad.id);

    expect(
      (
        await req("/api/jars/jar-kid/members", "dad@home.test", {
          method: "POST",
          body: { email: "grandma@home.test" },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await req(`/api/jars/jar-kid/members/${dad.id}`, "dad@home.test", {
          method: "DELETE",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await req("/api/jars/jar-kid/archive", "dad@home.test", {
          method: "PATCH",
          body: { archived: true },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await req("/api/jars/jar-kid", "dad@home.test", {
          method: "DELETE",
        })
      ).status,
    ).toBe(403);

    expect(
      (
        await req("/api/jars/jar-kid/swap-roles", "mom@home.test", {
          method: "POST",
          idempotencyKey: "swap-blocked",
          body: {
            balanceMode: "keep",
            resetEntryId: "e-reset-blocked",
            swapEntryId: "e-swap-blocked",
          },
        })
      ).status,
    ).toBe(409);

    expect(
      (await req(`/api/jars/jar-kid/members/${mom.id}`, "mom@home.test", { method: "DELETE" }))
        .status,
    ).toBe(409);
    expect(
      (await req(`/api/jars/jar-kid/members/${kid.id}`, "mom@home.test", { method: "DELETE" }))
        .status,
    ).toBe(409);

    const removeDadRes = await req(`/api/jars/jar-kid/members/${dad.id}`, "mom@home.test", {
      method: "DELETE",
    });
    expect(removeDadRes.status).toBe(200);
    expect(v.parse(removeJarMemberResponseSchema, await removeDadRes.json()).members).toHaveLength(
      2,
    );
    expect((await req("/api/jars/jar-kid/sync", "dad@home.test")).status).toBe(404);
    expect(
      (
        await req("/api/jars/jar-kid/points/adjust", "dad@home.test", {
          method: "POST",
          idempotencyKey: "dad-after-removal",
          body: { kind: "bonus", amount: 5, entryId: "e-dad-gone", encryptedMeta: null },
        })
      ).status,
    ).toBe(404);

    const archiveRes = await req("/api/jars/jar-kid/archive", "mom@home.test", {
      method: "PATCH",
      body: { archived: true },
    });
    expect(archiveRes.status).toBe(200);
    expect(v.parse(jarMutationSchema, await archiveRes.json()).jar.status).toBe("archived");

    expect((await req("/api/jars/jar-kid/sync", "mom@home.test")).status).toBe(200);
    expect((await req("/api/jars/jar-kid/activity", "kid@home.test")).status).toBe(200);
    expect(
      (
        await req("/api/jars/jar-kid/points/adjust", "mom@home.test", {
          method: "POST",
          idempotencyKey: "archived-bonus",
          body: { kind: "bonus", amount: 5, entryId: "e-arch", encryptedMeta: null },
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await req("/api/jars/jar-kid/profile", "mom@home.test", {
          method: "PUT",
          body: { encryptedProfile: UPDATED_ENVELOPE },
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await req("/api/jars/jar-kid/quests", "mom@home.test", {
          method: "POST",
          body: {
            id: "q-arch",
            encryptedPayload: SAMPLE_ENVELOPE,
            points: 5,
            requiresApproval: false,
            recurrence: { type: "none" },
          },
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await req("/api/jars/jar-kid/members", "mom@home.test", {
          method: "POST",
          body: { memberId: dad.id },
        })
      ).status,
    ).toBe(409);

    expect(
      (
        await req("/api/jars/jar-kid/archive", "mom@home.test", {
          method: "PATCH",
          body: { archived: false },
        })
      ).status,
    ).toBe(200);

    const swapRes = await req("/api/jars/jar-kid/swap-roles", "mom@home.test", {
      method: "POST",
      idempotencyKey: "swap-1on1",
      body: {
        balanceMode: "keep",
        resetEntryId: "e-reset-unused",
        swapEntryId: "e-swap-1on1",
      },
    });
    expect(swapRes.status).toBe(200);
    const swapped = v.parse(jarSwapResponseSchema, await swapRes.json());
    expect(swapped.jar.ownerMemberId).toBe(kid.id);
    expect(swapped.jar.earnerMemberId).toBe(mom.id);

    const kidBonusRes = await req("/api/jars/jar-kid/points/adjust", "kid@home.test", {
      method: "POST",
      idempotencyKey: "kid-owner-bonus",
      body: { kind: "bonus", amount: 5, entryId: "e-kid-as-owner", encryptedMeta: null },
    });
    expect(kidBonusRes.status).toBe(201);
    const activity = v.parse(
      activityPageDtoSchema,
      await (await req("/api/jars/jar-kid/activity", "kid@home.test")).json(),
    );
    expect(activity.entries[0]?.actorMemberId).toBe(kid.id);

    const deleteRes = await req("/api/jars/jar-kid", "kid@home.test", { method: "DELETE" });
    expect(deleteRes.status).toBe(200);
    expect(v.parse(deleteJarResponseSchema, await deleteRes.json())).toEqual({
      deleted: true,
      jarId: "jar-kid",
    });
    expect((await req("/api/jars/jar-kid/sync", "kid@home.test")).status).toBe(404);
    expect((await req("/api/jars/jar-kid/sync", "mom@home.test")).status).toBe(404);

    const allMembers = v.parse(
      memberListSchema,
      await (await req("/api/members", adminEmail)).json(),
    );
    expect(allMembers.members.length).toBeGreaterThanOrEqual(4);
  });

  it("isolates legacy /api/* routes, isolates entity IDs across Jars, blocks redemption resurrection, replays role swaps, and enforces invite permission on addJarMember", async () => {
    const app = createWorkerApp();
    const devEnv: WorkerEnv = {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };

    async function req(
      path: string,
      email: string | null,
      init: { method?: string; body?: unknown; idempotencyKey?: string } = {},
    ): Promise<Response> {
      const headers: Record<string, string> = {};
      if (email !== null) {
        headers["X-Dev-Member-Email"] = email;
      }
      if (init.body !== undefined) {
        headers["Content-Type"] = "application/json";
      }
      if (init.idempotencyKey !== undefined) {
        headers["Idempotency-Key"] = init.idempotencyKey;
      }
      return app.request(
        `http://example.com${path}`,
        {
          method: init.method ?? "GET",
          headers,
          ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
        },
        devEnv,
      );
    }

    const adminMe = v.parse(authenticatedMemberSchema, await (await req("/api/me", null)).json());
    const adminEmail = adminMe.email ?? "member-a@dev.local";

    // Initialize primary Jar (member_a + member_b)
    expect(
      (
        await req("/api/household/init", adminEmail, {
          method: "POST",
          body: {
            assignerSlot: "member_a",
            keyFingerprint: FINGERPRINT_A,
            encryptedProfile: SAMPLE_ENVELOPE,
            timezone: "UTC",
          },
        })
      ).status,
    ).toBe(201);

    // Invite Carol (canCreateJars: false) and Dave (canCreateJars: true)
    const carol = v.parse(
      memberMutationSchema,
      await (
        await req("/api/members", adminEmail, {
          method: "POST",
          body: { email: "carol@home.test", canCreateJars: false },
        })
      ).json(),
    ).member;
    const dave = v.parse(
      memberMutationSchema,
      await (
        await req("/api/members", adminEmail, {
          method: "POST",
          body: { email: "dave@home.test", canCreateJars: true },
        })
      ).json(),
    ).member;

    // Dave creates a second Jar for Carol (neither Dave nor Carol is in jar-primary)
    const createRes = await req("/api/jars", "dave@home.test", {
      method: "POST",
      body: {
        id: "jar-isolated",
        earnerMemberId: carol.id,
        keyFingerprint: FINGERPRINT_B,
        encryptedProfile: UPDATED_ENVELOPE,
        timezone: "UTC",
      },
    });
    expect(createRes.status).toBe(201);

    // 1. Legacy /api/* routes MUST fail closed with 404 for members not in jar-primary
    expect((await req("/api/household", "dave@home.test")).status).toBe(404);
    expect((await req("/api/sync", "dave@home.test")).status).toBe(404);
    expect((await req("/api/quests", "dave@home.test")).status).toBe(404);
    expect((await req("/api/rules", "dave@home.test")).status).toBe(404);
    expect((await req("/api/makeups", "dave@home.test")).status).toBe(404);
    expect((await req("/api/shop", "dave@home.test")).status).toBe(404);
    expect((await req("/api/activity", "dave@home.test")).status).toBe(404);
    expect((await req("/api/themes", "dave@home.test")).status).toBe(404);
    expect(
      (
        await req("/api/points/adjust", "dave@home.test", {
          method: "POST",
          idempotencyKey: "dave-legacy-bypass",
          body: { kind: "bonus", amount: 99, entryId: "e-bypass", encryptedMeta: null },
        })
      ).status,
    ).toBe(404);

    // 2. Cross-Jar entity ID reuse succeeds without colliding on PRIMARY KEY
    expect(
      (
        await req("/api/quests", adminEmail, {
          method: "POST",
          body: {
            id: "shared-quest-id",
            encryptedPayload: SAMPLE_ENVELOPE,
            points: 10,
            requiresApproval: false,
            recurrence: { type: "daily" },
          },
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await req("/api/jars/jar-isolated/quests", "dave@home.test", {
          method: "POST",
          body: {
            id: "shared-quest-id",
            encryptedPayload: UPDATED_ENVELOPE,
            points: 20,
            requiresApproval: false,
            recurrence: { type: "daily" },
          },
        })
      ).status,
    ).toBe(201);

    // 3. Same-Jar redemption resurrection / duplicate redemptionId is blocked
    expect(
      (
        await req("/api/jars/jar-isolated/points/adjust", "dave@home.test", {
          method: "POST",
          idempotencyKey: "seed-carol-pts",
          body: { kind: "bonus", amount: 100, entryId: "e-seed-carol", encryptedMeta: null },
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await req("/api/jars/jar-isolated/rewards", "dave@home.test", {
          method: "POST",
          body: {
            id: "rew-shared",
            encryptedPayload: UPDATED_ENVELOPE,
            cost: 20,
            stockRemaining: null,
            cooldownHours: null,
          },
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await req("/api/jars/jar-isolated/rewards/rew-shared/redeem", "carol@home.test", {
          method: "POST",
          idempotencyKey: "redeem-once",
          body: {
            redemptionId: "red-dup-check",
            entryId: "e-red-1",
            encryptedSnapshot: UPDATED_ENVELOPE,
            encryptedActivityMeta: null,
          },
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await req("/api/jars/jar-isolated/redemptions/red-dup-check/fulfill", "dave@home.test", {
          method: "POST",
          idempotencyKey: "fulfill-once",
          body: { encryptedResolvedNote: null },
        })
      ).status,
    ).toBe(200);
    // Attempting to reuse redemptionId with a new Idempotency-Key must be rejected (409)
    expect(
      (
        await req("/api/jars/jar-isolated/rewards/rew-shared/redeem", "carol@home.test", {
          method: "POST",
          idempotencyKey: "redeem-twice-resurrect",
          body: {
            redemptionId: "red-dup-check",
            entryId: "e-red-2",
            encryptedSnapshot: UPDATED_ENVELOPE,
            encryptedActivityMeta: null,
          },
        })
      ).status,
    ).toBe(409);

    // 4. Non-primary Jar role swap: idempotent retry succeeds AND second swap back persists assignerSlot
    const swap1Init = {
      method: "POST",
      idempotencyKey: "swap-iso-1",
      body: {
        balanceMode: "keep",
        resetEntryId: "e-reset-iso-1",
        swapEntryId: "e-swap-iso-1",
      },
    };
    const swap1Res = await req("/api/jars/jar-isolated/swap-roles", "dave@home.test", swap1Init);
    expect(swap1Res.status).toBe(200);
    const swap1 = v.parse(jarSwapResponseSchema, await swap1Res.json());
    expect(swap1.jar.ownerMemberId).toBe(carol.id);
    expect(swap1.jar.earnerMemberId).toBe(dave.id);
    expect(swap1.household.assignerSlot).toBe("member_b");

    // Retrying with the exact same Idempotency-Key replays cleanly even though Dave is now Earner
    const swap1Retry = await req("/api/jars/jar-isolated/swap-roles", "dave@home.test", swap1Init);
    expect(swap1Retry.status).toBe(200);
    expect(v.parse(jarSwapResponseSchema, await swap1Retry.json())).toEqual(swap1);

    // 5. Carol (now Owner of jar-isolated, but canCreateJars === false) CANNOT invite a brand-new unknown email
    expect(
      (
        await req("/api/jars/jar-isolated/members", "carol@home.test", {
          method: "POST",
          body: { email: "unauthorized-stranger@home.test" },
        })
      ).status,
    ).toBe(403);

    // Carol swaps roles back to Dave -> assignerSlot flips back to member_a cleanly
    const swap2Res = await req("/api/jars/jar-isolated/swap-roles", "carol@home.test", {
      method: "POST",
      idempotencyKey: "swap-iso-2",
      body: {
        balanceMode: "keep",
        resetEntryId: "e-reset-iso-2",
        swapEntryId: "e-swap-iso-2",
      },
    });
    expect(swap2Res.status).toBe(200);
    const swap2 = v.parse(jarSwapResponseSchema, await swap2Res.json());
    expect(swap2.jar.ownerMemberId).toBe(dave.id);
    expect(swap2.jar.earnerMemberId).toBe(carol.id);
    expect(swap2.household.assignerSlot).toBe("member_a");
  });
});
