import type { ActivityEntry } from "../../shared/domain/activity/activity-entry";
import {
  Household,
  type HouseholdSnapshot,
  type RoleSwapBalanceMode,
} from "../../shared/domain/household/household";
import type { MemberSlot } from "../../shared/domain/household/member-slot";
import type { CipherEnvelope } from "../../shared/domain/privacy/cipher-envelope";
import type { QuestSnapshot } from "../../shared/domain/quests/quest";
import type { RedemptionSnapshot } from "../../shared/domain/rewards/redemption";
import type { RewardSnapshot } from "../../shared/domain/rewards/reward";
import type { HouseRuleSnapshot } from "../../shared/domain/rules/house-rule";
import { DomainError } from "../../shared/domain/shared/errors";
import type { CustomThemeSnapshot } from "../../shared/domain/themes/custom-theme";
import { swapRolesResponseSchema } from "../../shared/contracts/wire-schemas";
import type { HouseholdUnitOfWork } from "./household-repository";
import { requireInitializedHousehold, runIdempotentCommand } from "./idempotent-command";

const DEFAULT_SYNC_ACTIVITY_LIMIT = 30;
const MAX_SYNC_ACTIVITY_LIMIT = 100;
const SYNC_REDEMPTIONS_LIMIT = 50;

export type HouseholdStateDto =
  | { readonly initialized: false }
  | { readonly initialized: true; readonly household: HouseholdSnapshot };

export type SyncStateResult =
  | { readonly initialized: false }
  | {
      readonly initialized: true;
      readonly household: HouseholdSnapshot;
      readonly quests: readonly QuestSnapshot[];
      readonly rules: readonly HouseRuleSnapshot[];
      readonly rewards: readonly RewardSnapshot[];
      readonly redemptions: readonly RedemptionSnapshot[];
      readonly themes: readonly CustomThemeSnapshot[];
      readonly activity: {
        readonly entries: readonly ActivityEntry[];
        readonly hasMore: boolean;
      };
    };

export interface GetSyncStateOptions {
  readonly includeArchivedQuests?: boolean;
  readonly includeInactiveRewards?: boolean;
  readonly activityLimit?: number;
}

export interface InitializeHouseholdCommand {
  readonly assignerSlot: MemberSlot;
  readonly keyFingerprint: string;
  readonly encryptedProfile: CipherEnvelope;
  readonly timezone: string;
}

export interface UpdateHouseholdProfileCommand {
  readonly actor: MemberSlot;
  readonly encryptedProfile: CipherEnvelope;
  readonly timezone?: string;
}

export interface SetPauseModeCommand {
  readonly actor: MemberSlot;
  readonly paused: boolean;
}

export interface SetPinnedRewardCommand {
  readonly actor: MemberSlot;
  readonly rewardId: string | null;
}

export interface SwapRolesCommand {
  readonly actor: MemberSlot;
  readonly balanceMode: RoleSwapBalanceMode;
  readonly resetEntryId: string;
  readonly swapEntryId: string;
  readonly idempotencyKey: string;
}

export interface SwapRolesResult {
  readonly household: HouseholdSnapshot;
  readonly entries: readonly ActivityEntry[];
  readonly replayed: boolean;
}

export function getSyncState(
  uow: HouseholdUnitOfWork,
  nowMs: number,
  options: GetSyncStateOptions = {},
): SyncStateResult {
  const includeArchivedQuests = options.includeArchivedQuests ?? false;
  const includeInactiveRewards = options.includeInactiveRewards ?? false;
  const rawLimit = options.activityLimit;
  const normalizedLimit =
    rawLimit !== undefined && Number.isFinite(rawLimit) ? rawLimit : DEFAULT_SYNC_ACTIVITY_LIMIT;
  const clampedActivityLimit = Math.max(
    1,
    Math.min(MAX_SYNC_ACTIVITY_LIMIT, Math.trunc(normalizedLimit)),
  );

  return uow.run((repo) => {
    const household = repo.get();
    if (household === null) {
      return { initialized: false };
    }

    const snapshot = household.toSnapshot();
    const paused = snapshot.pausedAt !== null;
    const quests = repo.listQuests(includeArchivedQuests);
    for (const quest of quests) {
      if (quest.syncCycle(nowMs, snapshot.timezone, paused)) {
        repo.saveQuest(quest);
      }
    }

    const activityRows = repo.listActivity(clampedActivityLimit + 1);
    const hasMore = activityRows.length > clampedActivityLimit;

    return {
      initialized: true,
      household: snapshot,
      quests: quests.map((quest) => quest.toSnapshot()),
      rules: repo.listHouseRules().map((rule) => rule.toSnapshot()),
      rewards: repo.listRewards(includeInactiveRewards).map((reward) => reward.toSnapshot()),
      redemptions: repo
        .listRedemptions(SYNC_REDEMPTIONS_LIMIT)
        .map((redemption) => redemption.toSnapshot()),
      themes: repo.listCustomThemes(),
      activity: {
        entries: activityRows.slice(0, clampedActivityLimit),
        hasMore,
      },
    };
  });
}

export function initializeHousehold(
  uow: HouseholdUnitOfWork,
  command: InitializeHouseholdCommand,
  nowMs: number,
): HouseholdStateDto {
  return uow.run((repo) => {
    if (repo.get() !== null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Household is already initialized.");
    }
    const household = Household.initialize({
      assignerSlot: command.assignerSlot,
      keyFingerprint: command.keyFingerprint,
      encryptedProfile: command.encryptedProfile,
      timezone: command.timezone,
      nowMs,
    });
    repo.save(household);
    return { initialized: true, household: household.toSnapshot() };
  });
}

export function updateHouseholdProfile(
  uow: HouseholdUnitOfWork,
  command: UpdateHouseholdProfileCommand,
  nowMs: number,
): HouseholdStateDto {
  return uow.run((repo) => {
    const household = requireInitializedHousehold(repo);
    household.updateProfile(command.actor, command.encryptedProfile, command.timezone, nowMs);
    repo.save(household);
    return { initialized: true, household: household.toSnapshot() };
  });
}

export function setPauseMode(
  uow: HouseholdUnitOfWork,
  command: SetPauseModeCommand,
  nowMs: number,
): HouseholdStateDto {
  return uow.run((repo) => {
    const household = requireInitializedHousehold(repo);
    const before = household.toSnapshot();
    household.setPaused(command.actor, command.paused, nowMs);
    repo.save(household);

    if (before.pausedAt !== null && !command.paused) {
      const quests = repo.listQuests(false);
      for (const quest of quests) {
        if (quest.resumeFromPause(before.pausedAt, nowMs, before.timezone)) {
          repo.saveQuest(quest);
        }
      }
    }

    return { initialized: true, household: household.toSnapshot() };
  });
}

export function setPinnedReward(
  uow: HouseholdUnitOfWork,
  command: SetPinnedRewardCommand,
  nowMs: number,
): HouseholdStateDto {
  return uow.run((repo) => {
    const household = requireInitializedHousehold(repo);
    if (command.rewardId !== null) {
      const reward = repo.getReward(command.rewardId);
      if (!reward?.toSnapshot().active) {
        throw new DomainError(
          "INVALID_STATE_TRANSITION",
          "Pinned reward must be an active reward.",
        );
      }
    }
    household.setPinnedReward(command.rewardId, nowMs);
    repo.save(household);
    return { initialized: true, household: household.toSnapshot() };
  });
}

export function swapRoles(
  uow: HouseholdUnitOfWork,
  command: SwapRolesCommand,
  nowMs: number,
): SwapRolesResult {
  return runIdempotentCommand(uow, {
    idempotencyKey: command.idempotencyKey,
    actor: command.actor,
    nowMs,
    schema: swapRolesResponseSchema,
    execute(repo, household) {
      const newEntries = household.swapRoles({
        actor: command.actor,
        balanceMode: command.balanceMode,
        resetEntryId: command.resetEntryId,
        swapEntryId: command.swapEntryId,
        nowMs,
      });
      repo.save(household);
      const savedEntries = newEntries.map((entry) => repo.appendActivity(entry));
      return {
        household: household.toSnapshot(),
        entries: savedEntries,
      };
    },
  });
}
