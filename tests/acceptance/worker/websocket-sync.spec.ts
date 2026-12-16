import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { CipherEnvelope } from "../../../src/shared/domain/privacy/cipher-envelope";
import { createWorkerApp, type WorkerEnv } from "../../../src/server/cloudflare/worker";

describe("Worker WebSocket Hibernation broadcast guarantees", () => {
  const FINGERPRINT = "11223344556677889900aabbccddeeff";
  const PROFILE_ENV: CipherEnvelope = { v: 1, iv: "cHJvZl9pdg", ct: "cHJvZl9jdA" };

  function createDevEnv(): WorkerEnv {
    return {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };
  }

  it("broadcasts state_updated(version) on committed mutations and emits zero broadcasts on idempotent replays", async () => {
    const app = createWorkerApp();
    const testEnv = createDevEnv();

    // Initialize household first
    const initRes = await app.request(
      "http://example.com/api/household/init",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({
          assignerSlot: "member_a",
          keyFingerprint: FINGERPRINT,
          encryptedProfile: PROFILE_ENV,
          timezone: "UTC",
        }),
      },
      testEnv,
    );
    expect(initRes.status).toBe(201);

    // Connect live WebSocket client to /api/ws
    const wsRes = await app.request(
      "http://example.com/api/ws?devMember=member_b",
      { headers: { Upgrade: "websocket" } },
      testEnv,
    );
    expect(wsRes.status).toBe(101);
    const ws = wsRes.webSocket;
    expect(ws).not.toBeNull();
    if (ws === null) {
      throw new Error("Expected WebSocket in 101 upgrade response.");
    }
    ws.accept();

    const received: string[] = [];
    const waiters: (() => void)[] = [];
    ws.addEventListener("message", (event) => {
      if (typeof event.data === "string") {
        received.push(event.data);
        const pending = waiters.splice(0, waiters.length);
        for (const notify of pending) {
          notify();
        }
      }
    });

    async function waitForCount(expectedCount: number, timeoutMs = 2_000): Promise<void> {
      if (received.length >= expectedCount) {
        return;
      }
      await new Promise<void>((resolve, reject) => {
        const check = (): void => {
          if (received.length >= expectedCount) {
            clearTimeout(timer);
            resolve();
          } else {
            waiters.push(check);
          }
        };
        const timer = setTimeout(() => {
          const idx = waiters.indexOf(check);
          if (idx >= 0) {
            waiters.splice(idx, 1);
          }
          reject(
            new Error(
              `Timed out waiting for ${expectedCount} WebSocket message(s); received ${received.length}.`,
            ),
          );
        }, timeoutMs);
        waiters.push(check);
      });
    }

    const adjustBody = JSON.stringify({
      kind: "bonus",
      amount: 15,
      entryId: "ws-entry-1",
      encryptedMeta: null,
    });
    const firstAdjust = await app.request(
      "http://example.com/api/jars/jar-primary/points/adjust",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "ws-idem-1",
        },
        body: adjustBody,
      },
      testEnv,
    );
    expect(firstAdjust.status).toBe(201);

    await waitForCount(1);
    expect(received).toEqual([
      JSON.stringify({ type: "jar_updated", jarId: "jar-primary", version: 2 }),
    ]);

    // Idempotent replay with same Idempotency-Key -> MUST emit NO additional broadcast!
    const replayAdjust = await app.request(
      "http://example.com/api/jars/jar-primary/points/adjust",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "ws-idem-1",
        },
        body: adjustBody,
      },
      testEnv,
    );
    expect(replayAdjust.status).toBe(201);

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(received).toEqual([
      JSON.stringify({ type: "jar_updated", jarId: "jar-primary", version: 2 }),
    ]);

    // Committed mutation #2 (role swap) -> broadcasts version 3
    const swapRes = await app.request(
      "http://example.com/api/jars/jar-primary/swap-roles",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "ws-swap-1",
        },
        body: JSON.stringify({
          balanceMode: "keep",
          resetEntryId: "ws-reset-1",
          swapEntryId: "ws-swap-entry-1",
        }),
      },
      testEnv,
    );
    expect(swapRes.status).toBe(200);

    // Unauthorized write by earner -> 403 and ZERO WebSocket broadcast
    const unauthorizedRes = await app.request(
      "http://example.com/api/jars/jar-primary/points/adjust",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "ws-unauth-1",
        },
        body: JSON.stringify({
          kind: "bonus",
          amount: 10,
          entryId: "ws-entry-unauth",
          encryptedMeta: null,
        }),
      },
      testEnv,
    );
    expect(unauthorizedRes.status).toBe(403);

    await waitForCount(2);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(received).toEqual([
      JSON.stringify({ type: "jar_updated", jarId: "jar-primary", version: 2 }),
      JSON.stringify({ type: "jar_updated", jarId: "jar-primary", version: 3 }),
    ]);

    // Ping/pong keepalive through Hibernation WS handler
    ws.send("ping");
    await waitForCount(3);
    expect(received[received.length - 1]).toBe("pong");

    ws.close(1000, "done");
  });
});
