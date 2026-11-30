import type { ActivityEntry } from "../../domain/activity/activity-entry";
import type { HouseholdSnapshot } from "../../domain/household/household";
import type { PartnerSlot } from "../../domain/household/partner-slot";
import type { CipherEnvelope } from "../../domain/privacy/cipher-envelope";
import { Redemption, type RedemptionSnapshot } from "../../domain/rewards/redemption";
import { Reward, type RewardSnapshot } from "../../domain/rewards/reward";
import { DomainError } from "../../domain/shared/errors";
import type { HouseholdUnitOfWork } from "../household/household-repository";

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

export interface CreateRewardCommand {
  readonly actor: PartnerSlot;
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly cost: number;
  readonly stockRemaining: number | null;
  readonly cooldownHours: number | null;
}

export interface UpdateRewardCommand {
  readonly actor: PartnerSlot;
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly cost: number;
  readonly stockRemaining: number | null;
  readonly cooldownHours: number | null;
  readonly active: boolean;
}

export interface RedeemRewardCommand {
  readonly actor: PartnerSlot;
  readonly rewardId: string;
  readonly redemptionId: string;
  readonly entryId: string;
  readonly encryptedSnapshot: CipherEnvelope;
  readonly encryptedActivityMeta: CipherEnvelope | null;
  readonly idempotencyKey: string;
}

export interface FulfillRedemptionCommand {
  readonly actor: PartnerSlot;
  readonly redemptionId: string;
  readonly encryptedResolvedNote: CipherEnvelope | null;
  readonly idempotencyKey: string;
}

export interface RefundRedemptionCommand {
  readonly actor: PartnerSlot;
  readonly redemptionId: string;
  readonly entryId: string;
  readonly encryptedResolvedNote: CipherEnvelope | null;
  readonly encryptedActivityMeta: CipherEnvelope | null;
  readonly idempotencyKey: string;
}

export interface ShopDto {
  readonly rewards: readonly RewardSnapshot[];
  readonly redemptions: readonly RedemptionSnapshot[];
}

export interface RewardMutationDto {
  readonly reward: RewardSnapshot;
  readonly version: number;
}

export interface RedemptionActionResult {
  readonly household: HouseholdSnapshot;
  readonly reward: RewardSnapshot | null;
  readonly redemption: RedemptionSnapshot;
  readonly entry: ActivityEntry | null;
  readonly replayed: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isCipherEnvelope(value: unknown): value is CipherEnvelope {
  return (
    isRecord(value) &&
    value["v"] === 1 &&
    typeof value["iv"] === "string" &&
    typeof value["ct"] === "string"
  );
}

function isHouseholdSnapshot(value: unknown): value is HouseholdSnapshot {
  return (
    isRecord(value) &&
    (value["assignerSlot"] === "partner_a" || value["assignerSlot"] === "partner_b") &&
    typeof value["balance"] === "number" &&
    typeof value["keyFingerprint"] === "string" &&
    isCipherEnvelope(value["encryptedProfile"]) &&
    typeof value["timezone"] === "string" &&
    typeof value["version"] === "number" &&
    typeof value["updatedAt"] === "number"
  );
}

function isRewardSnapshot(value: unknown): value is RewardSnapshot {
  return (
    isRecord(value) &&
    typeof value["id"] === "string" &&
    isCipherEnvelope(value["encryptedPayload"]) &&
    typeof value["cost"] === "number" &&
    typeof value["active"] === "boolean" &&
    typeof value["sortOrder"] === "number"
  );
}

function isRedemptionSnapshot(value: unknown): value is RedemptionSnapshot {
  return (
    isRecord(value) &&
    typeof value["id"] === "string" &&
    typeof value["rewardId"] === "string" &&
    isCipherEnvelope(value["encryptedSnapshot"]) &&
    typeof value["cost"] === "number" &&
    typeof value["status"] === "string" &&
    (value["redeemedBy"] === "partner_a" || value["redeemedBy"] === "partner_b")
  );
}

function isActivityEntry(value: unknown): value is ActivityEntry {
  return (
    isRecord(value) &&
    typeof value["seq"] === "number" &&
    typeof value["id"] === "string" &&
    typeof value["entryType"] === "string" &&
    typeof value["delta"] === "number" &&
    typeof value["balanceAfter"] === "number"
  );
}

function parseCachedRedemptionAction(json: string): {
  readonly household: HouseholdSnapshot;
  readonly reward: RewardSnapshot | null;
  readonly redemption: RedemptionSnapshot;
  readonly entry: ActivityEntry | null;
} | null {
  try {
    const parsed: unknown = JSON.parse(json);
    if (
      !isRecord(parsed) ||
      !isHouseholdSnapshot(parsed["household"]) ||
      !isRedemptionSnapshot(parsed["redemption"])
    ) {
      return null;
    }
    const rawReward = parsed["reward"];
    if (rawReward !== null && !isRewardSnapshot(rawReward)) {
      return null;
    }
    const rawEntry = parsed["entry"];
    if (rawEntry !== null && !isActivityEntry(rawEntry)) {
      return null;
    }
    return {
      household: parsed["household"],
      reward: rawReward,
      redemption: parsed["redemption"],
      entry: rawEntry,
    };
  } catch {
    return null;
  }
}

export function listShop(uow: HouseholdUnitOfWork, includeInactive = false): ShopDto {
  return uow.run((repo) => ({
    rewards: repo.listRewards(includeInactive).map((reward) => reward.toSnapshot()),
    redemptions: repo.listRedemptions(50).map((redemption) => redemption.toSnapshot()),
  }));
}

export function createReward(
  uow: HouseholdUnitOfWork,
  command: CreateRewardCommand,
  nowMs: number,
): RewardMutationDto {
  return uow.run((repo) => {
    const household = repo.get();
    if (household === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Household has not been initialized.");
    }
    household.assertAssigner(command.actor);
    if (repo.getReward(command.id) !== null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "A reward with this ID already exists.");
    }

    const reward = Reward.create({
      id: command.id,
      encryptedPayload: command.encryptedPayload,
      cost: command.cost,
      stockRemaining: command.stockRemaining,
      cooldownHours: command.cooldownHours,
      sortOrder: repo.nextRewardSortOrder(),
      nowMs,
    });
    repo.saveReward(reward);
    household.touchVersion(nowMs);
    repo.save(household);

    return {
      reward: reward.toSnapshot(),
      version: household.toSnapshot().version,
    };
  });
}

export function updateReward(
  uow: HouseholdUnitOfWork,
  command: UpdateRewardCommand,
  nowMs: number,
): RewardMutationDto {
  return uow.run((repo) => {
    const household = repo.get();
    if (household === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Household has not been initialized.");
    }
    household.assertAssigner(command.actor);

    const reward = repo.getReward(command.id);
    if (reward === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Reward not found.");
    }

    reward.update({
      encryptedPayload: command.encryptedPayload,
      cost: command.cost,
      stockRemaining: command.stockRemaining,
      cooldownHours: command.cooldownHours,
      active: command.active,
      nowMs,
    });
    repo.saveReward(reward);
    household.touchVersion(nowMs);
    repo.save(household);

    return {
      reward: reward.toSnapshot(),
      version: household.toSnapshot().version,
    };
  });
}

export function redeemReward(
  uow: HouseholdUnitOfWork,
  command: RedeemRewardCommand,
  nowMs: number,
): RedemptionActionResult {
  const idempotencyKey = command.idempotencyKey.trim();
  if (idempotencyKey.length === 0 || idempotencyKey.length > 128) {
    throw new DomainError("INVALID_INPUT", "Idempotency-Key header is required.");
  }

  return uow.run((repo) => {
    repo.pruneIdempotencyKeys(nowMs - IDEMPOTENCY_TTL_MS);

    const existing = repo.getIdempotentResult(idempotencyKey, command.actor);
    if (existing !== null) {
      const cached = parseCachedRedemptionAction(existing.responseJson);
      if (cached !== null) {
        return { ...cached, replayed: true };
      }
    }

    const household = repo.get();
    if (household === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Household has not been initialized.");
    }
    household.assertEarner(command.actor);

    const reward = repo.getReward(command.rewardId);
    if (reward === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Reward not found.");
    }

    const rewardBefore = reward.toSnapshot();
    reward.recordRedemption(nowMs);

    const newEntry = household.redeemRewardPoints({
      actor: command.actor,
      cost: rewardBefore.cost,
      redemptionId: command.redemptionId,
      entryId: command.entryId,
      encryptedMeta: command.encryptedActivityMeta,
      nowMs,
    });

    const redemption = Redemption.createPending({
      id: command.redemptionId,
      rewardId: rewardBefore.id,
      encryptedSnapshot: command.encryptedSnapshot,
      cost: rewardBefore.cost,
      redeemedBy: command.actor,
      nowMs,
    });

    repo.saveReward(reward);
    repo.saveRedemption(redemption);
    repo.save(household);
    const savedEntry = repo.appendActivity(newEntry);

    const payload = {
      household: household.toSnapshot(),
      reward: reward.toSnapshot(),
      redemption: redemption.toSnapshot(),
      entry: savedEntry,
    };

    repo.saveIdempotentResult(idempotencyKey, command.actor, 201, JSON.stringify(payload), nowMs);

    return { ...payload, replayed: false };
  });
}

export function fulfillRedemption(
  uow: HouseholdUnitOfWork,
  command: FulfillRedemptionCommand,
  nowMs: number,
): RedemptionActionResult {
  const idempotencyKey = command.idempotencyKey.trim();
  if (idempotencyKey.length === 0 || idempotencyKey.length > 128) {
    throw new DomainError("INVALID_INPUT", "Idempotency-Key header is required.");
  }

  return uow.run((repo) => {
    repo.pruneIdempotencyKeys(nowMs - IDEMPOTENCY_TTL_MS);

    const existing = repo.getIdempotentResult(idempotencyKey, command.actor);
    if (existing !== null) {
      const cached = parseCachedRedemptionAction(existing.responseJson);
      if (cached !== null) {
        return { ...cached, replayed: true };
      }
    }

    const household = repo.get();
    if (household === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Household has not been initialized.");
    }
    household.assertAssigner(command.actor);

    const redemption = repo.getRedemption(command.redemptionId);
    if (redemption === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Redemption not found.");
    }

    redemption.fulfill(command.encryptedResolvedNote, nowMs);
    household.touchVersion(nowMs);
    repo.saveRedemption(redemption);
    repo.save(household);

    const reward = repo.getReward(redemption.toSnapshot().rewardId);
    const payload = {
      household: household.toSnapshot(),
      reward: reward?.toSnapshot() ?? null,
      redemption: redemption.toSnapshot(),
      entry: null,
    };

    repo.saveIdempotentResult(idempotencyKey, command.actor, 200, JSON.stringify(payload), nowMs);

    return { ...payload, replayed: false };
  });
}

export function refundRedemption(
  uow: HouseholdUnitOfWork,
  command: RefundRedemptionCommand,
  nowMs: number,
): RedemptionActionResult {
  const idempotencyKey = command.idempotencyKey.trim();
  if (idempotencyKey.length === 0 || idempotencyKey.length > 128) {
    throw new DomainError("INVALID_INPUT", "Idempotency-Key header is required.");
  }

  return uow.run((repo) => {
    repo.pruneIdempotencyKeys(nowMs - IDEMPOTENCY_TTL_MS);

    const existing = repo.getIdempotentResult(idempotencyKey, command.actor);
    if (existing !== null) {
      const cached = parseCachedRedemptionAction(existing.responseJson);
      if (cached !== null) {
        return { ...cached, replayed: true };
      }
    }

    const household = repo.get();
    if (household === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Household has not been initialized.");
    }
    household.assertAssigner(command.actor);

    const redemption = repo.getRedemption(command.redemptionId);
    if (redemption === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Redemption not found.");
    }

    const redemptionBefore = redemption.toSnapshot();
    redemption.refund(command.encryptedResolvedNote, nowMs);

    const reward = repo.getReward(redemptionBefore.rewardId);
    if (reward !== null) {
      reward.restoreStockOnRefund(nowMs);
      repo.saveReward(reward);
    }

    const newEntry = household.refundRewardPoints({
      actor: command.actor,
      cost: redemptionBefore.cost,
      redemptionId: redemptionBefore.id,
      entryId: command.entryId,
      encryptedMeta: command.encryptedActivityMeta,
      nowMs,
    });

    repo.saveRedemption(redemption);
    repo.save(household);
    const savedEntry = repo.appendActivity(newEntry);

    const payload = {
      household: household.toSnapshot(),
      reward: reward?.toSnapshot() ?? null,
      redemption: redemption.toSnapshot(),
      entry: savedEntry,
    };

    repo.saveIdempotentResult(idempotencyKey, command.actor, 200, JSON.stringify(payload), nowMs);

    return { ...payload, replayed: false };
  });
}
