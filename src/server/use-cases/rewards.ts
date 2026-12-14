import type { ActivityEntry } from "../../shared/domain/activity/activity-entry";
import type { HouseholdSnapshot } from "../../shared/domain/household/household";
import type { MemberSlot } from "../../shared/domain/household/member-slot";
import type { CipherEnvelope } from "../../shared/domain/privacy/cipher-envelope";
import { Redemption, type RedemptionSnapshot } from "../../shared/domain/rewards/redemption";
import { Reward, type RewardSnapshot } from "../../shared/domain/rewards/reward";
import { DomainError } from "../../shared/domain/shared/errors";
import { redemptionActionResponseSchema } from "../../shared/contracts/wire-schemas";
import type { HouseholdUnitOfWork } from "./household-repository";
import { requireInitializedHousehold, runIdempotentCommand } from "./idempotent-command";

export interface CreateRewardCommand {
  readonly actor: MemberSlot;
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly cost: number;
  readonly stockRemaining: number | null;
  readonly cooldownHours: number | null;
}

export interface UpdateRewardCommand {
  readonly actor: MemberSlot;
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly cost: number;
  readonly stockRemaining: number | null;
  readonly cooldownHours: number | null;
  readonly active: boolean;
}

export interface RedeemRewardCommand {
  readonly actor: MemberSlot;
  readonly actorMemberId?: string;
  readonly rewardId: string;
  readonly redemptionId: string;
  readonly entryId: string;
  readonly encryptedSnapshot: CipherEnvelope;
  readonly encryptedActivityMeta: CipherEnvelope | null;
  readonly idempotencyKey: string;
}

export interface FulfillRedemptionCommand {
  readonly actor: MemberSlot;
  readonly redemptionId: string;
  readonly encryptedResolvedNote: CipherEnvelope | null;
  readonly idempotencyKey: string;
}

export interface RefundRedemptionCommand {
  readonly actor: MemberSlot;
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
    const household = requireInitializedHousehold(repo);
    household.assertAssigner(command.actor);
    const rewardId = command.id.trim();
    if (repo.getReward(rewardId) !== null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "A reward with this ID already exists.");
    }

    const reward = Reward.create({
      id: rewardId,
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
    const household = requireInitializedHousehold(repo);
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
    if (!command.active) {
      household.clearPinnedRewardIfMatches(reward.toSnapshot().id);
    }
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
  return runIdempotentCommand(uow, {
    idempotencyKey: command.idempotencyKey,
    actor: command.actor,
    nowMs,
    schema: redemptionActionResponseSchema,
    execute(repo, household) {
      household.assertEarner(command.actor);
      const redemptionId = command.redemptionId.trim();
      if (redemptionId.length === 0) {
        throw new DomainError("INVALID_INPUT", "Redemption ID must be non-empty.");
      }
      if (repo.getRedemption(redemptionId) !== null) {
        throw new DomainError(
          "INVALID_STATE_TRANSITION",
          "A redemption with this ID already exists.",
        );
      }

      const reward = repo.getReward(command.rewardId);
      if (reward === null) {
        throw new DomainError("INVALID_STATE_TRANSITION", "Reward not found.");
      }

      const rewardBefore = reward.toSnapshot();
      reward.recordRedemption(nowMs);

      const newEntry = household.redeemRewardPoints({
        actor: command.actor,
        cost: rewardBefore.cost,
        redemptionId,
        entryId: command.entryId,
        encryptedMeta: command.encryptedActivityMeta,
        nowMs,
      });

      const redemption = Redemption.createPending({
        id: redemptionId,
        rewardId: rewardBefore.id,
        encryptedSnapshot: command.encryptedSnapshot,
        cost: rewardBefore.cost,
        redeemedBy: command.actor,
        ...(command.actorMemberId !== undefined
          ? { redeemedByMemberId: command.actorMemberId }
          : {}),
        nowMs,
      });

      household.clearPinnedRewardIfMatches(reward.toSnapshot().id);
      repo.saveReward(reward);
      repo.saveRedemption(redemption);
      repo.save(household);
      const savedEntry = repo.appendActivity(newEntry);

      return {
        household: household.toSnapshot(),
        reward: reward.toSnapshot(),
        redemption: redemption.toSnapshot(),
        entry: savedEntry,
      };
    },
  });
}

export function fulfillRedemption(
  uow: HouseholdUnitOfWork,
  command: FulfillRedemptionCommand,
  nowMs: number,
): RedemptionActionResult {
  return runIdempotentCommand(uow, {
    idempotencyKey: command.idempotencyKey,
    actor: command.actor,
    nowMs,
    schema: redemptionActionResponseSchema,
    execute(repo, household) {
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
      return {
        household: household.toSnapshot(),
        reward: reward?.toSnapshot() ?? null,
        redemption: redemption.toSnapshot(),
        entry: null,
      };
    },
  });
}

export function refundRedemption(
  uow: HouseholdUnitOfWork,
  command: RefundRedemptionCommand,
  nowMs: number,
): RedemptionActionResult {
  return runIdempotentCommand(uow, {
    idempotencyKey: command.idempotencyKey,
    actor: command.actor,
    nowMs,
    schema: redemptionActionResponseSchema,
    execute(repo, household) {
      household.assertAssigner(command.actor);

      const redemption = repo.getRedemption(command.redemptionId);
      if (redemption === null) {
        throw new DomainError("INVALID_STATE_TRANSITION", "Redemption not found.");
      }

      const redemptionBefore = redemption.toSnapshot();
      redemption.refund(command.encryptedResolvedNote, nowMs);

      const reward = repo.getReward(redemptionBefore.rewardId);
      if (reward !== null) {
        reward.restoreStockOnRefund(nowMs, redemptionBefore.createdAt);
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

      return {
        household: household.toSnapshot(),
        reward: reward?.toSnapshot() ?? null,
        redemption: redemption.toSnapshot(),
        entry: savedEntry,
      };
    },
  });
}
