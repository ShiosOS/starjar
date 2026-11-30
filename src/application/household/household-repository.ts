import type { ActivityEntry, NewActivityEntry } from "../../domain/activity/activity-entry";
import type { Household } from "../../domain/household/household";
import type { PartnerSlot } from "../../domain/household/partner-slot";
import type { PushSubscriptionRecord } from "../../domain/notifications/notification-event";
import type { Quest } from "../../domain/quests/quest";
import type { Redemption } from "../../domain/rewards/redemption";
import type { Reward } from "../../domain/rewards/reward";

export interface StoredIdempotencyRecord {
  readonly statusCode: number;
  readonly responseJson: string;
}

export interface HouseholdRepository {
  get(): Household | null;
  save(household: Household): void;
  appendActivity(entry: NewActivityEntry): ActivityEntry;
  listActivity(limit: number, beforeSeq?: number): readonly ActivityEntry[];
  listQuests(includeArchived?: boolean): readonly Quest[];
  getQuest(id: string): Quest | null;
  saveQuest(quest: Quest): void;
  nextQuestSortOrder(): number;
  listRewards(includeInactive?: boolean): readonly Reward[];
  getReward(id: string): Reward | null;
  saveReward(reward: Reward): void;
  nextRewardSortOrder(): number;
  listRedemptions(limit?: number): readonly Redemption[];
  getRedemption(id: string): Redemption | null;
  saveRedemption(redemption: Redemption): void;
  listPushSubscriptions(partnerSlot?: PartnerSlot): readonly PushSubscriptionRecord[];
  upsertPushSubscription(subscription: PushSubscriptionRecord): void;
  deletePushSubscription(endpoint: string, partnerSlot?: PartnerSlot): void;
  getIdempotentResult(key: string, actor: PartnerSlot): StoredIdempotencyRecord | null;
  saveIdempotentResult(
    key: string,
    actor: PartnerSlot,
    statusCode: number,
    responseJson: string,
    nowMs: number,
  ): void;
  pruneIdempotencyKeys(olderThanMs: number): void;
}

export interface HouseholdUnitOfWork {
  run<T>(work: (repository: HouseholdRepository) => T): T;
}
