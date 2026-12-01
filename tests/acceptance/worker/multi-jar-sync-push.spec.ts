import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import * as v from "valibot";
import { beforeAll, describe, expect, it } from "vitest";
import type { JwksFetcher, RsaSigningJwk } from "../../../src/server/cloudflare/access-auth";
import { AUTHENTICATED_MEMBER_HEADER } from "../../../src/server/cloudflare/household-do";
import { SqliteHouseholdUnitOfWork } from "../../../src/server/cloudflare/sqlite-household-repository";
import {
  createPushPayload,
  type PushPayload,
} from "../../../src/server/cloudflare/vapid-push-adapter";
import { createWorkerApp, type WorkerEnv } from "../../../src/server/cloudflare/worker";
import {
  dispatchJarEncryptedPush,
  type PushDeliveryPort,
} from "../../../src/server/use-cases/notifications";
import {
  instanceMemberSchema,
  pushSubscriptionListDtoSchema,
  pushSubscriptionSchema,
} from "../../../src/shared/contracts/wire-schemas";
import type { CipherEnvelope } from "../../../src/shared/domain/privacy/cipher-envelope";

const SAMPLE_ENVELOPE: CipherEnvelope = {
  v: 1,
  iv: "c2FtcGxlX2l2XzEyMzQ",
  ct: "ZW5jcnlwdGVkX3BheWxvYWQ",
};

const PUSH_ENVELOPE: CipherEnvelope = {
  v: 1,
  iv: "cHVzaF9pdg",
  ct: "cHVzaF9jdA",
};

const FINGERPRINT_A = "0123456789abcdef0123456789abcdef";
const FINGERPRINT_B = "fedcba9876543210fedcba9876543210";

const memberMutationSchema = v.object({
  member: instanceMemberSchema,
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

async function waitForMessages(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
}

describe("Issue #66: Per-Jar WebSocket Isolation, Revocation & Jar-Scoped Encrypted Push", () => {
  const TEAM_DOMAIN = "family.cloudflareaccess.com";
  const AUD = "multi-jar-sync-push-aud";
  const NOW_SECONDS = 1_800_000_000;

  let signingKey: SigningFixture;

  beforeAll(async () => {
    signingKey = await createSigningFixture("sync-push-kid-1");
  });

  function createHarness(adminEmail: string): {
    readonly app: ReturnType<typeof createWorkerApp>;
    readonly testEnv: WorkerEnv;
    readonly requestAs: (email: string, path: string, init?: RequestInit) => Promise<Response>;
    readonly connectWs: (
      email: string,
      extraHeaders?: Record<string, string>,
    ) => Promise<{
      readonly ws: WebSocket;
      readonly messages: string[];
      readonly closed: () => { readonly code: number; readonly reason: string } | null;
    }>;
  } {
    const jwksFetcher: JwksFetcher = () => Promise.resolve({ keys: [signingKey.publicJwk] });
    const app = createWorkerApp({
      jwksFetcher,
      nowSeconds: () => NOW_SECONDS,
    });
    const testEnv: WorkerEnv = {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      CF_ACCESS_TEAM_DOMAIN: TEAM_DOMAIN,
      CF_ACCESS_AUD: AUD,
      ADMIN_EMAIL: adminEmail,
    };

    async function requestAs(
      email: string,
      path: string,
      init: RequestInit = {},
    ): Promise<Response> {
      const jwt = await signAccessJwt(signingKey, email, TEAM_DOMAIN, AUD, NOW_SECONDS);
      const headers = new Headers(init.headers);
      headers.set("Cf-Access-Jwt-Assertion", jwt);
      return app.request(`http://example.com${path}`, { ...init, headers }, testEnv);
    }

    async function connectWs(
      email: string,
      extraHeaders: Record<string, string> = {},
    ): Promise<{
      readonly ws: WebSocket;
      readonly messages: string[];
      readonly closed: () => { readonly code: number; readonly reason: string } | null;
    }> {
      const headers: Record<string, string> = {
        Upgrade: "websocket",
        ...extraHeaders,
      };
      const res = await requestAs(email, "/api/ws", { headers });
      expect(res.status).toBe(101);
      const ws = res.webSocket;
      if (ws === null) {
        throw new Error("Expected WebSocket upgrade.");
      }
      ws.accept();
      const messages: string[] = [];
      let closeInfo: { readonly code: number; readonly reason: string } | null = null;
      ws.addEventListener("message", (event) => {
        if (typeof event.data === "string") {
          messages.push(event.data);
        }
      });
      ws.addEventListener("close", (event) => {
        closeInfo = { code: event.code, reason: event.reason };
      });
      return {
        ws,
        messages,
        closed: () => closeInfo,
      };
    }

    return { app, testEnv, requestAs, connectWs };
  }

  it("isolates Jar WebSocket broadcasts to active Jar members, stops leaks on removal, and closes sockets on revocation", async () => {
    const { requestAs, connectWs } = createHarness("alice@family.test");

    // Bootstrap Alice (admin), invite Bob (canCreateJars), Charlie, and Dad
    expect((await requestAs("alice@family.test", "/api/me")).status).toBe(200);

    const inviteBobRes = await requestAs("alice@family.test", "/api/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "bob@family.test", canCreateJars: true }),
    });
    expect(inviteBobRes.status).toBe(201);
    const bobId = v.parse(memberMutationSchema, await inviteBobRes.json()).member.id;

    const inviteCharlieRes = await requestAs("alice@family.test", "/api/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "charlie@family.test" }),
    });
    expect(inviteCharlieRes.status).toBe(201);
    const charlieId = v.parse(memberMutationSchema, await inviteCharlieRes.json()).member.id;

    const inviteDadRes = await requestAs("alice@family.test", "/api/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "dad@family.test" }),
    });
    expect(inviteDadRes.status).toBe(201);
    const dadId = v.parse(memberMutationSchema, await inviteDadRes.json()).member.id;

    // Even if Alice tries to spoof X-Starjar-Member-Id with bobId, Worker overwrites it with Alice's memberId
    const aliceWs = await connectWs("alice@family.test", {
      [AUTHENTICATED_MEMBER_HEADER]: bobId,
    });
    const bobWs = await connectWs("bob@family.test");
    const charlieWs = await connectWs("charlie@family.test");
    const dadWs = await connectWs("dad@family.test");

    // Bob creates jar-bob-charlie (owner: Bob, earner: Charlie, co-organizer: Dad)
    const createJarRes = await requestAs("bob@family.test", "/api/jars", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "jar-bob-charlie",
        earnerMemberId: charlieId,
        coOrganizerIds: [dadId],
        keyFingerprint: FINGERPRINT_A,
        encryptedProfile: SAMPLE_ENVELOPE,
        timezone: "UTC",
      }),
    });
    expect(createJarRes.status).toBe(201);
    await waitForMessages();

    // Alice MUST NEVER receive anything about Bob -> Charlie's Jar
    expect(aliceWs.messages).toEqual([]);
    expect(bobWs.messages).toContain(JSON.stringify({ type: "membership_updated" }));
    expect(charlieWs.messages).toContain(JSON.stringify({ type: "membership_updated" }));
    expect(dadWs.messages).toContain(JSON.stringify({ type: "membership_updated" }));

    bobWs.messages.length = 0;
    charlieWs.messages.length = 0;
    dadWs.messages.length = 0;

    // Bob adjusts points in jar-bob-charlie -> Bob, Charlie, Dad receive jar_updated; Alice gets ZERO
    const adjustRes1 = await requestAs(
      "bob@family.test",
      "/api/jars/jar-bob-charlie/points/adjust",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": "ws-jar-adjust-1",
        },
        body: JSON.stringify({
          kind: "bonus",
          amount: 20,
          entryId: "entry-jar-1",
          encryptedMeta: null,
        }),
      },
    );
    expect(adjustRes1.status).toBe(201);
    await waitForMessages();

    const expectedV2 = JSON.stringify({
      type: "jar_updated",
      jarId: "jar-bob-charlie",
      version: 2,
    });
    expect(bobWs.messages).toEqual([expectedV2]);
    expect(charlieWs.messages).toEqual([expectedV2]);
    expect(dadWs.messages).toEqual([expectedV2]);
    expect(aliceWs.messages).toEqual([]);

    bobWs.messages.length = 0;
    charlieWs.messages.length = 0;
    dadWs.messages.length = 0;

    // Bob removes Co-Organizer Dad from jar-bob-charlie
    const removeDadRes = await requestAs(
      "bob@family.test",
      `/api/jars/jar-bob-charlie/members/${dadId}`,
      { method: "DELETE" },
    );
    expect(removeDadRes.status).toBe(200);
    await waitForMessages();

    // Dad gets membership_updated (to drop the Jar from switcher) and NOT jar_updated
    expect(dadWs.messages).toEqual([JSON.stringify({ type: "membership_updated" })]);
    expect(bobWs.messages).toContain(
      JSON.stringify({ type: "jar_updated", jarId: "jar-bob-charlie", version: 3 }),
    );
    expect(bobWs.messages).toContain(JSON.stringify({ type: "membership_updated" }));
    expect(aliceWs.messages).toEqual([]);

    bobWs.messages.length = 0;
    charlieWs.messages.length = 0;
    dadWs.messages.length = 0;

    // Subsequent mutation in jar-bob-charlie -> Dad MUST receive ZERO broadcasts!
    const adjustRes2 = await requestAs(
      "bob@family.test",
      "/api/jars/jar-bob-charlie/points/adjust",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": "ws-jar-adjust-2",
        },
        body: JSON.stringify({
          kind: "bonus",
          amount: 10,
          entryId: "entry-jar-2",
          encryptedMeta: null,
        }),
      },
    );
    expect(adjustRes2.status).toBe(201);
    await waitForMessages();

    const expectedV4 = JSON.stringify({
      type: "jar_updated",
      jarId: "jar-bob-charlie",
      version: 4,
    });
    expect(bobWs.messages).toEqual([expectedV4]);
    expect(charlieWs.messages).toEqual([expectedV4]);
    expect(dadWs.messages).toEqual([]);
    expect(aliceWs.messages).toEqual([]);

    // Archive and delete notifications stay scoped to Jar members
    bobWs.messages.length = 0;
    charlieWs.messages.length = 0;
    const archiveRes = await requestAs("bob@family.test", "/api/jars/jar-bob-charlie/archive", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ archived: true }),
    });
    expect(archiveRes.status).toBe(200);
    await waitForMessages();
    expect(bobWs.messages).toContain(JSON.stringify({ type: "membership_updated" }));
    expect(charlieWs.messages).toContain(JSON.stringify({ type: "membership_updated" }));
    expect(dadWs.messages).toEqual([]);
    expect(aliceWs.messages).toEqual([]);

    // Admin revokes Charlie -> Charlie's WebSocket is immediately closed with code 4003
    bobWs.messages.length = 0;
    const revokeCharlieRes = await requestAs("alice@family.test", `/api/members/${charlieId}`, {
      method: "DELETE",
    });
    expect(revokeCharlieRes.status).toBe(200);
    await waitForMessages();

    expect(charlieWs.closed()).toEqual({ code: 4003, reason: "Membership revoked" });
    expect(bobWs.messages).toEqual([JSON.stringify({ type: "membership_updated" })]);

    // Delete jar -> Bob receives membership_updated; Alice receives ZERO
    bobWs.messages.length = 0;
    const deleteJarRes = await requestAs("bob@family.test", "/api/jars/jar-bob-charlie", {
      method: "DELETE",
    });
    expect(deleteJarRes.status).toBe(200);
    await waitForMessages();
    expect(bobWs.messages).toEqual([JSON.stringify({ type: "membership_updated" })]);
    expect(aliceWs.messages).toEqual([]);

    aliceWs.ws.close(1000, "done");
    bobWs.ws.close(1000, "done");
    dadWs.ws.close(1000, "done");
  });

  it("fans out Jar-scoped encrypted pushes to all Co-Organizers, honors mutedJarIds, and halts immediately on removal or revocation", async () => {
    const { requestAs } = createHarness("alice@family.test");

    expect((await requestAs("alice@family.test", "/api/me")).status).toBe(200);

    const inviteMomRes = await requestAs("alice@family.test", "/api/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "mom@family.test", canCreateJars: true }),
    });
    expect(inviteMomRes.status).toBe(201);

    const inviteDadRes = await requestAs("alice@family.test", "/api/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "dad-push@family.test" }),
    });
    expect(inviteDadRes.status).toBe(201);
    const dadId = v.parse(memberMutationSchema, await inviteDadRes.json()).member.id;

    const inviteAuntRes = await requestAs("alice@family.test", "/api/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "aunt-push@family.test" }),
    });
    expect(inviteAuntRes.status).toBe(201);
    const auntId = v.parse(memberMutationSchema, await inviteAuntRes.json()).member.id;

    const inviteKidRes = await requestAs("alice@family.test", "/api/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "kid-push@family.test" }),
    });
    expect(inviteKidRes.status).toBe(201);
    const kidId = v.parse(memberMutationSchema, await inviteKidRes.json()).member.id;

    // Create two Jars: jar-kids-active (Mom owner, Dad & Aunt co-organizers, Kid earner) and jar-kids-muted
    expect(
      (
        await requestAs("mom@family.test", "/api/jars", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: "jar-kids-active",
            earnerMemberId: kidId,
            coOrganizerIds: [dadId, auntId],
            keyFingerprint: FINGERPRINT_A,
            encryptedProfile: SAMPLE_ENVELOPE,
            timezone: "UTC",
          }),
        })
      ).status,
    ).toBe(201);

    expect(
      (
        await requestAs("mom@family.test", "/api/jars", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: "jar-kids-muted",
            earnerMemberId: kidId,
            coOrganizerIds: [dadId],
            keyFingerprint: FINGERPRINT_B,
            encryptedProfile: SAMPLE_ENVELOPE,
            timezone: "UTC",
          }),
        })
      ).status,
    ).toBe(201);

    // Register push subscriptions for Mom, Dad (muting jar-kids-muted), Aunt, Kid, and outsider Alice
    const momSubRes = await requestAs("mom@family.test", "/api/push/subscriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        endpoint: "https://push.example.com/mom",
        p256dh: "p256dh-mom",
        auth: "auth-mom",
        enabledEvents: ["quest_submitted", "reward_redeemed"],
      }),
    });
    expect(momSubRes.status).toBe(200);
    expect(v.parse(pushSubscriptionSchema, await momSubRes.json()).mutedJarIds).toEqual([]);

    const dadSubRes = await requestAs("dad-push@family.test", "/api/push/subscriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        endpoint: "https://push.example.com/dad",
        p256dh: "p256dh-dad",
        auth: "auth-dad",
        enabledEvents: ["quest_submitted", "reward_redeemed"],
        mutedJarIds: ["jar-kids-muted"],
      }),
    });
    expect(dadSubRes.status).toBe(200);
    const dadSub = v.parse(pushSubscriptionSchema, await dadSubRes.json());
    expect(dadSub.memberId).toBe(dadId);
    expect(dadSub.mutedJarIds).toEqual(["jar-kids-muted"]);

    expect(
      (
        await requestAs("aunt-push@family.test", "/api/push/subscriptions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            endpoint: "https://push.example.com/aunt",
            p256dh: "p256dh-aunt",
            auth: "auth-aunt",
            enabledEvents: ["quest_submitted"],
          }),
        })
      ).status,
    ).toBe(200);

    expect(
      (
        await requestAs("kid-push@family.test", "/api/push/subscriptions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            endpoint: "https://push.example.com/kid",
            p256dh: "p256dh-kid",
            auth: "auth-kid",
            enabledEvents: ["quest_approved", "points_adjusted"],
          }),
        })
      ).status,
    ).toBe(200);

    expect(
      (
        await requestAs("alice@family.test", "/api/push/subscriptions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            endpoint: "https://push.example.com/alice",
            p256dh: "p256dh-alice",
            auth: "auth-alice",
            enabledEvents: ["quest_submitted", "quest_approved"],
          }),
        })
      ).status,
    ).toBe(200);

    // Each member's GET /api/push/subscriptions returns ONLY their own subscription (memberId-scoped)
    const dadSubsRes = await requestAs("dad-push@family.test", "/api/push/subscriptions");
    expect(dadSubsRes.status).toBe(200);
    const dadSubs = v.parse(pushSubscriptionListDtoSchema, await dadSubsRes.json()).subscriptions;
    expect(dadSubs.map((s) => s.endpoint)).toEqual(["https://push.example.com/dad"]);

    // Non-member Alice calling POST /api/jars/jar-kids-active/push/notify gets 404
    const aliceNotifyRes = await requestAs(
      "alice@family.test",
      "/api/jars/jar-kids-active/push/notify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: "evt-unauth",
          eventType: "quest_submitted",
          encryptedEnvelope: PUSH_ENVELOPE,
        }),
      },
    );
    expect(aliceNotifyRes.status).toBe(404);

    // Exercise real SQLite Jar-scoped push fan-out inside the DO with a recording delivery port
    const stub = env.HOUSEHOLD_DO.get(env.HOUSEHOLD_DO.idFromName("household-primary"));
    const fanOutReport = await runInDurableObject(stub, async (_instance, state) => {
      const uow = new SqliteHouseholdUnitOfWork(state.storage);
      const deliveries: { readonly endpoint: string; readonly payload: PushPayload }[] = [];
      const delivery: PushDeliveryPort = {
        sendEncryptedPush(subscription, envelope, eventId, jarId) {
          deliveries.push({
            endpoint: subscription.endpoint,
            payload: createPushPayload(jarId, eventId, envelope),
          });
          return Promise.resolve("delivered");
        },
      };

      const nowMs = Date.UTC(2026, 11, 1, 15, 0, 0);

      // 1) Earner Kid submits quest in jar-kids-active -> fans out to ALL Co-Organizers (Mom, Dad, Aunt)
      const activeFanOut = await dispatchJarEncryptedPush(
        uow,
        delivery,
        {
          jarId: "jar-kids-active",
          actorMemberId: kidId,
          eventId: "evt-active-1",
          eventType: "quest_submitted",
          encryptedEnvelope: PUSH_ENVELOPE,
        },
        nowMs,
      );
      const activeDeliveries = [...deliveries];
      deliveries.length = 0;

      // 2) Earner Kid submits quest in jar-kids-muted -> Mom receives, Dad skipped (mutedJarIds)
      const mutedFanOut = await dispatchJarEncryptedPush(
        uow,
        delivery,
        {
          jarId: "jar-kids-muted",
          actorMemberId: kidId,
          eventId: "evt-muted-1",
          eventType: "quest_submitted",
          encryptedEnvelope: PUSH_ENVELOPE,
        },
        nowMs,
      );
      const mutedDeliveries = [...deliveries];
      deliveries.length = 0;

      // 3) Co-Organizer Dad approves quest in jar-kids-active -> delivered ONLY to Earner Kid
      const organizerResult = await dispatchJarEncryptedPush(
        uow,
        delivery,
        {
          jarId: "jar-kids-active",
          actorMemberId: dadId,
          eventId: "evt-approve-1",
          eventType: "quest_approved",
          encryptedEnvelope: PUSH_ENVELOPE,
        },
        nowMs,
      );
      const organizerDeliveries = [...deliveries];
      deliveries.length = 0;

      // 4) test_push by Dad on jar-kids-muted -> delivered ONLY to Dad even though Jar is muted
      const testPushResult = await dispatchJarEncryptedPush(
        uow,
        delivery,
        {
          jarId: "jar-kids-muted",
          actorMemberId: dadId,
          eventId: "evt-test-1",
          eventType: "test_push",
          encryptedEnvelope: PUSH_ENVELOPE,
        },
        nowMs,
      );
      const testPushDeliveries = [...deliveries];

      return {
        activeFanOut,
        activeDeliveries,
        mutedFanOut,
        mutedDeliveries,
        organizerResult,
        organizerDeliveries,
        testPushResult,
        testPushDeliveries,
      };
    });

    expect(fanOutReport.activeFanOut).toEqual({ sent: 3, pruned: 0, skipped: 0 });
    expect(fanOutReport.activeDeliveries).toEqual([
      {
        endpoint: "https://push.example.com/mom",
        payload: {
          v: 1,
          jarId: "jar-kids-active",
          eventId: "evt-active-1",
          envelope: PUSH_ENVELOPE,
        },
      },
      {
        endpoint: "https://push.example.com/dad",
        payload: {
          v: 1,
          jarId: "jar-kids-active",
          eventId: "evt-active-1",
          envelope: PUSH_ENVELOPE,
        },
      },
      {
        endpoint: "https://push.example.com/aunt",
        payload: {
          v: 1,
          jarId: "jar-kids-active",
          eventId: "evt-active-1",
          envelope: PUSH_ENVELOPE,
        },
      },
    ]);

    expect(fanOutReport.mutedFanOut).toEqual({ sent: 1, pruned: 0, skipped: 1 });
    expect(fanOutReport.mutedDeliveries).toEqual([
      {
        endpoint: "https://push.example.com/mom",
        payload: {
          v: 1,
          jarId: "jar-kids-muted",
          eventId: "evt-muted-1",
          envelope: PUSH_ENVELOPE,
        },
      },
    ]);

    expect(fanOutReport.organizerResult).toEqual({ sent: 1, pruned: 0, skipped: 0 });
    expect(fanOutReport.organizerDeliveries).toEqual([
      {
        endpoint: "https://push.example.com/kid",
        payload: {
          v: 1,
          jarId: "jar-kids-active",
          eventId: "evt-approve-1",
          envelope: PUSH_ENVELOPE,
        },
      },
    ]);

    expect(fanOutReport.testPushResult).toEqual({ sent: 1, pruned: 0, skipped: 0 });
    expect(fanOutReport.testPushDeliveries).toEqual([
      {
        endpoint: "https://push.example.com/dad",
        payload: {
          v: 1,
          jarId: "jar-kids-muted",
          eventId: "evt-test-1",
          envelope: PUSH_ENVELOPE,
        },
      },
    ]);

    // Remove Co-Organizer Dad from jar-kids-active AND revoke Aunt from the instance
    expect(
      (
        await requestAs("mom@family.test", `/api/jars/jar-kids-active/members/${dadId}`, {
          method: "DELETE",
        })
      ).status,
    ).toBe(200);
    expect(
      (await requestAs("alice@family.test", `/api/members/${auntId}`, { method: "DELETE" })).status,
    ).toBe(200);

    // Removed Dad calling POST /api/jars/jar-kids-active/push/notify now gets 404
    const removedDadNotify = await requestAs(
      "dad-push@family.test",
      "/api/jars/jar-kids-active/push/notify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: "evt-removed-dad",
          eventType: "quest_approved",
          encryptedEnvelope: PUSH_ENVELOPE,
        }),
      },
    );
    expect(removedDadNotify.status).toBe(404);

    // Push delivery to both removed Dad and revoked Aunt immediately stops; only Mom receives
    const afterRemoval = await runInDurableObject(stub, async (_instance, state) => {
      const uow = new SqliteHouseholdUnitOfWork(state.storage);
      const endpoints: string[] = [];
      const delivery: PushDeliveryPort = {
        sendEncryptedPush(subscription) {
          endpoints.push(subscription.endpoint);
          return Promise.resolve("delivered");
        },
      };
      const result = await dispatchJarEncryptedPush(
        uow,
        delivery,
        {
          jarId: "jar-kids-active",
          actorMemberId: kidId,
          eventId: "evt-after-removal",
          eventType: "quest_submitted",
          encryptedEnvelope: PUSH_ENVELOPE,
        },
        Date.UTC(2026, 11, 1, 15, 0, 0),
      );
      return { result, endpoints };
    });

    expect(afterRemoval.result).toEqual({ sent: 1, pruned: 0, skipped: 0 });
    expect(afterRemoval.endpoints).toEqual(["https://push.example.com/mom"]);
  });
});
