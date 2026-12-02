import {
  validatePositivePointAmount,
  type NewActivityEntry,
  type PointAdjustmentKind,
} from "../activity/activity-entry";
import { assertValidKeyFingerprint, type CipherEnvelope } from "../privacy/cipher-envelope";
import { DomainError } from "../shared/errors";
import { otherMemberSlot, type MemberSlot } from "./member-slot";

export type HouseholdRole = "assigner" | "earner";

export interface QuickNotePreset {
  readonly id: string;
  readonly kind: PointAdjustmentKind;
  readonly amount: number;
  readonly label: string;
}

export const DEFAULT_QUICK_NOTE_PRESETS: readonly QuickNotePreset[] = [
  { id: "preset-dinner", kind: "bonus", amount: 5, label: "Helped with dinner" },
  { id: "preset-attitude", kind: "bonus", amount: 5, label: "Great attitude" },
  { id: "preset-chore", kind: "deduction", amount: 5, label: "Forgot chore" },
];

export interface HouseholdProfile {
  readonly memberAName: string;
  readonly memberBName: string;
  readonly assignerRoleLabel: string;
  readonly earnerRoleLabel: string;
  readonly currencyName: string;
  readonly currencyEmoji: string;
  readonly quickNotes?: readonly QuickNotePreset[];
}

export const HOUSEHOLD_PROFILE_LIMITS = {
  memberAName: 40,
  memberBName: 40,
  assignerRoleLabel: 32,
  earnerRoleLabel: 32,
  currencyName: 24,
  currencyEmoji: 12,
  quickNoteLabel: 60,
  maxQuickNotes: 12,
} as const;

export const DEFAULT_HOUSEHOLD_PROFILE: HouseholdProfile = {
  memberAName: "Alex",
  memberBName: "Sam",
  assignerRoleLabel: "Organizer",
  earnerRoleLabel: "Earner",
  currencyName: "Stars",
  currencyEmoji: "⭐",
  quickNotes: DEFAULT_QUICK_NOTE_PRESETS,
};

export function resolveQuickNotePresets(profile: HouseholdProfile): readonly QuickNotePreset[] {
  return profile.quickNotes ?? DEFAULT_QUICK_NOTE_PRESETS;
}

export type HouseholdPresetId = "parent_kid" | "partners" | "roommates" | "custom";

export interface HouseholdPreset {
  readonly id: HouseholdPresetId;
  readonly label: string;
  readonly profile: HouseholdProfile | null;
}

export const HOUSEHOLD_PRESETS: readonly HouseholdPreset[] = [
  {
    id: "parent_kid",
    label: "Parent & Kid",
    profile: {
      memberAName: "Parent",
      memberBName: "Kid",
      assignerRoleLabel: "Parent",
      earnerRoleLabel: "Kid",
      currencyName: "Stars",
      currencyEmoji: "⭐",
    },
  },
  {
    id: "partners",
    label: "Partners",
    profile: {
      memberAName: "Alex",
      memberBName: "Sam",
      assignerRoleLabel: "Organizer",
      earnerRoleLabel: "Earner",
      currencyName: "Points",
      currencyEmoji: "✨",
    },
  },
  {
    id: "roommates",
    label: "Roommates",
    profile: {
      memberAName: "Alex",
      memberBName: "Sam",
      assignerRoleLabel: "Organizer",
      earnerRoleLabel: "Earner",
      currencyName: "Points",
      currencyEmoji: "🏡",
    },
  },
  {
    id: "custom",
    label: "Custom",
    profile: null,
  },
];

export function memberDisplayName(profile: HouseholdProfile, slot: MemberSlot): string {
  return slot === "member_a" ? profile.memberAName : profile.memberBName;
}

export function assignerDisplayName(profile: HouseholdProfile, assignerSlot: MemberSlot): string {
  return memberDisplayName(profile, assignerSlot);
}

export function earnerDisplayName(profile: HouseholdProfile, assignerSlot: MemberSlot): string {
  return memberDisplayName(profile, otherMemberSlot(assignerSlot));
}

export function roleLabelForMember(
  profile: HouseholdProfile,
  assignerSlot: MemberSlot,
  slot: MemberSlot,
): string {
  return slot === assignerSlot ? profile.assignerRoleLabel : profile.earnerRoleLabel;
}

export interface HouseholdSnapshot {
  readonly assignerSlot: MemberSlot;
  readonly balance: number;
  readonly keyFingerprint: string;
  readonly encryptedProfile: CipherEnvelope;
  readonly timezone: string;
  readonly pausedAt: number | null;
  readonly pinnedRewardId: string | null;
  readonly version: number;
  readonly updatedAt: number;
}

export interface InitializeHouseholdInput {
  readonly assignerSlot: MemberSlot;
  readonly keyFingerprint: string;
  readonly encryptedProfile: CipherEnvelope;
  readonly timezone: string;
  readonly nowMs: number;
}

export interface AdjustPointsInput {
  readonly actor: MemberSlot;
  readonly kind: PointAdjustmentKind;
  readonly amount: number;
  readonly entryId: string;
  readonly refId?: string | null;
  readonly encryptedMeta: CipherEnvelope | null;
  readonly nowMs: number;
}

export type RoleSwapBalanceMode = "keep" | "reset";

export interface SwapRolesInput {
  readonly actor: MemberSlot;
  readonly balanceMode: RoleSwapBalanceMode;
  readonly resetEntryId: string;
  readonly swapEntryId: string;
  readonly nowMs: number;
}

function validateLabel(raw: string, fieldName: string, maxLength: number): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) {
    throw new DomainError(
      "INVALID_INPUT",
      `${fieldName} must be between 1 and ${maxLength} characters.`,
    );
  }
  return trimmed;
}

function validateTimezone(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 64) {
    throw new DomainError("INVALID_INPUT", "Timezone must be a non-empty IANA timezone name.");
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed });
  } catch (_error) {
    throw new DomainError("INVALID_INPUT", "Timezone must be a valid IANA timezone name.");
  }
  return trimmed;
}

function validateEntryId(raw: string, label: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 64) {
    throw new DomainError("INVALID_INPUT", `${label} must be non-empty.`);
  }
  return trimmed;
}

export function validateQuickNotePresets(
  presets: readonly QuickNotePreset[],
): readonly QuickNotePreset[] {
  if (presets.length > HOUSEHOLD_PROFILE_LIMITS.maxQuickNotes) {
    throw new DomainError(
      "INVALID_INPUT",
      `You can save at most ${HOUSEHOLD_PROFILE_LIMITS.maxQuickNotes} quick notes.`,
    );
  }
  const seenIds = new Set<string>();
  return presets.map((preset) => {
    const id = validateEntryId(preset.id, "Quick note ID");
    if (seenIds.has(id)) {
      throw new DomainError("INVALID_INPUT", "Quick note IDs must be unique.");
    }
    seenIds.add(id);
    const label = validateLabel(
      preset.label,
      "Quick note label",
      HOUSEHOLD_PROFILE_LIMITS.quickNoteLabel,
    );
    const amount = validatePositivePointAmount(preset.amount);
    const rawKind: string = preset.kind;
    if (rawKind !== "bonus" && rawKind !== "deduction") {
      throw new DomainError("INVALID_INPUT", "Quick note kind must be bonus or deduction.");
    }
    return { id, kind: preset.kind, amount, label };
  });
}

export function validateHouseholdProfile(profile: HouseholdProfile): HouseholdProfile {
  const base: HouseholdProfile = {
    memberAName: validateLabel(
      profile.memberAName,
      "Member A name",
      HOUSEHOLD_PROFILE_LIMITS.memberAName,
    ),
    memberBName: validateLabel(
      profile.memberBName,
      "Member B name",
      HOUSEHOLD_PROFILE_LIMITS.memberBName,
    ),
    assignerRoleLabel: validateLabel(
      profile.assignerRoleLabel,
      "Assigner role label",
      HOUSEHOLD_PROFILE_LIMITS.assignerRoleLabel,
    ),
    earnerRoleLabel: validateLabel(
      profile.earnerRoleLabel,
      "Earner role label",
      HOUSEHOLD_PROFILE_LIMITS.earnerRoleLabel,
    ),
    currencyName: validateLabel(
      profile.currencyName,
      "Currency name",
      HOUSEHOLD_PROFILE_LIMITS.currencyName,
    ),
    currencyEmoji: validateLabel(
      profile.currencyEmoji,
      "Currency emoji",
      HOUSEHOLD_PROFILE_LIMITS.currencyEmoji,
    ),
  };
  if (profile.quickNotes !== undefined) {
    return {
      ...base,
      quickNotes: validateQuickNotePresets(profile.quickNotes),
    };
  }
  return base;
}

export class Household {
  #assignerSlot: MemberSlot;
  #balance: number;
  readonly #keyFingerprint: string;
  #encryptedProfile: CipherEnvelope;
  #timezone: string;
  #pausedAt: number | null;
  #pinnedRewardId: string | null;
  #version: number;
  #updatedAt: number;

  private constructor(snapshot: HouseholdSnapshot) {
    this.#assignerSlot = snapshot.assignerSlot;
    this.#balance = snapshot.balance;
    this.#keyFingerprint = snapshot.keyFingerprint;
    this.#encryptedProfile = snapshot.encryptedProfile;
    this.#timezone = snapshot.timezone;
    this.#pausedAt = snapshot.pausedAt;
    this.#pinnedRewardId = snapshot.pinnedRewardId;
    this.#version = snapshot.version;
    this.#updatedAt = snapshot.updatedAt;
  }

  public static initialize(input: InitializeHouseholdInput): Household {
    const keyFingerprint = assertValidKeyFingerprint(input.keyFingerprint);
    const timezone = validateTimezone(input.timezone);
    return new Household({
      assignerSlot: input.assignerSlot,
      balance: 0,
      keyFingerprint,
      encryptedProfile: input.encryptedProfile,
      timezone,
      pausedAt: null,
      pinnedRewardId: null,
      version: 1,
      updatedAt: input.nowMs,
    });
  }

  public static rehydrate(snapshot: HouseholdSnapshot): Household {
    return new Household(snapshot);
  }

  public roleFor(slot: MemberSlot): HouseholdRole {
    return slot === this.#assignerSlot ? "assigner" : "earner";
  }

  public assertAssigner(actor: MemberSlot): void {
    if (actor !== this.#assignerSlot) {
      throw new DomainError(
        "UNAUTHORIZED_ROLE",
        "Only the current Assigner can perform this action.",
      );
    }
  }

  public updateProfile(
    actor: MemberSlot,
    encryptedProfile: CipherEnvelope,
    timezone: string | undefined,
    nowMs: number,
  ): void {
    this.assertAssigner(actor);
    this.#encryptedProfile = encryptedProfile;
    if (timezone !== undefined) {
      this.#timezone = validateTimezone(timezone);
    }
    this.#version += 1;
    this.#updatedAt = nowMs;
  }

  public setPaused(actor: MemberSlot, paused: boolean, nowMs: number): void {
    this.assertAssigner(actor);
    if ((paused && this.#pausedAt !== null) || (!paused && this.#pausedAt === null)) {
      return;
    }
    this.#pausedAt = paused ? nowMs : null;
    this.#version += 1;
    this.#updatedAt = nowMs;
  }

  public setPinnedReward(rewardId: string | null, nowMs: number): void {
    const normalized = rewardId === null ? null : validateEntryId(rewardId, "Reward ID");
    if (this.#pinnedRewardId === normalized) {
      return;
    }
    this.#pinnedRewardId = normalized;
    this.#version += 1;
    this.#updatedAt = nowMs;
  }

  public clearPinnedRewardIfMatches(rewardId: string): boolean {
    if (this.#pinnedRewardId !== rewardId) {
      return false;
    }
    this.#pinnedRewardId = null;
    return true;
  }

  #applyBalanceDelta(delta: number): void {
    const next = this.#balance + delta;
    if (!Number.isSafeInteger(next)) {
      throw new DomainError("INVALID_INPUT", "Balance exceeds safe integer bounds.");
    }
    this.#balance = next;
  }

  public adjustPoints(input: AdjustPointsInput): NewActivityEntry {
    this.assertAssigner(input.actor);
    const amount = validatePositivePointAmount(input.amount);
    const entryId = validateEntryId(input.entryId, "Activity entry ID");
    const refId =
      input.refId === undefined || input.refId === null
        ? null
        : validateEntryId(input.refId, "Reference entry ID");

    const delta = input.kind === "bonus" ? amount : -amount;
    this.#applyBalanceDelta(delta);
    this.#version += 1;
    this.#updatedAt = input.nowMs;

    return {
      id: entryId,
      entryType: input.kind === "bonus" ? "bonus_awarded" : "points_deducted",
      delta,
      balanceAfter: this.#balance,
      actorSlot: input.actor,
      refId,
      encryptedMeta: input.encryptedMeta,
      createdAt: input.nowMs,
    };
  }

  public swapRoles(input: SwapRolesInput): readonly NewActivityEntry[] {
    this.assertAssigner(input.actor);
    const swapEntryId = validateEntryId(input.swapEntryId, "Role swap entry ID");
    const entries: NewActivityEntry[] = [];

    if (input.balanceMode === "reset" && this.#balance !== 0) {
      const resetEntryId = validateEntryId(input.resetEntryId, "Balance reset entry ID");
      if (resetEntryId === swapEntryId) {
        throw new DomainError(
          "INVALID_INPUT",
          "Balance reset entry ID and role swap entry ID must be distinct.",
        );
      }
      const resetDelta = -this.#balance;
      this.#balance = 0;
      entries.push({
        id: resetEntryId,
        entryType: "balance_reset",
        delta: resetDelta,
        balanceAfter: 0,
        actorSlot: input.actor,
        refId: null,
        encryptedMeta: null,
        createdAt: input.nowMs,
      });
    }

    this.#assignerSlot = otherMemberSlot(this.#assignerSlot);
    this.#version += 1;
    this.#updatedAt = input.nowMs;

    entries.push({
      id: swapEntryId,
      entryType: "role_swapped",
      delta: 0,
      balanceAfter: this.#balance,
      actorSlot: input.actor,
      refId: null,
      encryptedMeta: null,
      createdAt: input.nowMs,
    });

    return entries;
  }

  public assertEarner(actor: MemberSlot): void {
    if (actor === this.#assignerSlot) {
      throw new DomainError(
        "UNAUTHORIZED_ROLE",
        "Only the current Earner can perform this action.",
      );
    }
  }

  public creditQuestPoints(input: {
    readonly actor: MemberSlot;
    readonly entryType: "quest_completed" | "quest_approved";
    readonly points: number;
    readonly questId: string;
    readonly entryId: string;
    readonly encryptedMeta: CipherEnvelope | null;
    readonly nowMs: number;
  }): NewActivityEntry {
    if (input.entryType === "quest_completed") {
      this.assertEarner(input.actor);
    } else {
      this.assertAssigner(input.actor);
    }
    const amount = validatePositivePointAmount(input.points);
    const entryId = validateEntryId(input.entryId, "Activity entry ID");
    const questId = validateEntryId(input.questId, "Quest ID");
    this.#applyBalanceDelta(amount);
    this.#version += 1;
    this.#updatedAt = input.nowMs;

    return {
      id: entryId,
      entryType: input.entryType,
      delta: amount,
      balanceAfter: this.#balance,
      actorSlot: input.actor,
      refId: questId,
      encryptedMeta: input.encryptedMeta,
      createdAt: input.nowMs,
    };
  }

  public redeemRewardPoints(input: {
    readonly actor: MemberSlot;
    readonly cost: number;
    readonly redemptionId: string;
    readonly entryId: string;
    readonly encryptedMeta: CipherEnvelope | null;
    readonly nowMs: number;
  }): NewActivityEntry {
    this.assertEarner(input.actor);
    const cost = validatePositivePointAmount(input.cost);
    const entryId = validateEntryId(input.entryId, "Activity entry ID");
    const redemptionId = validateEntryId(input.redemptionId, "Redemption ID");
    if (this.#balance < cost) {
      throw new DomainError("INSUFFICIENT_POINTS", "Insufficient points to redeem this reward.");
    }
    this.#applyBalanceDelta(-cost);
    this.#version += 1;
    this.#updatedAt = input.nowMs;

    return {
      id: entryId,
      entryType: "reward_redeemed",
      delta: -cost,
      balanceAfter: this.#balance,
      actorSlot: input.actor,
      refId: redemptionId,
      encryptedMeta: input.encryptedMeta,
      createdAt: input.nowMs,
    };
  }

  public refundRewardPoints(input: {
    readonly actor: MemberSlot;
    readonly cost: number;
    readonly redemptionId: string;
    readonly entryId: string;
    readonly encryptedMeta: CipherEnvelope | null;
    readonly nowMs: number;
  }): NewActivityEntry {
    this.assertAssigner(input.actor);
    const cost = validatePositivePointAmount(input.cost);
    const entryId = validateEntryId(input.entryId, "Activity entry ID");
    const redemptionId = validateEntryId(input.redemptionId, "Redemption ID");
    this.#applyBalanceDelta(cost);
    this.#version += 1;
    this.#updatedAt = input.nowMs;

    return {
      id: entryId,
      entryType: "reward_refunded",
      delta: cost,
      balanceAfter: this.#balance,
      actorSlot: input.actor,
      refId: redemptionId,
      encryptedMeta: input.encryptedMeta,
      createdAt: input.nowMs,
    };
  }

  public recordMakeupCleared(input: {
    readonly actor: MemberSlot;
    readonly pointsRestored: number;
    readonly makeupId: string;
    readonly entryId: string;
    readonly encryptedMeta: CipherEnvelope | null;
    readonly nowMs: number;
  }): NewActivityEntry {
    this.assertAssigner(input.actor);
    if (
      !Number.isInteger(input.pointsRestored) ||
      input.pointsRestored < 0 ||
      input.pointsRestored > 1_000_000
    ) {
      throw new DomainError(
        "INVALID_INPUT",
        "Restored points must be a whole number between 0 and 1000000.",
      );
    }
    const entryId = validateEntryId(input.entryId, "Activity entry ID");
    const makeupId = validateEntryId(input.makeupId, "Make-up ID");
    this.#applyBalanceDelta(input.pointsRestored);
    this.#version += 1;
    this.#updatedAt = input.nowMs;

    return {
      id: entryId,
      entryType: "makeup_cleared",
      delta: input.pointsRestored,
      balanceAfter: this.#balance,
      actorSlot: input.actor,
      refId: makeupId,
      encryptedMeta: input.encryptedMeta,
      createdAt: input.nowMs,
    };
  }

  public touchVersion(nowMs: number): void {
    this.#version += 1;
    this.#updatedAt = nowMs;
  }

  public toSnapshot(): HouseholdSnapshot {
    return {
      assignerSlot: this.#assignerSlot,
      balance: this.#balance,
      keyFingerprint: this.#keyFingerprint,
      encryptedProfile: this.#encryptedProfile,
      timezone: this.#timezone,
      pausedAt: this.#pausedAt,
      pinnedRewardId: this.#pinnedRewardId,
      version: this.#version,
      updatedAt: this.#updatedAt,
    };
  }
}
