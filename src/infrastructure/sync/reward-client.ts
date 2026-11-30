import * as v from "valibot";
import type { AuthSessionClientPort } from "../../application/auth/auth-port";
import type {
  CreateRewardRequest,
  FulfillRedemptionRequest,
  RedeemRewardRequest,
  RedemptionActionResponseDto,
  RefundRedemptionRequest,
  RewardClientPort,
  UpdateRewardRequest,
} from "../../application/rewards/reward-client-port";
import type { RewardMutationDto, ShopDto } from "../../application/rewards/use-cases";
import { createApiRpcClient, readApiErrorMessage } from "./api-client";

const cipherEnvelopeSchema = v.object({
  v: v.literal(1),
  iv: v.string(),
  ct: v.string(),
});

const householdSnapshotSchema = v.object({
  assignerSlot: v.picklist(["partner_a", "partner_b"]),
  balance: v.number(),
  keyFingerprint: v.string(),
  encryptedProfile: cipherEnvelopeSchema,
  timezone: v.string(),
  version: v.number(),
  updatedAt: v.number(),
});

const rewardSnapshotSchema = v.object({
  id: v.string(),
  encryptedPayload: cipherEnvelopeSchema,
  cost: v.number(),
  stockRemaining: v.nullable(v.number()),
  cooldownHours: v.nullable(v.number()),
  lastRedeemedAt: v.nullable(v.number()),
  active: v.boolean(),
  sortOrder: v.number(),
  createdAt: v.number(),
  updatedAt: v.number(),
});

const redemptionSnapshotSchema = v.object({
  id: v.string(),
  rewardId: v.string(),
  encryptedSnapshot: cipherEnvelopeSchema,
  cost: v.number(),
  status: v.picklist(["pending", "fulfilled", "refunded"]),
  redeemedBy: v.picklist(["partner_a", "partner_b"]),
  resolvedNoteEnc: v.nullable(cipherEnvelopeSchema),
  createdAt: v.number(),
  resolvedAt: v.nullable(v.number()),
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

const shopSchema = v.object({
  rewards: v.array(rewardSnapshotSchema),
  redemptions: v.array(redemptionSnapshotSchema),
});

const rewardMutationSchema = v.object({
  reward: rewardSnapshotSchema,
  version: v.number(),
});

const redemptionActionSchema = v.object({
  household: householdSnapshotSchema,
  reward: v.nullable(rewardSnapshotSchema),
  redemption: redemptionSnapshotSchema,
  entry: v.nullable(activityEntrySchema),
});

export function createHttpRewardClient(authClient: AuthSessionClientPort): RewardClientPort {
  const rpc = createApiRpcClient(() => authClient.getDevPartnerOverride());

  return {
    async listShop(includeInactive = false): Promise<ShopDto> {
      const query = includeInactive ? "?includeInactive=true" : "";
      const response = await fetch(`/api/shop${query}`, {
        headers: {
          Accept: "application/json",
          "X-Dev-Partner": authClient.getDevPartnerOverride(),
        },
      });
      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(response, `Failed to load shop (${response.status}).`),
        );
      }
      return v.parse(shopSchema, await response.json());
    },

    async createReward(request: CreateRewardRequest): Promise<RewardMutationDto> {
      const response: Response = await rpc.api.rewards.$post(undefined, {
        headers: { "Content-Type": "application/json" },
        init: { body: JSON.stringify(request) },
      });
      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(response, `Failed to create reward (${response.status}).`),
        );
      }
      return v.parse(rewardMutationSchema, await response.json());
    },

    async updateReward(rewardId: string, request: UpdateRewardRequest): Promise<RewardMutationDto> {
      const response: Response = await rpc.api.rewards[":id"].$patch(
        { param: { id: rewardId } },
        {
          headers: { "Content-Type": "application/json" },
          init: { body: JSON.stringify(request) },
        },
      );
      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(response, `Failed to update reward (${response.status}).`),
        );
      }
      return v.parse(rewardMutationSchema, await response.json());
    },

    async redeemReward(
      rewardId: string,
      request: RedeemRewardRequest,
    ): Promise<RedemptionActionResponseDto> {
      const response: Response = await rpc.api.rewards[":id"].redeem.$post(
        { param: { id: rewardId } },
        {
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": request.idempotencyKey,
          },
          init: {
            body: JSON.stringify({
              redemptionId: request.redemptionId,
              entryId: request.entryId,
              encryptedSnapshot: request.encryptedSnapshot,
              encryptedActivityMeta: request.encryptedActivityMeta,
            }),
          },
        },
      );
      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(response, `Failed to redeem reward (${response.status}).`),
        );
      }
      return v.parse(redemptionActionSchema, await response.json());
    },

    async fulfillRedemption(
      redemptionId: string,
      request: FulfillRedemptionRequest,
    ): Promise<RedemptionActionResponseDto> {
      const response: Response = await rpc.api.redemptions[":id"].fulfill.$post(
        { param: { id: redemptionId } },
        {
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": request.idempotencyKey,
          },
          init: {
            body: JSON.stringify({
              encryptedResolvedNote: request.encryptedResolvedNote,
            }),
          },
        },
      );
      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(response, `Failed to fulfill redemption (${response.status}).`),
        );
      }
      return v.parse(redemptionActionSchema, await response.json());
    },

    async refundRedemption(
      redemptionId: string,
      request: RefundRedemptionRequest,
    ): Promise<RedemptionActionResponseDto> {
      const response: Response = await rpc.api.redemptions[":id"].refund.$post(
        { param: { id: redemptionId } },
        {
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": request.idempotencyKey,
          },
          init: {
            body: JSON.stringify({
              entryId: request.entryId,
              encryptedResolvedNote: request.encryptedResolvedNote,
              encryptedActivityMeta: request.encryptedActivityMeta,
            }),
          },
        },
      );
      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(response, `Failed to refund redemption (${response.status}).`),
        );
      }
      return v.parse(redemptionActionSchema, await response.json());
    },
  };
}
