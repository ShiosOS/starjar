import { describe, expect, it } from "vitest";
import { createHttpApiClient } from "../../../src/client/adapters/http-api-client";
import {
  ApiHttpError,
  ApiResponseParseError,
  isNetworkError,
} from "../../../src/client/application/ports";

describe("Unified HttpApiClient", () => {
  it("injects X-Dev-Member and Idempotency-Key headers and validates responses via shared Valibot schemas", async () => {
    const captured: { url: string; method: string; headers: Headers; body: string | null }[] = [];
    const memoryStorage = new Map<string, string>();
    const storage: Pick<Storage, "getItem" | "setItem"> = {
      getItem: (key) => memoryStorage.get(key) ?? null,
      setItem: (key, value) => {
        memoryStorage.set(key, value);
      },
    };

    const client = createHttpApiClient({
      storage,
      fetchFn(input, init) {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        captured.push({
          url,
          method: init?.method ?? "GET",
          headers: new Headers(init?.headers),
          body: typeof init?.body === "string" ? init.body : null,
        });
        if (url === "/api/me") {
          return Promise.resolve(
            new Response(JSON.stringify({ slot: "member_b", devMode: true }), { status: 200 }),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              household: {
                assignerSlot: "member_b",
                balance: 25,
                keyFingerprint: "11223344556677889900aabbccddeeff",
                encryptedProfile: { v: 1, iv: "aXY", ct: "Y3Q" },
                timezone: "UTC",
                pausedAt: null,
                pinnedRewardId: null,
                version: 2,
                updatedAt: 2000,
              },
              entry: {
                seq: 1,
                id: "entry-1",
                entryType: "bonus_awarded",
                delta: 25,
                balanceAfter: 25,
                actorSlot: "member_b",
                refId: null,
                encryptedMeta: null,
                createdAt: 2000,
                reactions: [],
              },
            }),
            { status: 201 },
          ),
        );
      },
    });

    client.setDevMemberOverride("member_b");
    expect(client.getDevMemberOverride()).toBe("member_b");

    const me = await client.getCurrentMember();
    expect(me).toEqual({ slot: "member_b", devMode: true });
    expect(captured[0]?.headers.get("X-Dev-Member")).toBe("member_b");

    const adjusted = await client.adjustPoints({
      kind: "bonus",
      amount: 25,
      entryId: "entry-1",
      encryptedMeta: null,
      idempotencyKey: "idem-123",
    });
    expect(adjusted.household.balance).toBe(25);
    expect(captured[1]?.headers.get("X-Dev-Member")).toBe("member_b");
    expect(captured[1]?.headers.get("Idempotency-Key")).toBe("idem-123");
  });

  it("throws ApiHttpError on 4xx/5xx, ApiResponseParseError on malformed payloads, and propagates network errors", async () => {
    const errorClient = createHttpApiClient({
      storage: null,
      fetchFn: () =>
        Promise.resolve(
          new Response(JSON.stringify({ error: "UNAUTHORIZED_ROLE", message: "Assigner only." }), {
            status: 403,
          }),
        ),
    });

    let caughtHttp: unknown = null;
    try {
      await errorClient.syncJarWorkspace("jar-primary");
    } catch (error) {
      caughtHttp = error;
    }
    expect(caughtHttp).toBeInstanceOf(ApiHttpError);
    if (caughtHttp instanceof ApiHttpError) {
      expect(caughtHttp.message).toBe("Assigner only.");
      expect(caughtHttp.status).toBe(403);
      expect(caughtHttp.code).toBe("UNAUTHORIZED_ROLE");
    }
    expect(isNetworkError(caughtHttp)).toBe(false);

    const serverErrorClient = createHttpApiClient({
      storage: null,
      fetchFn: () => Promise.resolve(new Response("Service Unavailable", { status: 503 })),
    });
    let caught503: unknown = null;
    try {
      await serverErrorClient.deletePushSubscription("https://push.example.test/1");
    } catch (error) {
      caught503 = error;
    }
    expect(caught503).toBeInstanceOf(ApiHttpError);
    if (caught503 instanceof ApiHttpError) {
      expect(caught503.status).toBe(503);
      expect(caught503.code).toBeNull();
    }
    expect(isNetworkError(caught503)).toBe(false);

    const corruptClient = createHttpApiClient({
      storage: null,
      fetchFn: () =>
        Promise.resolve(new Response(JSON.stringify({ slot: "member_c" }), { status: 200 })),
    });

    let caughtParse: unknown = null;
    try {
      await corruptClient.getCurrentMember();
    } catch (error) {
      caughtParse = error;
    }
    expect(caughtParse).toBeInstanceOf(ApiResponseParseError);
    expect(isNetworkError(caughtParse)).toBe(false);

    const networkClient = createHttpApiClient({
      storage: null,
      fetchFn: () => Promise.reject(new TypeError("Failed to fetch")),
    });

    let caughtNetwork: unknown = null;
    try {
      await networkClient.syncJarWorkspace("jar-primary");
    } catch (error) {
      caughtNetwork = error;
    }
    expect(caughtNetwork).toBeInstanceOf(TypeError);
    expect(isNetworkError(caughtNetwork)).toBe(true);
  });

  it("calls GET /api/jars/:jarId/sync with optional query params and validates jarSyncStateDtoSchema", async () => {
    const requestedUrls: string[] = [];
    const client = createHttpApiClient({
      storage: null,
      fetchFn(input) {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        requestedUrls.push(url);
        return Promise.resolve(
          new Response(
            JSON.stringify({
              initialized: true,
              jar: {
                id: "jar-primary",
                ownerMemberId: "member_a",
                earnerMemberId: "member_b",
                balance: 10,
                keyFingerprint: "11223344556677889900aabbccddeeff",
                encryptedProfile: { v: 1, iv: "aXY", ct: "Y3Q" },
                timezone: "UTC",
                status: "active",
                pausedAt: null,
                pinnedRewardId: null,
                version: 3,
                createdAt: 1000,
                updatedAt: 3000,
              },
              role: "owner",
              members: [],
              household: {
                assignerSlot: "member_a",
                balance: 10,
                keyFingerprint: "11223344556677889900aabbccddeeff",
                encryptedProfile: { v: 1, iv: "aXY", ct: "Y3Q" },
                timezone: "UTC",
                pausedAt: null,
                pinnedRewardId: null,
                version: 3,
                updatedAt: 3000,
              },
              quests: [],
              rules: [],
              rewards: [],
              redemptions: [],
              themes: [],
              activity: { entries: [], hasMore: false },
            }),
            { status: 200 },
          ),
        );
      },
    });

    const first = await client.syncJarWorkspace("jar-primary");
    expect(first.jar.id).toBe("jar-primary");

    const synced = await client.syncJarWorkspace("jar-primary", {
      includeArchivedQuests: true,
      includeInactiveRewards: true,
      activityLimit: 30,
    });
    expect(synced.initialized).toBe(true);
    expect(synced.household.version).toBe(3);
    expect(synced.activity.hasMore).toBe(false);

    expect(requestedUrls).toEqual([
      "/api/jars/jar-primary/sync",
      "/api/jars/jar-primary/sync?includeArchived=true&includeInactive=true&activityLimit=30",
    ]);
  });

  it("calls PATCH /api/jars/jar-primary/pause and sends quiet hours in POST /api/push/subscriptions", async () => {
    const captured: { url: string; method: string; body: string | null }[] = [];
    const client = createHttpApiClient({
      storage: null,
      fetchFn(input, init) {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : null;
        captured.push({ url, method, body });

        if (url === "/api/jars/jar-primary/pause") {
          const isPause = body === JSON.stringify({ paused: true });
          return Promise.resolve(
            new Response(
              JSON.stringify({
                initialized: true,
                household: {
                  assignerSlot: "member_a",
                  balance: 15,
                  keyFingerprint: "11223344556677889900aabbccddeeff",
                  encryptedProfile: { v: 1, iv: "aXY", ct: "Y3Q" },
                  timezone: "America/Los_Angeles",
                  pausedAt: isPause ? 5000 : null,
                  pinnedRewardId: null,
                  version: isPause ? 4 : 5,
                  updatedAt: isPause ? 5000 : 6000,
                },
              }),
              { status: 200 },
            ),
          );
        }

        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: "sub-1",
              memberSlot: "member_a",
              memberId: "member_a",
              endpoint: "https://push.example.test/quiet",
              p256dh: "p256dh-val",
              auth: "auth-val",
              enabledEvents: ["quest_submitted", "points_adjusted"],
              mutedJarIds: [],
              quietStartMinutes: 1320,
              quietEndMinutes: 420,
              timezone: "America/Los_Angeles",
              createdAt: 5000,
              lastSeenAt: 5000,
            }),
            { status: 201 },
          ),
        );
      },
    });

    const pausedDto = await client.setPauseMode(true);
    expect(pausedDto.initialized).toBe(true);
    if (pausedDto.initialized) {
      expect(pausedDto.household.pausedAt).toBe(5000);
    }

    const resumedDto = await client.setPauseMode(false);
    expect(resumedDto.initialized).toBe(true);
    if (resumedDto.initialized) {
      expect(resumedDto.household.pausedAt).toBeNull();
    }

    const savedSub = await client.savePushSubscription({
      endpoint: "https://push.example.test/quiet",
      p256dh: "p256dh-val",
      auth: "auth-val",
      enabledEvents: ["quest_submitted", "points_adjusted"],
      quietStartMinutes: 1320,
      quietEndMinutes: 420,
      timezone: "America/Los_Angeles",
    });

    expect(savedSub.quietStartMinutes).toBe(1320);
    expect(savedSub.quietEndMinutes).toBe(420);
    expect(savedSub.timezone).toBe("America/Los_Angeles");

    expect(captured).toEqual([
      {
        url: "/api/jars/jar-primary/pause",
        method: "PATCH",
        body: JSON.stringify({ paused: true }),
      },
      {
        url: "/api/jars/jar-primary/pause",
        method: "PATCH",
        body: JSON.stringify({ paused: false }),
      },
      {
        url: "/api/push/subscriptions",
        method: "POST",
        body: JSON.stringify({
          endpoint: "https://push.example.test/quiet",
          p256dh: "p256dh-val",
          auth: "auth-val",
          enabledEvents: ["quest_submitted", "points_adjusted"],
          quietStartMinutes: 1320,
          quietEndMinutes: 420,
          timezone: "America/Los_Angeles",
        }),
      },
    ]);
  });

  it("calls setPinnedReward, reversePointAdjustment, and setActivityReaction with expected methods, headers, and schemas", async () => {
    const captured: { url: string; method: string; headers: Headers; body: string | null }[] = [];
    const client = createHttpApiClient({
      storage: null,
      fetchFn(input, init) {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const method = init?.method ?? "GET";
        const headers = new Headers(init?.headers);
        const body = typeof init?.body === "string" ? init.body : null;
        captured.push({ url, method, headers, body });

        if (url === "/api/jars/jar-primary/pinned-reward") {
          const parsedBody: unknown = body !== null ? JSON.parse(body) : null;
          const rewardId =
            typeof parsedBody === "object" &&
            parsedBody !== null &&
            "rewardId" in parsedBody &&
            typeof parsedBody.rewardId === "string"
              ? parsedBody.rewardId
              : null;
          return Promise.resolve(
            new Response(
              JSON.stringify({
                initialized: true,
                household: {
                  assignerSlot: "member_a",
                  balance: 35,
                  keyFingerprint: "11223344556677889900aabbccddeeff",
                  encryptedProfile: { v: 1, iv: "aXY", ct: "Y3Q" },
                  timezone: "UTC",
                  pausedAt: null,
                  pinnedRewardId: rewardId,
                  version: 6,
                  updatedAt: 7000,
                },
              }),
              { status: 200 },
            ),
          );
        }

        if (url === "/api/jars/jar-primary/activity/entry-1/reverse") {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                household: {
                  assignerSlot: "member_a",
                  balance: 0,
                  keyFingerprint: "11223344556677889900aabbccddeeff",
                  encryptedProfile: { v: 1, iv: "aXY", ct: "Y3Q" },
                  timezone: "UTC",
                  pausedAt: null,
                  pinnedRewardId: null,
                  version: 7,
                  updatedAt: 8000,
                },
                entry: {
                  seq: 2,
                  id: "entry-rev-1",
                  entryType: "points_deducted",
                  delta: -50,
                  balanceAfter: 0,
                  actorSlot: "member_a",
                  refId: "entry-1",
                  encryptedMeta: { v: 1, iv: "aXY", ct: "Y3Q" },
                  createdAt: 8000,
                  reactions: [],
                },
              }),
              { status: 201 },
            ),
          );
        }

        return Promise.resolve(
          new Response(
            JSON.stringify({
              entry: {
                seq: 1,
                id: "entry-1",
                entryType: "quest_approved",
                delta: 15,
                balanceAfter: 15,
                actorSlot: "member_a",
                refId: "quest-1",
                encryptedMeta: null,
                createdAt: 6000,
                reactions: [{ memberSlot: "member_b", reaction: "❤️", updatedAt: 9000 }],
              },
              version: 8,
            }),
            { status: 200 },
          ),
        );
      },
    });

    const pinned = await client.setPinnedReward("reward-movie");
    expect(pinned.initialized).toBe(true);
    if (pinned.initialized) {
      expect(pinned.household.pinnedRewardId).toBe("reward-movie");
    }

    const unpinned = await client.setPinnedReward(null);
    expect(unpinned.initialized).toBe(true);
    if (unpinned.initialized) {
      expect(unpinned.household.pinnedRewardId).toBeNull();
    }

    const reversed = await client.reversePointAdjustment("entry-1", {
      entryId: "entry-rev-1",
      encryptedMeta: { v: 1, iv: "aXY", ct: "Y3Q" },
      idempotencyKey: "idem-rev-1",
    });
    expect(reversed.household.balance).toBe(0);
    expect(reversed.entry.refId).toBe("entry-1");

    const reacted = await client.setActivityReaction("entry-1", "❤️");
    expect(reacted.version).toBe(8);
    expect(reacted.entry.reactions).toEqual([
      { memberSlot: "member_b", reaction: "❤️", updatedAt: 9000 },
    ]);

    expect(captured[0]?.method).toBe("PATCH");
    expect(captured[0]?.url).toBe("/api/jars/jar-primary/pinned-reward");
    expect(captured[0]?.body).toBe(JSON.stringify({ rewardId: "reward-movie" }));

    expect(captured[1]?.method).toBe("PATCH");
    expect(captured[1]?.body).toBe(JSON.stringify({ rewardId: null }));

    expect(captured[2]?.method).toBe("POST");
    expect(captured[2]?.url).toBe("/api/jars/jar-primary/activity/entry-1/reverse");
    expect(captured[2]?.headers.get("Idempotency-Key")).toBe("idem-rev-1");

    expect(captured[3]?.method).toBe("PUT");
    expect(captured[3]?.url).toBe("/api/jars/jar-primary/activity/entry-1/reaction");
    expect(captured[3]?.body).toBe(JSON.stringify({ reaction: "❤️" }));
  });

  it("calls POST/PUT/DELETE /api/jars/jar-primary/themes with Idempotency-Key headers and validates responses", async () => {
    const captured: { url: string; method: string; headers: Headers; body: string | null }[] = [];
    const envelope: { readonly v: 1; readonly iv: string; readonly ct: string } = {
      v: 1,
      iv: "aXY",
      ct: "Y3Q",
    };

    const client = createHttpApiClient({
      storage: null,
      fetchFn(input, init) {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const method = init?.method ?? "GET";
        const headers = new Headers(init?.headers);
        const body = typeof init?.body === "string" ? init.body : null;
        captured.push({ url, method, headers, body });

        if (method === "POST" && url === "/api/jars/jar-primary/themes") {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                theme: {
                  id: "theme-1",
                  encryptedPayload: envelope,
                  createdBy: "member_a",
                  createdAt: 1000,
                  updatedAt: 1000,
                },
                version: 2,
              }),
              { status: 201 },
            ),
          );
        }

        if (method === "PUT" && url === "/api/jars/jar-primary/themes/theme-1") {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                theme: {
                  id: "theme-1",
                  encryptedPayload: envelope,
                  createdBy: "member_a",
                  createdAt: 1000,
                  updatedAt: 2000,
                },
                version: 3,
              }),
              { status: 200 },
            ),
          );
        }

        return Promise.resolve(
          new Response(JSON.stringify({ deleted: true, version: 4 }), { status: 200 }),
        );
      },
    });

    const created = await client.createCustomTheme({
      id: "theme-1",
      encryptedPayload: envelope,
      idempotencyKey: "idem-create-theme",
    });
    expect(created.theme.id).toBe("theme-1");
    expect(created.version).toBe(2);

    const updated = await client.updateCustomTheme("theme-1", {
      encryptedPayload: envelope,
      idempotencyKey: "idem-update-theme",
    });
    expect(updated.theme.updatedAt).toBe(2000);
    expect(updated.version).toBe(3);

    const deleted = await client.deleteCustomTheme("theme-1", "idem-delete-theme");
    expect(deleted).toEqual({ deleted: true, version: 4 });

    expect(captured[0]?.method).toBe("POST");
    expect(captured[0]?.url).toBe("/api/jars/jar-primary/themes");
    expect(captured[0]?.headers.get("Idempotency-Key")).toBe("idem-create-theme");

    expect(captured[1]?.method).toBe("PUT");
    expect(captured[1]?.url).toBe("/api/jars/jar-primary/themes/theme-1");
    expect(captured[1]?.headers.get("Idempotency-Key")).toBe("idem-update-theme");

    expect(captured[2]?.method).toBe("DELETE");
    expect(captured[2]?.url).toBe("/api/jars/jar-primary/themes/theme-1");
    expect(captured[2]?.headers.get("Idempotency-Key")).toBe("idem-delete-theme");
  });

  it("routes multi-Jar member directory, lifecycle, and Jar-scoped workspace endpoints cleanly", async () => {
    const captured: { url: string; method: string; body: string | null }[] = [];
    const envelope: { readonly v: 1; readonly iv: string; readonly ct: string } = {
      v: 1,
      iv: "aXY",
      ct: "Y3Q",
    };
    const member = {
      id: "member-charlie",
      email: "charlie@home.test",
      isAdmin: false,
      canCreateJars: true,
      invitedBy: "member_a",
      createdAt: 1000,
      revokedAt: null,
    };
    const jar = {
      id: "jar-charlie",
      ownerMemberId: "member_a",
      earnerMemberId: "member-charlie",
      balance: 0,
      keyFingerprint: "11223344556677889900aabbccddeeff",
      encryptedProfile: envelope,
      timezone: "UTC",
      status: "active",
      pausedAt: null,
      pinnedRewardId: null,
      version: 1,
      createdAt: 1000,
      updatedAt: 1000,
    };

    const client = createHttpApiClient({
      storage: null,
      fetchFn(input, init) {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : null;
        captured.push({ url, method, body });

        if (method === "GET" && url === "/api/members") {
          return Promise.resolve(
            new Response(JSON.stringify({ members: [member] }), { status: 200 }),
          );
        }
        if (method === "POST" && url === "/api/members") {
          return Promise.resolve(new Response(JSON.stringify({ member }), { status: 201 }));
        }
        if (method === "PATCH" && url === "/api/members/member-charlie") {
          return Promise.resolve(new Response(JSON.stringify({ member }), { status: 200 }));
        }
        if (method === "DELETE" && url === "/api/members/member-charlie") {
          return Promise.resolve(
            new Response(JSON.stringify({ member: { ...member, revokedAt: 2000 } }), {
              status: 200,
            }),
          );
        }
        if (method === "GET" && url === "/api/jars") {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                jars: [{ jar, role: "owner", members: [], pendingApprovalsCount: 0 }],
              }),
              { status: 200 },
            ),
          );
        }
        if (method === "POST" && url === "/api/jars") {
          return Promise.resolve(
            new Response(
              JSON.stringify({ jar, role: "owner", members: [], pendingApprovalsCount: 0 }),
              { status: 201 },
            ),
          );
        }
        if (method === "PATCH" && url === "/api/jars/jar-charlie/archive") {
          return Promise.resolve(
            new Response(JSON.stringify({ jar: { ...jar, status: "archived" } }), { status: 200 }),
          );
        }
        if (method === "POST" && url === "/api/jars/jar-charlie/members") {
          const added = {
            jarId: "jar-charlie",
            memberId: "member-dana",
            role: "organizer",
            createdAt: 2000,
          };
          return Promise.resolve(
            new Response(JSON.stringify({ member: added, members: [added], version: 2 }), {
              status: 201,
            }),
          );
        }
        if (method === "DELETE" && url === "/api/jars/jar-charlie/members/member-dana") {
          return Promise.resolve(
            new Response(JSON.stringify({ removed: true, members: [], version: 3 }), {
              status: 200,
            }),
          );
        }
        if (method === "GET" && url === "/api/jars/jar-charlie/sync?includeInactive=true") {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                initialized: true,
                jar,
                role: "owner",
                members: [],
                household: {
                  assignerSlot: "member_a",
                  balance: 0,
                  keyFingerprint: jar.keyFingerprint,
                  encryptedProfile: envelope,
                  timezone: "UTC",
                  pausedAt: null,
                  pinnedRewardId: null,
                  version: 1,
                  updatedAt: 1000,
                },
                quests: [],
                rules: [],
                rewards: [],
                redemptions: [],
                themes: [],
                activity: { entries: [], hasMore: false },
              }),
              { status: 200 },
            ),
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify({ deleted: true, jarId: "jar-charlie" }), { status: 200 }),
        );
      },
    });

    expect((await client.listMembers()).members).toHaveLength(1);
    expect(
      (await client.inviteMember({ email: "charlie@home.test", canCreateJars: true })).member.id,
    ).toBe("member-charlie");
    expect(
      (await client.updateMemberPermissions("member-charlie", { canCreateJars: true })).member
        .canCreateJars,
    ).toBe(true);
    expect((await client.revokeMember("member-charlie")).member.revokedAt).toBe(2000);
    expect((await client.listJars()).jars).toHaveLength(1);
    expect(
      (
        await client.createJar({
          id: "jar-charlie",
          earnerEmail: "charlie@home.test",
          keyFingerprint: jar.keyFingerprint,
          encryptedProfile: envelope,
          timezone: "UTC",
        })
      ).jar.id,
    ).toBe("jar-charlie");
    expect((await client.archiveJar("jar-charlie", true)).jar.status).toBe("archived");
    expect((await client.addJarMember("jar-charlie", { memberId: "member-dana" })).version).toBe(2);
    expect((await client.removeJarMember("jar-charlie", "member-dana")).removed).toBe(true);
    expect(
      (await client.syncJarWorkspace("jar-charlie", { includeInactiveRewards: true })).jar.id,
    ).toBe("jar-charlie");
    expect((await client.deleteJar("jar-charlie")).deleted).toBe(true);

    expect(captured.map((entry) => `${entry.method} ${entry.url}`)).toEqual([
      "GET /api/members",
      "POST /api/members",
      "PATCH /api/members/member-charlie",
      "DELETE /api/members/member-charlie",
      "GET /api/jars",
      "POST /api/jars",
      "PATCH /api/jars/jar-charlie/archive",
      "POST /api/jars/jar-charlie/members",
      "DELETE /api/jars/jar-charlie/members/member-dana",
      "GET /api/jars/jar-charlie/sync?includeInactive=true",
      "DELETE /api/jars/jar-charlie",
    ]);
  });

  it("serializes mutedJarIds in POST /api/push/subscriptions and routes notifyPush by jarId", async () => {
    const captured: { url: string; method: string; body: string | null }[] = [];
    const client = createHttpApiClient({
      storage: null,
      fetchFn(input, init) {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : null;
        captured.push({ url, method, body });

        if (url === "/api/push/subscriptions") {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                id: "sub-muted",
                memberSlot: "member_a",
                memberId: "member_a",
                endpoint: "https://push.example.test/muted",
                p256dh: "p256dh-val",
                auth: "auth-val",
                enabledEvents: ["quest_submitted"],
                mutedJarIds: ["jar-charlie"],
                quietStartMinutes: null,
                quietEndMinutes: null,
                timezone: null,
                createdAt: 1000,
                lastSeenAt: 1000,
              }),
              { status: 201 },
            ),
          );
        }

        return Promise.resolve(
          new Response(JSON.stringify({ sent: 1, pruned: 0, skipped: 0 }), { status: 200 }),
        );
      },
    });

    const saved = await client.savePushSubscription({
      endpoint: "https://push.example.test/muted",
      p256dh: "p256dh-val",
      auth: "auth-val",
      enabledEvents: ["quest_submitted"],
      mutedJarIds: ["jar-charlie"],
      quietStartMinutes: null,
      quietEndMinutes: null,
      timezone: null,
    });
    expect(saved.mutedJarIds).toEqual(["jar-charlie"]);

    const envelope: { readonly v: 1; readonly iv: string; readonly ct: string } = {
      v: 1,
      iv: "aXY",
      ct: "Y3Q",
    };
    await client.notifyPush(
      { eventId: "evt-1", eventType: "points_adjusted", encryptedEnvelope: envelope },
      "jar-charlie",
    );
    await client.notifyPush({
      eventId: "evt-2",
      eventType: "points_adjusted",
      encryptedEnvelope: envelope,
    });

    expect(captured).toEqual([
      {
        url: "/api/push/subscriptions",
        method: "POST",
        body: JSON.stringify({
          endpoint: "https://push.example.test/muted",
          p256dh: "p256dh-val",
          auth: "auth-val",
          enabledEvents: ["quest_submitted"],
          mutedJarIds: ["jar-charlie"],
          quietStartMinutes: null,
          quietEndMinutes: null,
          timezone: null,
        }),
      },
      {
        url: "/api/jars/jar-charlie/push/notify",
        method: "POST",
        body: JSON.stringify({
          eventId: "evt-1",
          eventType: "points_adjusted",
          encryptedEnvelope: envelope,
        }),
      },
      {
        url: "/api/jars/jar-primary/push/notify",
        method: "POST",
        body: JSON.stringify({
          eventId: "evt-2",
          eventType: "points_adjusted",
          encryptedEnvelope: envelope,
        }),
      },
    ]);
  });
});
