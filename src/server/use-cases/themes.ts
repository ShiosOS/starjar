import type { MemberSlot } from "../../shared/domain/household/member-slot";
import type { CipherEnvelope } from "../../shared/domain/privacy/cipher-envelope";
import { DomainError } from "../../shared/domain/shared/errors";
import {
  createCustomThemeRecord,
  MAX_HOUSEHOLD_CUSTOM_THEMES,
  updateCustomThemeRecord,
  validateCustomThemeId,
  type CustomThemeSnapshot,
} from "../../shared/domain/themes/custom-theme";
import {
  customThemeMutationDtoSchema,
  deleteCustomThemeDtoSchema,
} from "../../shared/contracts/wire-schemas";
import type { HouseholdUnitOfWork } from "./household-repository";
import { requireInitializedHousehold, runIdempotentCommand } from "./idempotent-command";

export interface CreateCustomThemeCommand {
  readonly actor: MemberSlot;
  readonly actorMemberId?: string;
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly idempotencyKey: string;
}

export interface UpdateCustomThemeCommand {
  readonly actor: MemberSlot;
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly idempotencyKey: string;
}

export interface DeleteCustomThemeCommand {
  readonly actor: MemberSlot;
  readonly id: string;
  readonly idempotencyKey: string;
}

export interface CustomThemeListDto {
  readonly themes: readonly CustomThemeSnapshot[];
}

export interface CustomThemeMutationResult {
  readonly theme: CustomThemeSnapshot;
  readonly version: number;
  readonly replayed: boolean;
}

export interface DeleteCustomThemeResult {
  readonly deleted: boolean;
  readonly version: number;
  readonly replayed: boolean;
}

export function listCustomThemes(uow: HouseholdUnitOfWork): CustomThemeListDto {
  return uow.run((repo) => {
    requireInitializedHousehold(repo);
    return {
      themes: repo.listCustomThemes(),
    };
  });
}

export function createCustomTheme(
  uow: HouseholdUnitOfWork,
  command: CreateCustomThemeCommand,
  nowMs: number,
): CustomThemeMutationResult {
  return runIdempotentCommand(uow, {
    idempotencyKey: command.idempotencyKey,
    actor: command.actor,
    nowMs,
    schema: customThemeMutationDtoSchema,
    execute(repo, household) {
      const id = validateCustomThemeId(command.id);
      if (repo.getCustomTheme(id) !== null) {
        throw new DomainError(
          "INVALID_STATE_TRANSITION",
          "A custom theme with this ID already exists.",
        );
      }
      if (repo.listCustomThemes().length >= MAX_HOUSEHOLD_CUSTOM_THEMES) {
        throw new DomainError(
          "INVALID_STATE_TRANSITION",
          `Households can store at most ${MAX_HOUSEHOLD_CUSTOM_THEMES} custom themes.`,
        );
      }

      const theme = createCustomThemeRecord({
        id,
        encryptedPayload: command.encryptedPayload,
        createdBy: command.actor,
        ...(command.actorMemberId !== undefined
          ? { createdByMemberId: command.actorMemberId }
          : {}),
        nowMs,
      });
      repo.saveCustomTheme(theme);
      household.touchVersion(nowMs);
      repo.save(household);

      return {
        theme,
        version: household.toSnapshot().version,
      };
    },
  });
}

export function updateCustomTheme(
  uow: HouseholdUnitOfWork,
  command: UpdateCustomThemeCommand,
  nowMs: number,
): CustomThemeMutationResult {
  return runIdempotentCommand(uow, {
    idempotencyKey: command.idempotencyKey,
    actor: command.actor,
    nowMs,
    schema: customThemeMutationDtoSchema,
    execute(repo, household) {
      const id = validateCustomThemeId(command.id);
      const existing = repo.getCustomTheme(id);
      if (existing === null) {
        throw new DomainError("INVALID_STATE_TRANSITION", "Custom theme not found.");
      }

      const theme = updateCustomThemeRecord({
        existing,
        encryptedPayload: command.encryptedPayload,
        nowMs,
      });
      repo.saveCustomTheme(theme);
      household.touchVersion(nowMs);
      repo.save(household);

      return {
        theme,
        version: household.toSnapshot().version,
      };
    },
  });
}

export function deleteCustomTheme(
  uow: HouseholdUnitOfWork,
  command: DeleteCustomThemeCommand,
  nowMs: number,
): DeleteCustomThemeResult {
  return runIdempotentCommand(uow, {
    idempotencyKey: command.idempotencyKey,
    actor: command.actor,
    nowMs,
    schema: deleteCustomThemeDtoSchema,
    execute(repo, household) {
      const id = validateCustomThemeId(command.id);
      const deleted = repo.deleteCustomTheme(id);
      if (!deleted) {
        throw new DomainError("INVALID_STATE_TRANSITION", "Custom theme not found.");
      }

      household.touchVersion(nowMs);
      repo.save(household);

      return {
        deleted: true,
        version: household.toSnapshot().version,
      };
    },
  });
}
