import { env } from "cloudflare:workers";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { createWorkerApp, type WorkerEnv } from "../../../src/server/cloudflare/worker";
import {
  customThemeListDtoSchema,
  customThemeMutationDtoSchema,
  customThemeSnapshotSchema,
  deleteCustomThemeDtoSchema,
  householdStateDtoSchema,
  syncStateDtoSchema,
} from "../../../src/shared/contracts/wire-schemas";
import type { CipherEnvelope } from "../../../src/shared/domain/privacy/cipher-envelope";
import { MAX_HOUSEHOLD_CUSTOM_THEMES } from "../../../src/shared/domain/themes/custom-theme";

const PAYLOAD_A: CipherEnvelope = {
  v: 1,
  iv: "dGhlbWVfaXZfYQ",
  ct: "dGhlbWVfY3RfYQ",
};

const PAYLOAD_B: CipherEnvelope = {
  v: 1,
  iv: "dGhlbWVfaXZfYg",
  ct: "dGhlbWVfY3RfYg",
};

const PAYLOAD_UPDATED: CipherEnvelope = {
  v: 1,
  iv: "dGhlbWVfaXZfdQ",
  ct: "dGhlbWVfY3RfdQ",
};

describe("Worker + SQLite DO encrypted household custom themes acceptance", () => {
  function createDevEnv(): WorkerEnv {
    return {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };
  }

  async function ensureHouseholdInitialized(
    app: ReturnType<typeof createWorkerApp>,
    testEnv: WorkerEnv,
  ): Promise<void> {
    const stateRes = await app.request(
      "http://example.com/api/household",
      { headers: { "X-Dev-Member": "member_a" } },
      testEnv,
    );
    const existing = v.parse(householdStateDtoSchema, await stateRes.json());
    if (existing.initialized) {
      return;
    }
    const res = await app.request(
      "http://example.com/api/household/init",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({
          assignerSlot: "member_a",
          keyFingerprint: "0123456789abcdef0123456789abcdef",
          encryptedProfile: PAYLOAD_A,
          timezone: "UTC",
        }),
      },
      testEnv,
    );
    expect(res.status).toBe(201);
  }

  it("allows both member_a and member_b to create, update, list, sync, replay idempotently, and delete shared themes", async () => {
    const app = createWorkerApp();
    const testEnv = createDevEnv();

    // Uninitialized household returns 409 on GET /api/themes
    const uninitListRes = await app.request(
      "http://example.com/api/themes",
      { headers: { "X-Dev-Member": "member_a" } },
      testEnv,
    );
    expect(uninitListRes.status).toBe(409);

    await ensureHouseholdInitialized(app, testEnv);

    // Connect WebSocket to verify state_updated broadcasts fire on mutations and NOT on replays
    const wsRes = await app.request(
      "http://example.com/api/ws?devMember=member_b",
      { headers: { Upgrade: "websocket" } },
      testEnv,
    );
    expect(wsRes.status).toBe(101);
    const ws = wsRes.webSocket;
    expect(ws).not.toBeNull();
    if (ws === null) {
      throw new Error("Expected WebSocket upgrade.");
    }
    ws.accept();
    const wsVersions: number[] = [];
    ws.addEventListener("message", (event) => {
      if (typeof event.data === "string") {
        const parsed = v.safeParse(
          v.object({ type: v.literal("state_updated"), version: v.number() }),
          JSON.parse(event.data),
        );
        if (parsed.success) {
          wsVersions.push(parsed.output.version);
        }
      }
    });

    // Missing Idempotency-Key returns 400
    const missingIdemRes = await app.request(
      "http://example.com/api/themes",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Dev-Member": "member_a" },
        body: JSON.stringify({ id: "theme-no-key", encryptedPayload: PAYLOAD_A }),
      },
      testEnv,
    );
    expect(missingIdemRes.status).toBe(400);

    // member_a (Organizer) creates theme-a
    const createARes = await app.request(
      "http://example.com/api/themes",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-theme-create-a",
        },
        body: JSON.stringify({ id: "theme-a", encryptedPayload: PAYLOAD_A }),
      },
      testEnv,
    );
    expect(createARes.status).toBe(201);
    const createdA = v.parse(customThemeMutationDtoSchema, await createARes.json());
    expect(v.parse(customThemeSnapshotSchema, createdA.theme)).toMatchObject({
      id: "theme-a",
      encryptedPayload: PAYLOAD_A,
      createdBy: "member_a",
    });
    expect(createdA.version).toBe(2);

    // Idempotent replay by member_a returns identical result without bumping version
    const replayCreateARes = await app.request(
      "http://example.com/api/themes",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-theme-create-a",
        },
        body: JSON.stringify({ id: "theme-a", encryptedPayload: PAYLOAD_A }),
      },
      testEnv,
    );
    expect(replayCreateARes.status).toBe(201);
    expect(v.parse(customThemeMutationDtoSchema, await replayCreateARes.json())).toEqual(createdA);

    // Duplicate ID with a new Idempotency-Key returns 409
    const dupRes = await app.request(
      "http://example.com/api/themes",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_b",
          "Idempotency-Key": "idem-theme-dup",
        },
        body: JSON.stringify({ id: "theme-a", encryptedPayload: PAYLOAD_B }),
      },
      testEnv,
    );
    expect(dupRes.status).toBe(409);

    // member_b (Earner) creates theme-b
    const createBRes = await app.request(
      "http://example.com/api/themes",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_b",
          "Idempotency-Key": "idem-theme-create-b",
        },
        body: JSON.stringify({ id: "theme-b", encryptedPayload: PAYLOAD_B }),
      },
      testEnv,
    );
    expect(createBRes.status).toBe(201);
    const createdB = v.parse(customThemeMutationDtoSchema, await createBRes.json());
    expect(createdB.theme).toMatchObject({
      id: "theme-b",
      encryptedPayload: PAYLOAD_B,
      createdBy: "member_b",
    });
    expect(createdB.version).toBe(3);

    // member_b (Earner) updates member_a's theme-a (preserves createdBy: member_a)
    const updateARes = await app.request(
      "http://example.com/api/themes/theme-a",
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_b",
          "Idempotency-Key": "idem-theme-update-a",
        },
        body: JSON.stringify({ encryptedPayload: PAYLOAD_UPDATED }),
      },
      testEnv,
    );
    expect(updateARes.status).toBe(200);
    const updatedA = v.parse(customThemeMutationDtoSchema, await updateARes.json());
    expect(updatedA.theme.id).toBe("theme-a");
    expect(updatedA.theme.encryptedPayload).toEqual(PAYLOAD_UPDATED);
    expect(updatedA.theme.createdBy).toBe("member_a");
    expect(updatedA.theme.createdAt).toBe(createdA.theme.createdAt);
    expect(updatedA.theme.updatedAt).toBeGreaterThanOrEqual(createdA.theme.updatedAt);
    expect(updatedA.version).toBe(4);

    // Replay PUT /api/themes/theme-a returns identical snapshot & version
    const replayUpdateARes = await app.request(
      "http://example.com/api/themes/theme-a",
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_b",
          "Idempotency-Key": "idem-theme-update-a",
        },
        body: JSON.stringify({ encryptedPayload: PAYLOAD_UPDATED }),
      },
      testEnv,
    );
    expect(replayUpdateARes.status).toBe(200);
    expect(v.parse(customThemeMutationDtoSchema, await replayUpdateARes.json())).toEqual(updatedA);

    // Both GET /api/themes and GET /api/sync return both themes
    const listRes = await app.request(
      "http://example.com/api/themes",
      { headers: { "X-Dev-Member": "member_b" } },
      testEnv,
    );
    expect(listRes.status).toBe(200);
    const listed = v.parse(customThemeListDtoSchema, await listRes.json());
    expect(listed.themes.map((t) => t.id)).toEqual(["theme-a", "theme-b"]);
    expect(listed.themes[0]?.encryptedPayload).toEqual(PAYLOAD_UPDATED);

    const syncRes = await app.request(
      "http://example.com/api/sync",
      { headers: { "X-Dev-Member": "member_a" } },
      testEnv,
    );
    expect(syncRes.status).toBe(200);
    const syncState = v.parse(syncStateDtoSchema, await syncRes.json());
    expect(syncState.initialized).toBe(true);
    if (syncState.initialized) {
      expect(syncState.household.version).toBe(4);
      expect(syncState.themes).toEqual(listed.themes);
    }

    // member_b deletes theme-a, member_a deletes theme-b
    const deleteARes = await app.request(
      "http://example.com/api/themes/theme-a",
      {
        method: "DELETE",
        headers: {
          "X-Dev-Member": "member_b",
          "Idempotency-Key": "idem-theme-delete-a",
        },
      },
      testEnv,
    );
    expect(deleteARes.status).toBe(200);
    const deletedA = v.parse(deleteCustomThemeDtoSchema, await deleteARes.json());
    expect(deletedA).toEqual({ deleted: true, version: 5 });

    // Idempotent replay of DELETE succeeds with identical version
    const replayDeleteARes = await app.request(
      "http://example.com/api/themes/theme-a",
      {
        method: "DELETE",
        headers: {
          "X-Dev-Member": "member_b",
          "Idempotency-Key": "idem-theme-delete-a",
        },
      },
      testEnv,
    );
    expect(replayDeleteARes.status).toBe(200);
    expect(v.parse(deleteCustomThemeDtoSchema, await replayDeleteARes.json())).toEqual(deletedA);

    // Deleting a non-existent theme with a fresh key returns 409
    const missingDeleteRes = await app.request(
      "http://example.com/api/themes/theme-a",
      {
        method: "DELETE",
        headers: {
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-theme-delete-missing",
        },
      },
      testEnv,
    );
    expect(missingDeleteRes.status).toBe(409);

    const deleteBRes = await app.request(
      "http://example.com/api/themes/theme-b",
      {
        method: "DELETE",
        headers: {
          "X-Dev-Member": "member_a",
          "Idempotency-Key": "idem-theme-delete-b",
        },
      },
      testEnv,
    );
    expect(deleteBRes.status).toBe(200);
    expect(v.parse(deleteCustomThemeDtoSchema, await deleteBRes.json())).toEqual({
      deleted: true,
      version: 6,
    });

    await new Promise((resolve) => setTimeout(resolve, 30));
    ws.close(1000, "done");

    // Non-replayed mutations broadcast exact versions 2, 3, 4, 5, 6 (no duplicates from replays!)
    expect(wsVersions).toEqual([2, 3, 4, 5, 6]);
  });

  it("rejects creating more than MAX_HOUSEHOLD_CUSTOM_THEMES themes per household", async () => {
    const app = createWorkerApp();
    const testEnv = createDevEnv();
    await ensureHouseholdInitialized(app, testEnv);

    for (let i = 0; i < MAX_HOUSEHOLD_CUSTOM_THEMES; i += 1) {
      const res = await app.request(
        "http://example.com/api/themes",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Dev-Member": i % 2 === 0 ? "member_a" : "member_b",
            "Idempotency-Key": `idem-cap-${i}`,
          },
          body: JSON.stringify({ id: `theme-${i}`, encryptedPayload: PAYLOAD_A }),
        },
        testEnv,
      );
      expect(res.status).toBe(201);
    }

    const overflowRes = await app.request(
      "http://example.com/api/themes",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Dev-Member": "member_b",
          "Idempotency-Key": "idem-cap-overflow",
        },
        body: JSON.stringify({ id: "theme-overflow", encryptedPayload: PAYLOAD_A }),
      },
      testEnv,
    );
    expect(overflowRes.status).toBe(409);
  });
});
