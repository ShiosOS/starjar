import type { ActivityEntry, NewActivityEntry } from "../../domain/activity/activity-entry";
import type { Household } from "../../domain/household/household";
import type { PartnerSlot } from "../../domain/household/partner-slot";

export interface StoredIdempotencyRecord {
  readonly statusCode: number;
  readonly responseJson: string;
}

export interface HouseholdRepository {
  get(): Household | null;
  save(household: Household): void;
  appendActivity(entry: NewActivityEntry): ActivityEntry;
  listActivity(limit: number, beforeSeq?: number): readonly ActivityEntry[];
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
