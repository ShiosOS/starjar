import type {
  ActivityEntry,
  PointAdjustmentKind,
} from "../../shared/domain/activity/activity-entry";
import type { HouseholdSnapshot } from "../../shared/domain/household/household";
import type { PartnerSlot } from "../../shared/domain/household/partner-slot";
import type { CipherEnvelope } from "../../shared/domain/privacy/cipher-envelope";
import { adjustPointsResponseSchema } from "../../shared/contracts/wire-schemas";
import type { HouseholdUnitOfWork } from "./household-repository";
import { runIdempotentCommand } from "./idempotent-command";

const DEFAULT_ACTIVITY_LIMIT = 30;
const MAX_ACTIVITY_LIMIT = 100;

export interface AdjustPointsCommand {
  readonly actor: PartnerSlot;
  readonly kind: PointAdjustmentKind;
  readonly amount: number;
  readonly entryId: string;
  readonly encryptedMeta: CipherEnvelope | null;
  readonly idempotencyKey: string;
}

export interface AdjustPointsResult {
  readonly household: HouseholdSnapshot;
  readonly entry: ActivityEntry;
  readonly replayed: boolean;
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
