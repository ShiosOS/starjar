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
      await errorClient.syncWorkspace();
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
      await networkClient.syncWorkspace();
    } catch (error) {
      caughtNetwork = error;
    }
    expect(caughtNetwork).toBeInstanceOf(TypeError);
    expect(isNetworkError(caughtNetwork)).toBe(true);
  });

  it("calls GET /api/sync with optional query params and validates syncStateDtoSchema", async () => {
    const requestedUrls: string[] = [];
    const client = createHttpApiClient({
      storage: null,
      fetchFn(input) {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        requestedUrls.push(url);
        if (url === "/api/sync") {
          return Promise.resolve(
            new Response(JSON.stringify({ initialized: false }), { status: 200 }),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              initialized: true,
              household: {
                assignerSlot: "member_a",
                balance: 10,
                keyFingerprint: "11223344556677889900aabbccddeeff",
                encryptedProfile: { v: 1, iv: "aXY", ct: "Y3Q" },
                timezone: "UTC",
                pausedAt: null,
                version: 3,
                updatedAt: 3000,
              },
              quests: [],
              rules: [],
              makeups: [],
              rewards: [],
              redemptions: [],
              activity: { entries: [], hasMore: false },
            }),
            { status: 200 },
          ),
        );
      },
    });

    const uninit = await client.syncWorkspace();
    expect(uninit).toEqual({ initialized: false });

    const synced = await client.syncWorkspace({
      includeArchivedQuests: true,
      includeClearedMakeups: true,
      includeInactiveRewards: true,
      activityLimit: 30,
    });
    expect(synced.initialized).toBe(true);
    if (synced.initialized) {
      expect(synced.household.version).toBe(3);
      expect(synced.activity.hasMore).toBe(false);
    }

    expect(requestedUrls).toEqual([
      "/api/sync",
      "/api/sync?includeArchived=true&includeCleared=true&includeInactive=true&activityLimit=30",
    ]);
  });
});
