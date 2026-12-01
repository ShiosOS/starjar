import type {
  ActivityEntry,
  ActivityReaction,
  PointAdjustmentKind,
} from "../../shared/domain/activity/activity-entry";
import type { HouseholdSnapshot } from "../../shared/domain/household/household";
import type { MemberSlot } from "../../shared/domain/household/member-slot";
import type { CipherEnvelope } from "../../shared/domain/privacy/cipher-envelope";
import { DomainError } from "../../shared/domain/shared/errors";
import { adjustPointsResponseSchema } from "../../shared/contracts/wire-schemas";
import type { HouseholdUnitOfWork } from "./household-repository";
import { requireInitializedHousehold, runIdempotentCommand } from "./idempotent-command";

const DEFAULT_ACTIVITY_LIMIT = 30;
const MAX_ACTIVITY_LIMIT = 100;

export interface AdjustPointsCommand {
  readonly actor: MemberSlot;
  readonly kind: PointAdjustmentKind;
  readonly amount: number;
  readonly entryId: string;
  readonly encryptedMeta: CipherEnvelope | null;
  readonly idempotencyKey: string;
}

export interface ReversePointAdjustmentCommand {
  readonly actor: MemberSlot;
  readonly targetEntryId: string;
  readonly entryId: string;
  readonly encryptedMeta: CipherEnvelope | null;
  readonly idempotencyKey: string;
}

export interface AdjustPointsResult {
  readonly household: HouseholdSnapshot;
  readonly entry: ActivityEntry;
  readonly replayed: boolean;
}

export interface SetActivityReactionCommand {
  readonly actor: MemberSlot;
  readonly entryId: string;
  readonly reaction: ActivityReaction | null;
}

export interface SetActivityReactionResult {
  readonly entry: ActivityEntry;
  readonly version: number;
}

export interface ActivityPageDto {
  readonly entries: readonly ActivityEntry[];
  readonly hasMore: boolean;
}

export function adjustPoints(
  uow: HouseholdUnitOfWork,
  command: AdjustPointsCommand,
  nowMs: number,
): AdjustPointsResult {
  return runIdempotentCommand(uow, {
    idempotencyKey: command.idempotencyKey,
    actor: command.actor,
    nowMs,
    schema: adjustPointsResponseSchema,
    execute(repo, household) {
      const newEntry = household.adjustPoints({
        actor: command.actor,
        kind: command.kind,
        amount: command.amount,
        entryId: command.entryId,
        encryptedMeta: command.encryptedMeta,
        nowMs,
      });
      repo.save(household);
      const savedEntry = repo.appendActivity(newEntry);
      return {
        household: household.toSnapshot(),
        entry: savedEntry,
      };
    },
  });
}

export function reversePointAdjustment(
  uow: HouseholdUnitOfWork,
  command: ReversePointAdjustmentCommand,
  nowMs: number,
): AdjustPointsResult {
  return runIdempotentCommand(uow, {
    idempotencyKey: command.idempotencyKey,
    actor: command.actor,
    nowMs,
    schema: adjustPointsResponseSchema,
    execute(repo, household) {
      household.assertAssigner(command.actor);

      const target = repo.getActivityEntry(command.targetEntryId);
      if (
        target === null ||
        (target.entryType !== "bonus_awarded" && target.entryType !== "points_deducted")
      ) {
        throw new DomainError(
          "INVALID_STATE_TRANSITION",
          "Only bonus or deduction entries can be reversed.",
        );
      }
      if (target.refId !== null) {
        throw new DomainError(
          "INVALID_STATE_TRANSITION",
          "A reversal entry cannot be reversed again.",
        );
      }
      if (repo.hasReversalForEntry(target.id)) {
        throw new DomainError(
          "INVALID_STATE_TRANSITION",
          "This adjustment has already been reversed.",
        );
      }

      const oppositeKind: PointAdjustmentKind =
        target.entryType === "bonus_awarded" ? "deduction" : "bonus";
      const newEntry = household.adjustPoints({
        actor: command.actor,
        kind: oppositeKind,
        amount: Math.abs(target.delta),
        entryId: command.entryId,
        refId: target.id,
        encryptedMeta: command.encryptedMeta,
        nowMs,
      });
      repo.save(household);
      const savedEntry = repo.appendActivity(newEntry);
      return {
        household: household.toSnapshot(),
        entry: savedEntry,
      };
    },
  });
}

export function setActivityReaction(
  uow: HouseholdUnitOfWork,
  command: SetActivityReactionCommand,
  nowMs: number,
): SetActivityReactionResult {
  return uow.run((repo) => {
    const household = requireInitializedHousehold(repo);
    const existing = repo.getActivityEntry(command.entryId);
    if (existing === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Activity entry not found.");
    }
    repo.setActivityReaction(existing.id, command.actor, command.reaction, nowMs);
    household.touchVersion(nowMs);
    repo.save(household);
    const remaining = existing.reactions.filter((record) => record.memberSlot !== command.actor);
    const updatedReactions =
      command.reaction === null
        ? remaining
        : [
            ...remaining,
            { memberSlot: command.actor, reaction: command.reaction, updatedAt: nowMs },
          ].sort((a, b) => a.updatedAt - b.updatedAt || a.memberSlot.localeCompare(b.memberSlot));
    return {
      entry: { ...existing, reactions: updatedReactions },
      version: household.toSnapshot().version,
    };
  });
}

export function listActivity(
  uow: HouseholdUnitOfWork,
  limit = DEFAULT_ACTIVITY_LIMIT,
  beforeSeq?: number,
): ActivityPageDto {
  const clampedLimit = Math.max(1, Math.min(MAX_ACTIVITY_LIMIT, Math.trunc(limit)));
  return uow.run((repo) => {
    const rows = repo.listActivity(clampedLimit + 1, beforeSeq);
    const hasMore = rows.length > clampedLimit;
    return {
      entries: hasMore ? rows.slice(0, clampedLimit) : rows,
      hasMore,
    };
  });
}
