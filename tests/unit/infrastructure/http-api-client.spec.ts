import { describe, expect, it } from "vitest";
import { createHttpApiClient } from "../../../src/client/adapters/http-api-client";

describe("Unified HttpApiClient", () => {
  it("injects X-Dev-Partner and Idempotency-Key headers and validates responses via shared Valibot schemas", async () => {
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
            new Response(JSON.stringify({ slot: "partner_b", devMode: true }), { status: 200 }),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              household: {
                assignerSlot: "partner_b",
                balance: 25,
                keyFingerprint: "11223344556677889900aabbccddeeff",
                encryptedProfile: { v: 1, iv: "aXY", ct: "Y3Q" },
                timezone: "UTC",
                version: 2,
                updatedAt: 2000,
              },
              entry: {
                seq: 1,
                id: "entry-1",
                entryType: "bonus_awarded",
                delta: 25,
                balanceAfter: 25,
                actorSlot: "partner_b",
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

    client.setDevPartnerOverride("partner_b");
    expect(client.getDevPartnerOverride()).toBe("partner_b");

    const me = await client.getCurrentPartner();
    expect(me).toEqual({ slot: "partner_b", devMode: true });
    expect(captured[0]?.headers.get("X-Dev-Partner")).toBe("partner_b");

    const adjusted = await client.adjustPoints({
      kind: "bonus",
      amount: 25,
      entryId: "entry-1",
      encryptedMeta: null,
      idempotencyKey: "idem-123",
    });
    expect(adjusted.household.balance).toBe(25);
    expect(captured[1]?.headers.get("X-Dev-Partner")).toBe("partner_b");
    expect(captured[1]?.headers.get("Idempotency-Key")).toBe("idem-123");
  });

  it("extracts API error messages and rejects malformed wire payloads", async () => {
    const errorClient = createHttpApiClient({
      storage: null,
      fetchFn: () =>
        Promise.resolve(
          new Response(JSON.stringify({ error: "UNAUTHORIZED_ROLE", message: "Assigner only." }), {
            status: 403,
          }),
        ),
    });

    await expect(errorClient.getHouseholdState()).rejects.toThrow("Assigner only.");

    const corruptClient = createHttpApiClient({
      storage: null,
      fetchFn: () =>
        Promise.resolve(new Response(JSON.stringify({ slot: "partner_c" }), { status: 200 })),
    });

    await expect(corruptClient.getCurrentPartner()).rejects.toThrow(/Unexpected response format/);
  });
});
