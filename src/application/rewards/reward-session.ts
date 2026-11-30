import {
  validateOptionalNote,
  validatePositivePointAmount,
} from "../../domain/activity/activity-entry";
import type { HouseholdSnapshot } from "../../domain/household/household";
import type { AadContext } from "../../domain/privacy/cipher-envelope";
import type { RedemptionSnapshot } from "../../domain/rewards/redemption";
import {
  validateRewardPayload,
  type RewardPayload,
  type RewardSnapshot,
} from "../../domain/rewards/reward";
import { activityMetaAad } from "../activity/activity-session";
import type { CipherPort } from "../privacy/crypto-port";
import type { RewardClientPort } from "./reward-client-port";

export interface DecryptedRewardItem {
  readonly reward: RewardSnapshot;
  readonly payload: RewardPayload;
}

export interface DecryptedRedemptionItem {
  readonly redemption: RedemptionSnapshot;
  readonly snapshot: RewardPayload;
  readonly resolvedNote: string | null;
}

export interface DecryptedShopView {
  readonly rewards: readonly DecryptedRewardItem[];
  readonly redemptions: readonly DecryptedRedemptionItem[];
}

export interface RewardDraftInput {
  readonly title: string;
  readonly description: string;
  readonly cost: number;
  readonly stockRemaining: number | null;
  readonly cooldownHours: number | null;
  readonly active: boolean;
}

export interface RewardSessionService {
  listShop(rawKey: Uint8Array, includeInactive?: boolean): Promise<DecryptedShopView>;
  createReward(rawKey: Uint8Array, input: RewardDraftInput): Promise<{ readonly version: number }>;
  updateReward(
    rawKey: Uint8Array,
    rewardId: string,
    input: RewardDraftInput,
  ): Promise<{ readonly version: number }>;
  redeemReward(
    rawKey: Uint8Array,
    item: DecryptedRewardItem,
  ): Promise<{ readonly household: HouseholdSnapshot }>;
  fulfillRedemption(
    rawKey: Uint8Array,
    redemptionId: string,
    note: string,
  ): Promise<{ readonly household: HouseholdSnapshot }>;
  refundRedemption(
    rawKey: Uint8Array,
    item: DecryptedRedemptionItem,
    note: string,
  ): Promise<{ readonly household: HouseholdSnapshot }>;
}

export function rewardPayloadAad(rewardId: string): AadContext {
  return { entity: "reward", id: rewardId, field: "payload" };
}

export function redemptionSnapshotAad(redemptionId: string): AadContext {
  return { entity: "redemption", id: redemptionId, field: "snapshot" };
}

export function redemptionResolvedNoteAad(redemptionId: string): AadContext {
  return { entity: "redemption", id: redemptionId, field: "resolved_note" };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseDecryptedRewardPayload(raw: unknown): RewardPayload {
  if (!isRecord(raw)) {
    return { title: "Encrypted Reward", description: "" };
  }
  const title = raw["title"];
  const description = raw["description"];
  if (typeof title !== "string" || title.trim().length === 0) {
    return { title: "Encrypted Reward", description: "" };
  }
  return {
    title,
    description: typeof description === "string" ? description : "",
  };
}

function extractNote(raw: unknown): string | null {
  if (!isRecord(raw)) {
    return null;
  }
  const value = raw["note"];
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

export function createRewardSessionService(deps: {
  readonly rewardClient: RewardClientPort;
  readonly cipher: CipherPort;
  readonly createId: () => string;
}): RewardSessionService {
  const { rewardClient, cipher, createId } = deps;

  return {
    async listShop(rawKey: Uint8Array, includeInactive = false): Promise<DecryptedShopView> {
      const shop = await rewardClient.listShop(includeInactive);
      const rewards: DecryptedRewardItem[] = [];
      for (const reward of shop.rewards) {
        let payload: RewardPayload;
        try {
          payload = parseDecryptedRewardPayload(
            await cipher.decryptJson(rawKey, rewardPayloadAad(reward.id), reward.encryptedPayload),
          );
        } catch {
          payload = { title: "Unable to decrypt reward", description: "" };
        }
        rewards.push({ reward, payload });
      }

      const redemptions: DecryptedRedemptionItem[] = [];
      for (const redemption of shop.redemptions) {
        let snapshot: RewardPayload;
        try {
          snapshot = parseDecryptedRewardPayload(
            await cipher.decryptJson(
              rawKey,
              redemptionSnapshotAad(redemption.id),
              redemption.encryptedSnapshot,
            ),
          );
        } catch {
          snapshot = { title: "Encrypted Redemption", description: "" };
        }

        let resolvedNote: string | null = null;
        if (redemption.resolvedNoteEnc !== null) {
          try {
            resolvedNote = extractNote(
              await cipher.decryptJson(
                rawKey,
                redemptionResolvedNoteAad(redemption.id),
                redemption.resolvedNoteEnc,
              ),
            );
          } catch {
            resolvedNote = null;
          }
        }
        redemptions.push({ redemption, snapshot, resolvedNote });
      }

      return { rewards, redemptions };
    },

    async createReward(
      rawKey: Uint8Array,
      input: RewardDraftInput,
    ): Promise<{ readonly version: number }> {
      const payload = validateRewardPayload({
        title: input.title,
        description: input.description,
      });
      const cost = validatePositivePointAmount(input.cost);
      const id = createId();
      const encryptedPayload = await cipher.encryptJson(rawKey, rewardPayloadAad(id), payload);

      const result = await rewardClient.createReward({
        id,
        encryptedPayload,
        cost,
        stockRemaining: input.stockRemaining,
        cooldownHours: input.cooldownHours,
      });
      return { version: result.version };
    },

    async updateReward(
      rawKey: Uint8Array,
      rewardId: string,
      input: RewardDraftInput,
    ): Promise<{ readonly version: number }> {
      const payload = validateRewardPayload({
        title: input.title,
        description: input.description,
      });
      const cost = validatePositivePointAmount(input.cost);
      const encryptedPayload = await cipher.encryptJson(
        rawKey,
        rewardPayloadAad(rewardId),
        payload,
      );

      const result = await rewardClient.updateReward(rewardId, {
        encryptedPayload,
        cost,
        stockRemaining: input.stockRemaining,
        cooldownHours: input.cooldownHours,
        active: input.active,
      });
      return { version: result.version };
    },

    async redeemReward(
      rawKey: Uint8Array,
      item: DecryptedRewardItem,
    ): Promise<{ readonly household: HouseholdSnapshot }> {
      const redemptionId = createId();
      const entryId = createId();
      const idempotencyKey = createId();
      const encryptedSnapshot = await cipher.encryptJson(
        rawKey,
        redemptionSnapshotAad(redemptionId),
        item.payload,
      );
      const encryptedActivityMeta = await cipher.encryptJson(rawKey, activityMetaAad(entryId), {
        note: item.payload.title,
      });

      const response = await rewardClient.redeemReward(item.reward.id, {
        redemptionId,
        entryId,
        encryptedSnapshot,
        encryptedActivityMeta,
        idempotencyKey,
      });
      return { household: response.household };
    },

    async fulfillRedemption(
      rawKey: Uint8Array,
      redemptionId: string,
      note: string,
    ): Promise<{ readonly household: HouseholdSnapshot }> {
      const cleanNote = validateOptionalNote(note);
      const idempotencyKey = createId();
      const encryptedResolvedNote =
        cleanNote === null
          ? null
          : await cipher.encryptJson(rawKey, redemptionResolvedNoteAad(redemptionId), {
              note: cleanNote,
            });

      const response = await rewardClient.fulfillRedemption(redemptionId, {
        encryptedResolvedNote,
        idempotencyKey,
      });
      return { household: response.household };
    },

    async refundRedemption(
      rawKey: Uint8Array,
      item: DecryptedRedemptionItem,
      note: string,
    ): Promise<{ readonly household: HouseholdSnapshot }> {
      const cleanNote = validateOptionalNote(note);
      const entryId = createId();
      const idempotencyKey = createId();
      const encryptedResolvedNote =
        cleanNote === null
          ? null
          : await cipher.encryptJson(rawKey, redemptionResolvedNoteAad(item.redemption.id), {
              note: cleanNote,
            });
      const activityNote =
        cleanNote === null ? item.snapshot.title : `${item.snapshot.title} — ${cleanNote}`;
      const encryptedActivityMeta = await cipher.encryptJson(rawKey, activityMetaAad(entryId), {
        note: activityNote,
      });

      const response = await rewardClient.refundRedemption(item.redemption.id, {
        entryId,
        encryptedResolvedNote,
        encryptedActivityMeta,
        idempotencyKey,
      });
      return { household: response.household };
    },
  };
}
