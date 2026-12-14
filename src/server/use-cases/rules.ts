import type { MemberSlot } from "../../shared/domain/household/member-slot";
import type { CipherEnvelope } from "../../shared/domain/privacy/cipher-envelope";
import { HouseRule, type HouseRuleSnapshot } from "../../shared/domain/rules/house-rule";
import { DomainError } from "../../shared/domain/shared/errors";
import type { HouseholdUnitOfWork } from "./household-repository";
import { requireInitializedHousehold } from "./idempotent-command";

export interface CreateHouseRuleCommand {
  readonly actor: MemberSlot;
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly defaultBonusPoints: number | null;
  readonly defaultDeductionPoints: number | null;
}

export interface UpdateHouseRuleCommand {
  readonly actor: MemberSlot;
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly defaultBonusPoints: number | null;
  readonly defaultDeductionPoints: number | null;
}

export interface DeleteHouseRuleCommand {
  readonly actor: MemberSlot;
  readonly id: string;
}

export interface HouseRuleListDto {
  readonly rules: readonly HouseRuleSnapshot[];
}

export interface HouseRuleMutationDto {
  readonly rule: HouseRuleSnapshot;
  readonly version: number;
}

export interface DeleteHouseRuleDto {
  readonly deleted: boolean;
  readonly version: number;
}

export function listHouseRules(uow: HouseholdUnitOfWork): HouseRuleListDto {
  return uow.run((repo) => ({
    rules: repo.listHouseRules().map((rule) => rule.toSnapshot()),
  }));
}

export function createHouseRule(
  uow: HouseholdUnitOfWork,
  command: CreateHouseRuleCommand,
  nowMs: number,
): HouseRuleMutationDto {
  return uow.run((repo) => {
    const household = requireInitializedHousehold(repo);
    household.assertAssigner(command.actor);
    const ruleId = command.id.trim();
    if (repo.getHouseRule(ruleId) !== null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "A rule with this ID already exists.");
    }

    const rule = HouseRule.create({
      id: ruleId,
      encryptedPayload: command.encryptedPayload,
      defaultBonusPoints: command.defaultBonusPoints,
      defaultDeductionPoints: command.defaultDeductionPoints,
      sortOrder: repo.nextHouseRuleSortOrder(),
      nowMs,
    });
    repo.saveHouseRule(rule);
    household.touchVersion(nowMs);
    repo.save(household);

    return {
      rule: rule.toSnapshot(),
      version: household.toSnapshot().version,
    };
  });
}

export function updateHouseRule(
  uow: HouseholdUnitOfWork,
  command: UpdateHouseRuleCommand,
  nowMs: number,
): HouseRuleMutationDto {
  return uow.run((repo) => {
    const household = requireInitializedHousehold(repo);
    household.assertAssigner(command.actor);
    const rule = repo.getHouseRule(command.id);
    if (rule === null) {
      throw new DomainError("INVALID_STATE_TRANSITION", "House rule not found.");
    }

    rule.update({
      encryptedPayload: command.encryptedPayload,
      defaultBonusPoints: command.defaultBonusPoints,
      defaultDeductionPoints: command.defaultDeductionPoints,
      nowMs,
    });
    repo.saveHouseRule(rule);
    household.touchVersion(nowMs);
    repo.save(household);

    return {
      rule: rule.toSnapshot(),
      version: household.toSnapshot().version,
    };
  });
}

export function deleteHouseRule(
  uow: HouseholdUnitOfWork,
  command: DeleteHouseRuleCommand,
  nowMs: number,
): DeleteHouseRuleDto {
  return uow.run((repo) => {
    const household = requireInitializedHousehold(repo);
    household.assertAssigner(command.actor);
    const deleted = repo.deleteHouseRule(command.id);
    if (!deleted) {
      throw new DomainError("INVALID_STATE_TRANSITION", "House rule not found.");
    }
    household.touchVersion(nowMs);
    repo.save(household);

    return {
      deleted: true,
      version: household.toSnapshot().version,
    };
  });
}
