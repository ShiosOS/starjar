import type { ActivityEntry } from "../../domain/activity/activity-entry";
import {
  Household,
  type HouseholdSnapshot,
  type RoleSwapBalanceMode,
} from "../../domain/household/household";
import type { PartnerSlot } from "../../domain/household/partner-slot";
import type { CipherEnvelope } from "../../domain/privacy/cipher-envelope";
import { DomainError } from "../../domain/shared/errors";
import type { HouseholdUnitOfWork } from "./household-repository";

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

export type HouseholdStateDto =
  | { readonly initialized: false }
  | { readonly initialized: true; readonly household: HouseholdSnapshot };

export interface InitializeHouseholdCommand {
  readonly assignerSlot: PartnerSlot;
  readonly keyFingerprint: string;
  readonly encryptedProfile: CipherEnvelope;
  readonly timezone: string;
}

export interface UpdateHouseholdProfileCommand {
  readonly actor: PartnerSlot;
  readonly encryptedProfile: CipherEnvelope;
  readonly timezone?: string;
}

export interface SwapRolesCommand {
  readonly actor: PartnerSlot;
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

function parseCachedSwapPayload(json: string): {
  readonly household: HouseholdSnapshot;
  readonly entries: readonly ActivityEntry[];
} | null {
  try {
    const parsed: unknown = JSON.parse(json);
    if (
      !isRecord(parsed) ||
      !isHouseholdSnapshot(parsed["household"]) ||
      !Array.isArray(parsed["entries"])
    ) {
      return null;
    }
    const entries: ActivityEntry[] = [];
    for (const item of parsed["entries"]) {
      if (!isActivityEntry(item)) {
        return null;
      }
      entries.push(item);
    }
    return { household: parsed["household"], entries };
  } catch {
    return null;
  }
}

export function getHouseholdState(uow: HouseholdUnitOfWork): HouseholdStateDto {
  return uow.run((repo) => {
    const household = repo.get();
    if (household === null) {
      return { initialized: false };
    }
    return { initialized: true, household: household.toSnapshot() };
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
    const household = repo.get();
    if (household === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Household has not been initialized.");
    }
    household.updateProfile(command.actor, command.encryptedProfile, command.timezone, nowMs);
    repo.save(household);
    return { initialized: true, household: household.toSnapshot() };
  });
}

export function swapRoles(
  uow: HouseholdUnitOfWork,
  command: SwapRolesCommand,
  nowMs: number,
): SwapRolesResult {
  const idempotencyKey = command.idempotencyKey.trim();
  if (idempotencyKey.length === 0 || idempotencyKey.length > 128) {
    throw new DomainError("INVALID_INPUT", "Idempotency-Key header is required.");
  }

  return uow.run((repo) => {
    repo.pruneIdempotencyKeys(nowMs - IDEMPOTENCY_TTL_MS);

    const existing = repo.getIdempotentResult(idempotencyKey, command.actor);
    if (existing !== null) {
      const cached = parseCachedSwapPayload(existing.responseJson);
      if (cached !== null) {
        return { ...cached, replayed: true };
      }
    }

    const household = repo.get();
    if (household === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "Household has not been initialized.");
    }

    const newEntries = household.swapRoles({
      actor: command.actor,
      balanceMode: command.balanceMode,
      resetEntryId: command.resetEntryId,
      swapEntryId: command.swapEntryId,
      nowMs,
    });
    repo.save(household);
    const savedEntries = newEntries.map((entry) => repo.appendActivity(entry));
    const snapshot = household.toSnapshot();

    repo.saveIdempotentResult(
      idempotencyKey,
      command.actor,
      200,
      JSON.stringify({ household: snapshot, entries: savedEntries }),
      nowMs,
    );

    return { household: snapshot, entries: savedEntries, replayed: false };
  });
}
