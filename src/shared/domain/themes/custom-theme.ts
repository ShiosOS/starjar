import type { MemberSlot } from "../household/member-slot";
import type { CipherEnvelope } from "../privacy/cipher-envelope";
import { DomainError } from "../shared/errors";

const MAX_CUSTOM_THEME_ID_LENGTH = 64;
export const MAX_HOUSEHOLD_CUSTOM_THEMES = 50;

export interface CustomThemeSnapshot {
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly createdBy: MemberSlot;
  readonly createdByMemberId?: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface CreateCustomThemeRecordInput {
  readonly id: string;
  readonly encryptedPayload: CipherEnvelope;
  readonly createdBy: MemberSlot;
  readonly createdByMemberId?: string;
  readonly nowMs: number;
}

export interface UpdateCustomThemeRecordInput {
  readonly existing: CustomThemeSnapshot;
  readonly encryptedPayload: CipherEnvelope;
  readonly nowMs: number;
}

export function validateCustomThemeId(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_CUSTOM_THEME_ID_LENGTH) {
    throw new DomainError(
      "INVALID_INPUT",
      `Custom theme ID must be between 1 and ${MAX_CUSTOM_THEME_ID_LENGTH} characters.`,
    );
  }
  return trimmed;
}

export function createCustomThemeRecord(input: CreateCustomThemeRecordInput): CustomThemeSnapshot {
  const id = validateCustomThemeId(input.id);
  return {
    id,
    encryptedPayload: input.encryptedPayload,
    createdBy: input.createdBy,
    ...(input.createdByMemberId !== undefined
      ? { createdByMemberId: input.createdByMemberId }
      : {}),
    createdAt: input.nowMs,
    updatedAt: input.nowMs,
  };
}

export function updateCustomThemeRecord(input: UpdateCustomThemeRecordInput): CustomThemeSnapshot {
  return {
    id: input.existing.id,
    encryptedPayload: input.encryptedPayload,
    createdBy: input.existing.createdBy,
    ...(input.existing.createdByMemberId !== undefined
      ? { createdByMemberId: input.existing.createdByMemberId }
      : {}),
    createdAt: input.existing.createdAt,
    updatedAt: input.nowMs,
  };
}
