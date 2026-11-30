import * as v from "valibot";
import type {
  ActivityClientPort,
  AdjustPointsRequest,
  AdjustPointsResponseDto,
} from "../../application/activity/activity-client-port";
import type { ActivityPageDto } from "../../application/activity/use-cases";
import type { AuthSessionClientPort } from "../../application/auth/auth-port";
import { createApiRpcClient, readApiErrorMessage } from "./api-client";

const cipherEnvelopeSchema = v.object({
  v: v.literal(1),
  iv: v.string(),
  ct: v.string(),
});

const activityEntrySchema = v.object({
  seq: v.number(),
  id: v.string(),
  entryType: v.picklist([
    "quest_completed",
    "quest_approved",
    "bonus_awarded",
    "points_deducted",
    "reward_redeemed",
    "reward_refunded",
    "role_swapped",
    "balance_reset",
  ]),
  delta: v.number(),
  balanceAfter: v.number(),
  actorSlot: v.picklist(["partner_a", "partner_b"]),
  refId: v.nullable(v.string()),
  encryptedMeta: v.nullable(cipherEnvelopeSchema),
  createdAt: v.number(),
});

const adjustResponseSchema = v.object({
  household: v.object({
    assignerSlot: v.picklist(["partner_a", "partner_b"]),
    balance: v.number(),
    keyFingerprint: v.string(),
    encryptedProfile: cipherEnvelopeSchema,
    timezone: v.string(),
    version: v.number(),
    updatedAt: v.number(),
  }),
  entry: activityEntrySchema,
});

const activityPageSchema = v.object({
  entries: v.array(activityEntrySchema),
  hasMore: v.boolean(),
});

export function createHttpActivityClient(authClient: AuthSessionClientPort): ActivityClientPort {
  const rpc = createApiRpcClient(() => authClient.getDevPartnerOverride());

  return {
    async adjustPoints(request: AdjustPointsRequest): Promise<AdjustPointsResponseDto> {
      const response: Response = await rpc.api.points.adjust.$post(undefined, {
        init: {
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": request.idempotencyKey,
          },
          body: JSON.stringify({
            kind: request.kind,
            amount: request.amount,
            entryId: request.entryId,
            encryptedMeta: request.encryptedMeta,
          }),
        },
      });
      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(response, `Failed to adjust points (${response.status}).`),
        );
      }
      return v.parse(adjustResponseSchema, await response.json());
    },

    async listActivity(limit = 30, beforeSeq?: number): Promise<ActivityPageDto> {
      const query = new URLSearchParams({ limit: String(limit) });
      if (beforeSeq !== undefined) {
        query.set("beforeSeq", String(beforeSeq));
      }
      const response = await fetch(`/api/activity?${query.toString()}`, {
        headers: {
          Accept: "application/json",
          "X-Dev-Partner": authClient.getDevPartnerOverride(),
        },
      });
      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(response, `Failed to load activity (${response.status}).`),
        );
      }
      return v.parse(activityPageSchema, await response.json());
    },
  };
}
