import { createStore, del, get, set } from "idb-keyval";
import * as v from "valibot";
import { cipherEnvelopeSchema } from "../../shared/contracts/wire-schemas";
import { MEMBER_SLOTS } from "../../shared/domain/household/member-slot";
import type { CipherEnvelope } from "../../shared/domain/privacy/cipher-envelope";
import type {
  CipherPort,
  OfflineMutationPayload,
  OfflineQueuePort,
  QueuedOfflineMutation,
} from "../application/ports";

const memberSlotSchema = v.picklist(MEMBER_SLOTS);
const adjustmentKindSchema = v.picklist(["bonus", "deduction"]);
const mutationStatusSchema = v.picklist(["pending", "failed"]);

const rewardPayloadSchema = v.object({
  title: v.string(),
  description: v.string(),
});

const offlineMutationPayloadSchema: v.GenericSchema<OfflineMutationPayload> = v.variant("kind", [
  v.object({
    kind: v.literal("adjust_points"),
    idempotencyKey: v.string(),
    adjustmentKind: adjustmentKindSchema,
    amount: v.number(),
    entryId: v.string(),
    encryptedMeta: v.nullable(cipherEnvelopeSchema),
    note: v.nullable(v.string()),
    actorSlot: memberSlotSchema,
  }),
  v.object({
    kind: v.literal("complete_quest"),
    idempotencyKey: v.string(),
    questId: v.string(),
    questTitle: v.string(),
    points: v.number(),
    requiresApproval: v.boolean(),
    entryId: v.string(),
    submissionId: v.string(),
    encryptedNote: v.nullable(cipherEnvelopeSchema),
    encryptedActivityMeta: v.nullable(cipherEnvelopeSchema),
    pendingNote: v.nullable(v.string()),
    activityNote: v.string(),
    actorSlot: memberSlotSchema,
  }),
  v.object({
    kind: v.literal("approve_quest"),
    idempotencyKey: v.string(),
    questId: v.string(),
    questTitle: v.string(),
    points: v.number(),
    entryId: v.string(),
    encryptedApprovalNote: v.nullable(cipherEnvelopeSchema),
    encryptedActivityMeta: v.nullable(cipherEnvelopeSchema),
    approvalNote: v.nullable(v.string()),
    activityNote: v.string(),
    actorSlot: memberSlotSchema,
  }),
  v.object({
    kind: v.literal("redeem_reward"),
    idempotencyKey: v.string(),
    rewardId: v.string(),
    cost: v.number(),
    redemptionId: v.string(),
    entryId: v.string(),
    encryptedSnapshot: cipherEnvelopeSchema,
    encryptedActivityMeta: v.nullable(cipherEnvelopeSchema),
    rewardSnapshot: rewardPayloadSchema,
    actorSlot: memberSlotSchema,
  }),
]);

const queuedOfflineMutationSchema: v.GenericSchema<QueuedOfflineMutation> = v.object({
  id: v.string(),
  createdAt: v.number(),
  summary: v.string(),
  payload: offlineMutationPayloadSchema,
  status: mutationStatusSchema,
  errorMessage: v.nullable(v.string()),
});

const queuedOfflineMutationListSchema = v.array(queuedOfflineMutationSchema);

export function createIndexedDbOfflineQueue(cipher: CipherPort): OfflineQueuePort {
  const store = createStore("starjar-offline-queue", "mutations");
  const memoryFallback = new Map<string, CipherEnvelope>();

  async function clearScope(scope: string): Promise<void> {
    try {
      await del(scope, store);
      memoryFallback.delete(scope);
    } catch (_error) {
      memoryFallback.delete(scope);
    }
  }

  return {
    async load(scope: string, rawKey: Uint8Array): Promise<readonly QueuedOfflineMutation[]> {
      let envelope: CipherEnvelope | null = null;
      try {
        const stored = await get<unknown>(scope, store);
        const parsed = v.safeParse(cipherEnvelopeSchema, stored);
        if (parsed.success) {
          envelope = parsed.output;
        } else if (stored === undefined) {
          envelope = memoryFallback.get(scope) ?? null;
        }
      } catch (_error) {
        envelope = memoryFallback.get(scope) ?? null;
      }

      if (envelope === null) {
        return [];
      }

      try {
        const decrypted = await cipher.decryptJson(
          rawKey,
          { entity: "household", id: encodeURIComponent(scope), field: "offline_queue" },
          envelope,
        );
        const parsed = v.safeParse(queuedOfflineMutationListSchema, decrypted);
        return parsed.success ? parsed.output : [];
      } catch (_error) {
        return [];
      }
    },

    async save(
      scope: string,
      rawKey: Uint8Array,
      items: readonly QueuedOfflineMutation[],
    ): Promise<void> {
      if (items.length === 0) {
        await clearScope(scope);
        return;
      }
      const envelope = await cipher.encryptJson(
        rawKey,
        { entity: "household", id: encodeURIComponent(scope), field: "offline_queue" },
        items,
      );
      try {
        await set(scope, envelope, store);
        memoryFallback.set(scope, envelope);
      } catch (_error) {
        memoryFallback.set(scope, envelope);
      }
    },

    clear(scope: string): Promise<void> {
      return clearScope(scope);
    },
  };
}
