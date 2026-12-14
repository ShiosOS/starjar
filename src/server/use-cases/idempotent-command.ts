import * as v from "valibot";
import type { Household } from "../../shared/domain/household/household";
import type { MemberSlot } from "../../shared/domain/household/member-slot";
import { DomainError } from "../../shared/domain/shared/errors";
import type { HouseholdRepository, HouseholdUnitOfWork } from "./household-repository";

export const IDEMPOTENCY_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function requireInitializedHousehold(repo: HouseholdRepository): Household {
  const household = repo.get();
  if (household === null) {
    throw new DomainError("INVALID_STATE_TRANSITION", "Household has not been initialized.");
  }
  return household;
}

export function runIdempotentCommand<T extends object>(
  uow: HouseholdUnitOfWork,
  options: {
    readonly idempotencyKey: string;
    readonly actor: MemberSlot;
    readonly nowMs: number;
    readonly schema: v.GenericSchema<T>;
    readonly execute: (repo: HouseholdRepository, household: Household) => T;
  },
): T & { readonly replayed: boolean } {
  const idempotencyKey = options.idempotencyKey.trim();
  if (idempotencyKey.length === 0 || idempotencyKey.length > 128) {
    throw new DomainError("INVALID_INPUT", "Idempotency-Key header is required.");
  }

  return uow.run((repo) => {
    repo.pruneIdempotencyKeys(options.nowMs - IDEMPOTENCY_TTL_MS);

    const existing = repo.getIdempotentResult(idempotencyKey, options.actor);
    if (existing !== null) {
      let cachedOutput: T | null = null;
      try {
        const parsed = v.safeParse(options.schema, JSON.parse(existing.responseJson));
        if (parsed.success) {
          cachedOutput = parsed.output;
        }
      } catch (_error) {
        cachedOutput = null;
      }
      if (cachedOutput !== null) {
        return { ...cachedOutput, replayed: true };
      }
    }

    const household = requireInitializedHousehold(repo);
    const result = options.execute(repo, household);
    repo.saveIdempotentResult(idempotencyKey, options.actor, JSON.stringify(result), options.nowMs);
    return { ...result, replayed: false };
  });
}
