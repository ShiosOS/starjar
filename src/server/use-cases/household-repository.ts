import type {
  ActivityEntry,
  ActivityReaction,
  NewActivityEntry,
} from "../../shared/domain/activity/activity-entry";
import type { Household } from "../../shared/domain/household/household";
import type { MemberSlot } from "../../shared/domain/household/member-slot";
import type { Makeup } from "../../shared/domain/makeups/makeup";
import type { PushSubscriptionRecord } from "../../shared/domain/notifications/notification-event";
import type { Quest } from "../../shared/domain/quests/quest";
import type { Redemption } from "../../shared/domain/rewards/redemption";
import type { Reward } from "../../shared/domain/rewards/reward";
import type { HouseRule } from "../../shared/domain/rules/house-rule";
import type { CustomThemeSnapshot } from "../../shared/domain/themes/custom-theme";

export interface StoredIdempotencyRecord {
  readonly responseJson: string;
}

export interface HouseholdRepository {
  get(): Household | null;
  save(household: Household): void;
  appendActivity(entry: NewActivityEntry): ActivityEntry;
  listActivity(limit: number, beforeSeq?: number): readonly ActivityEntry[];
  getActivityEntry(id: string): ActivityEntry | null;
  hasReversalForEntry(targetEntryId: string): boolean;
  setActivityReaction(
    entryId: string,
    memberSlot: MemberSlot,
    reaction: ActivityReaction | null,
    nowMs: number,
  ): void;
  listQuests(includeArchived?: boolean): readonly Quest[];
  getQuest(id: string): Quest | null;
  saveQuest(quest: Quest): void;
  nextQuestSortOrder(): number;
  listHouseRules(): readonly HouseRule[];
  getHouseRule(id: string): HouseRule | null;
  saveHouseRule(rule: HouseRule): void;
  deleteHouseRule(id: string): boolean;
  nextHouseRuleSortOrder(): number;
  listMakeups(includeCleared?: boolean): readonly Makeup[];
  getMakeup(id: string): Makeup | null;
  saveMakeup(makeup: Makeup): void;
  listRewards(includeInactive?: boolean): readonly Reward[];
  getReward(id: string): Reward | null;
  saveReward(reward: Reward): void;
  nextRewardSortOrder(): number;
  listRedemptions(limit?: number): readonly Redemption[];
  getRedemption(id: string): Redemption | null;
  saveRedemption(redemption: Redemption): void;
  listCustomThemes(): CustomThemeSnapshot[];
  getCustomTheme(id: string): CustomThemeSnapshot | null;
  saveCustomTheme(theme: CustomThemeSnapshot): void;
  deleteCustomTheme(id: string): boolean;
  listPushSubscriptions(memberSlot?: MemberSlot): readonly PushSubscriptionRecord[];
  upsertPushSubscription(subscription: PushSubscriptionRecord): void;
  deletePushSubscription(endpoint: string, memberSlot?: MemberSlot): void;
  getIdempotentResult(key: string, actor: MemberSlot): StoredIdempotencyRecord | null;
  saveIdempotentResult(key: string, actor: MemberSlot, responseJson: string, nowMs: number): void;
  pruneIdempotencyKeys(olderThanMs: number): void;
}

export interface HouseholdUnitOfWork {
  run<T>(work: (repository: HouseholdRepository) => T): T;
}
