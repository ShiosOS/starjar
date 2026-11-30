import type { ActivityEntry, PointAdjustmentKind } from "../../domain/activity/activity-entry";
import type { HouseholdSnapshot } from "../../domain/household/household";
import type { PartnerSlot } from "../../domain/household/partner-slot";
import type { CipherEnvelope } from "../../domain/privacy/cipher-envelope";
import { DomainError } from "../../domain/shared/errors";
import type { HouseholdUnitOfWork } from "../household/household-repository";

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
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

function isActivityEntry(value: unknown): value is ActivityEntry {
  return (
    isRecord(value) &&
    typeof value["seq"] === "number" &&
    typeof value["id"] === "string" &&
    typeof value["entryType"] === "string" &&
    typeof value["delta"] === "number" &&
    typeof value["balanceAfter"] === "number" &&
    (value["actorSlot"] === "partner_a" || value["actorSlot"] === "partner_b") &&
    (value["refId"] === null || typeof value["refId"] === "string") &&
    (value["encryptedMeta"] === null || isCipherEnvelope(value["encryptedMeta"])) &&
    typeof value["createdAt"] === "number"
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

function parseCachedAdjustPayload(json: string): {
  readonly household: HouseholdSnapshot;
  readonly entry: ActivityEntry;
} | null {
  try {
    const parsed: unknown = JSON.parse(json);
    if (
      isRecord(parsed) &&
      isHouseholdSnapshot(parsed["household"]) &&
      isActivityEntry(parsed["entry"])
    ) {
      return { household: parsed["household"], entry: parsed["entry"] };
    }
    return null;
  } catch {
    return null;
  }
}

export function adjustPoints(
  uow: HouseholdUnitOfWork,
  command: AdjustPointsCommand,
  nowMs: number,
): AdjustPointsResult {
  const idempotencyKey = command.idempotencyKey.trim();
  if (idempotencyKey.length === 0 || idempotencyKey.length > 128) {
    throw new DomainError("INVALID_INPUT", "Idempotency-Key header is required.");
  }

  return uow.run((repo) => {
    repo.pruneIdempotencyKeys(nowMs - IDEMPOTENCY_TTL_MS);

    const existing = repo.getIdempotentResult(idempotencyKey, command.actor);
    if (existing !== null) {
      const cached = parseCachedAdjustPayload(existing.responseJson);
      if (cached !== null) {
        return { ...cached, replayed: true };
      }
    }

    const household = repo.get();
    if (household === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Household has not been initialized.");
    }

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
    const snapshot = household.toSnapshot();

    repo.saveIdempotentResult(
      idempotencyKey,
      command.actor,
      201,
      JSON.stringify({ household: snapshot, entry: savedEntry }),
      nowMs,
    );

    return { household: snapshot, entry: savedEntry, replayed: false };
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
