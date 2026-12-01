import {
  validateOptionalNote,
  type ActivityEntry,
} from "../../shared/domain/activity/activity-entry";
import {
  parseCustomThemePayload,
  type SavedCustomTheme,
} from "../../shared/domain/device/device-preferences";
import {
  validateHouseholdProfile,
  validateQuickNotePresets,
  type HouseholdProfile,
  type QuickNotePreset,
} from "../../shared/domain/household/household";
import type { MakeupPayload, MakeupSnapshot } from "../../shared/domain/makeups/makeup";
import type { AadContext, CipherEnvelope } from "../../shared/domain/privacy/cipher-envelope";
import type { QuestPayload, QuestSnapshot } from "../../shared/domain/quests/quest";
import type { RedemptionSnapshot } from "../../shared/domain/rewards/redemption";
import type { RewardPayload, RewardSnapshot } from "../../shared/domain/rewards/reward";
import type { HouseRulePayload, HouseRuleSnapshot } from "../../shared/domain/rules/house-rule";
import { DomainError } from "../../shared/domain/shared/errors";
import type { CustomThemeSnapshot } from "../../shared/domain/themes/custom-theme";
import type {
  CipherPort,
  DecryptedActivityItem,
  DecryptedHouseRuleItem,
  DecryptedMakeupItem,
  DecryptedQuestItem,
  DecryptedRedemptionItem,
  DecryptedRewardItem,
} from "./ports";

export const PROFILE_AAD: AadContext = {
  entity: "household",
  id: "primary",
  field: "profile",
};

export function activityMetaAad(entryId: string): AadContext {
  return { entity: "activity", id: entryId, field: "meta" };
}

export function questPayloadAad(questId: string): AadContext {
  return { entity: "quest", id: questId, field: "payload" };
}

export function questNoteAad(
  questId: string,
  field: "pending_note" | "rejection_note" | "approval_note",
): AadContext {
  return { entity: "quest", id: questId, field };
}

export function rewardPayloadAad(rewardId: string): AadContext {
  return { entity: "reward", id: rewardId, field: "payload" };
}

export function rulePayloadAad(ruleId: string): AadContext {
  return { entity: "rule", id: ruleId, field: "payload" };
}

export function makeupPayloadAad(makeupId: string): AadContext {
  return { entity: "makeup", id: makeupId, field: "payload" };
}

export function makeupNoteAad(
  makeupId: string,
  field: "pending_note" | "feedback_note",
): AadContext {
  return { entity: "makeup", id: makeupId, field };
}

export function redemptionAad(
  redemptionId: string,
  field: "snapshot" | "resolved_note",
): AadContext {
  return { entity: "redemption", id: redemptionId, field };
}

export function pushPayloadAad(eventId: string): AadContext {
  return { entity: "push", id: eventId, field: "payload" };
}

export function themePayloadAad(themeId: string): AadContext {
  return { entity: "theme", id: themeId, field: "payload" };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseRawQuickNotes(raw: unknown): readonly QuickNotePreset[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const presets: QuickNotePreset[] = [];
  for (const item of raw) {
    if (!isRecord(item)) {
      continue;
    }
    const id = item["id"];
    const kind = item["kind"];
    const amount = item["amount"];
    const label = item["label"];
    if (
      typeof id === "string" &&
      (kind === "bonus" || kind === "deduction") &&
      typeof amount === "number" &&
      typeof label === "string"
    ) {
      presets.push({ id, kind, amount, label });
    }
  }
  return validateQuickNotePresets(presets);
}

function parseDecryptedProfile(raw: unknown): HouseholdProfile {
  if (!isRecord(raw)) {
    throw new DomainError("INVALID_INPUT", "Decrypted household profile has an invalid shape.");
  }
  const memberAName = raw["memberAName"];
  const memberBName = raw["memberBName"];
  const assignerRoleLabel = raw["assignerRoleLabel"];
  const earnerRoleLabel = raw["earnerRoleLabel"];
  const currencyName = raw["currencyName"];
  const currencyEmoji = raw["currencyEmoji"];
  if (
    typeof memberAName !== "string" ||
    typeof memberBName !== "string" ||
    typeof assignerRoleLabel !== "string" ||
    typeof earnerRoleLabel !== "string" ||
    typeof currencyName !== "string" ||
    typeof currencyEmoji !== "string"
  ) {
    throw new DomainError("INVALID_INPUT", "Decrypted household profile is missing fields.");
  }
  const quickNotes = parseRawQuickNotes(raw["quickNotes"]);
  return validateHouseholdProfile({
    memberAName,
    memberBName,
    assignerRoleLabel,
    earnerRoleLabel,
    currencyName,
    currencyEmoji,
    ...(quickNotes !== undefined ? { quickNotes } : {}),
  });
}

function extractOptionalNote(raw: unknown): string | null {
  if (!isRecord(raw)) {
    return null;
  }
  const value = raw["note"];
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function parseTitledDescription(
  raw: unknown,
  fallbackTitle: string,
): { readonly title: string; readonly description: string } {
  if (!isRecord(raw)) {
    return { title: fallbackTitle, description: "" };
  }
  const title = raw["title"];
  const description = raw["description"];
  if (typeof title !== "string" || title.trim().length === 0) {
    return { title: fallbackTitle, description: "" };
  }
  return {
    title,
    description: typeof description === "string" ? description : "",
  };
}

function parseTitledDetail(
  raw: unknown,
  fallbackTitle: string,
): { readonly title: string; readonly detail: string } {
  if (!isRecord(raw)) {
    return { title: fallbackTitle, detail: "" };
  }
  const title = raw["title"];
  const detail = raw["detail"];
  if (typeof title !== "string" || title.trim().length === 0) {
    return { title: fallbackTitle, detail: "" };
  }
  return {
    title,
    detail: typeof detail === "string" ? detail : "",
  };
}

interface WorkspaceCodec {
  decryptProfile(rawKey: Uint8Array, envelope: CipherEnvelope): Promise<HouseholdProfile>;
  encryptOptionalNote(
    rawKey: Uint8Array,
    aad: AadContext,
    rawNote: string,
  ): Promise<{ readonly note: string | null; readonly envelope: CipherEnvelope | null }>;
  decryptActivityEntries(
    rawKey: Uint8Array,
    entries: readonly ActivityEntry[],
  ): Promise<readonly DecryptedActivityItem[]>;
  decryptQuests(
    rawKey: Uint8Array,
    quests: readonly QuestSnapshot[],
  ): Promise<readonly DecryptedQuestItem[]>;
  decryptRewards(
    rawKey: Uint8Array,
    rewards: readonly RewardSnapshot[],
  ): Promise<readonly DecryptedRewardItem[]>;
  decryptRedemptions(
    rawKey: Uint8Array,
    redemptions: readonly RedemptionSnapshot[],
  ): Promise<readonly DecryptedRedemptionItem[]>;
  decryptHouseRules(
    rawKey: Uint8Array,
    rules: readonly HouseRuleSnapshot[],
  ): Promise<readonly DecryptedHouseRuleItem[]>;
  decryptMakeups(
    rawKey: Uint8Array,
    makeups: readonly MakeupSnapshot[],
  ): Promise<readonly DecryptedMakeupItem[]>;
  decryptCustomThemes(
    rawKey: Uint8Array,
    snapshots: readonly CustomThemeSnapshot[],
  ): Promise<readonly SavedCustomTheme[]>;
}

export function createWorkspaceCodec(cipher: CipherPort): WorkspaceCodec {
  async function decryptOptionalNote(
    rawKey: Uint8Array,
    aad: AadContext,
    envelope: CipherEnvelope | null,
  ): Promise<string | null> {
    if (envelope === null) {
      return null;
    }
    try {
      return extractOptionalNote(await cipher.decryptJson(rawKey, aad, envelope));
    } catch (_error) {
      return null;
    }
  }

  async function decryptTitledDescription(
    rawKey: Uint8Array,
    aad: AadContext,
    envelope: CipherEnvelope,
    fallbackTitle: string,
  ): Promise<QuestPayload> {
    try {
      return parseTitledDescription(await cipher.decryptJson(rawKey, aad, envelope), fallbackTitle);
    } catch (_error) {
      return { title: fallbackTitle, description: "" };
    }
  }

  async function decryptTitledDetail(
    rawKey: Uint8Array,
    aad: AadContext,
    envelope: CipherEnvelope,
    fallbackTitle: string,
  ): Promise<HouseRulePayload> {
    try {
      return parseTitledDetail(await cipher.decryptJson(rawKey, aad, envelope), fallbackTitle);
    } catch (_error) {
      return { title: fallbackTitle, detail: "" };
    }
  }

  return {
    async decryptProfile(rawKey: Uint8Array, envelope: CipherEnvelope): Promise<HouseholdProfile> {
      const decrypted = await cipher.decryptJson(rawKey, PROFILE_AAD, envelope);
      return parseDecryptedProfile(decrypted);
    },

    async encryptOptionalNote(
      rawKey: Uint8Array,
      aad: AadContext,
      rawNote: string,
    ): Promise<{ readonly note: string | null; readonly envelope: CipherEnvelope | null }> {
      const note = validateOptionalNote(rawNote);
      if (note === null) {
        return { note: null, envelope: null };
      }
      const envelope = await cipher.encryptJson(rawKey, aad, { note });
      return { note, envelope };
    },

    async decryptActivityEntries(
      rawKey: Uint8Array,
      entries: readonly ActivityEntry[],
    ): Promise<readonly DecryptedActivityItem[]> {
      const items: DecryptedActivityItem[] = [];
      for (const entry of entries) {
        const note = await decryptOptionalNote(
          rawKey,
          activityMetaAad(entry.id),
          entry.encryptedMeta,
        );
        items.push({ entry, note });
      }
      return items;
    },

    async decryptQuests(
      rawKey: Uint8Array,
      quests: readonly QuestSnapshot[],
    ): Promise<readonly DecryptedQuestItem[]> {
      const items: DecryptedQuestItem[] = [];
      for (const quest of quests) {
        const payload = await decryptTitledDescription(
          rawKey,
          questPayloadAad(quest.id),
          quest.encryptedPayload,
          "Encrypted Quest",
        );

        const [pendingNote, lastRejectionNote, lastApprovalNote] = await Promise.all([
          decryptOptionalNote(rawKey, questNoteAad(quest.id, "pending_note"), quest.pendingNoteEnc),
          decryptOptionalNote(
            rawKey,
            questNoteAad(quest.id, "rejection_note"),
            quest.lastRejectionNoteEnc,
          ),
          decryptOptionalNote(
            rawKey,
            questNoteAad(quest.id, "approval_note"),
            quest.lastApprovalNoteEnc,
          ),
        ]);

        items.push({ quest, payload, pendingNote, lastRejectionNote, lastApprovalNote });
      }
      return items;
    },

    async decryptRewards(
      rawKey: Uint8Array,
      rewards: readonly RewardSnapshot[],
    ): Promise<readonly DecryptedRewardItem[]> {
      const items: DecryptedRewardItem[] = [];
      for (const reward of rewards) {
        const payload: RewardPayload = await decryptTitledDescription(
          rawKey,
          rewardPayloadAad(reward.id),
          reward.encryptedPayload,
          "Encrypted Reward",
        );
        items.push({ reward, payload });
      }
      return items;
    },

    async decryptRedemptions(
      rawKey: Uint8Array,
      redemptions: readonly RedemptionSnapshot[],
    ): Promise<readonly DecryptedRedemptionItem[]> {
      const items: DecryptedRedemptionItem[] = [];
      for (const redemption of redemptions) {
        const snapshot: RewardPayload = await decryptTitledDescription(
          rawKey,
          redemptionAad(redemption.id, "snapshot"),
          redemption.encryptedSnapshot,
          "Encrypted Reward",
        );

        const resolvedNote = await decryptOptionalNote(
          rawKey,
          redemptionAad(redemption.id, "resolved_note"),
          redemption.resolvedNoteEnc,
        );

        items.push({ redemption, snapshot, resolvedNote });
      }
      return items;
    },

    async decryptHouseRules(
      rawKey: Uint8Array,
      rules: readonly HouseRuleSnapshot[],
    ): Promise<readonly DecryptedHouseRuleItem[]> {
      const items: DecryptedHouseRuleItem[] = [];
      for (const rule of rules) {
        const payload = await decryptTitledDetail(
          rawKey,
          rulePayloadAad(rule.id),
          rule.encryptedPayload,
          "Encrypted Rule",
        );
        items.push({ rule, payload });
      }
      return items;
    },

    async decryptMakeups(
      rawKey: Uint8Array,
      makeups: readonly MakeupSnapshot[],
    ): Promise<readonly DecryptedMakeupItem[]> {
      const items: DecryptedMakeupItem[] = [];
      for (const makeup of makeups) {
        const payload: MakeupPayload = await decryptTitledDetail(
          rawKey,
          makeupPayloadAad(makeup.id),
          makeup.encryptedPayload,
          "Encrypted Make-Up",
        );

        const [pendingNote, lastFeedbackNote] = await Promise.all([
          decryptOptionalNote(
            rawKey,
            makeupNoteAad(makeup.id, "pending_note"),
            makeup.pendingNoteEnc,
          ),
          decryptOptionalNote(
            rawKey,
            makeupNoteAad(makeup.id, "feedback_note"),
            makeup.lastFeedbackNoteEnc,
          ),
        ]);

        items.push({ makeup, payload, pendingNote, lastFeedbackNote });
      }
      return items;
    },

    async decryptCustomThemes(
      rawKey: Uint8Array,
      snapshots: readonly CustomThemeSnapshot[],
    ): Promise<readonly SavedCustomTheme[]> {
      const items: SavedCustomTheme[] = [];
      for (const snapshot of snapshots) {
        try {
          const decrypted = await cipher.decryptJson(
            rawKey,
            themePayloadAad(snapshot.id),
            snapshot.encryptedPayload,
          );
          const payload = parseCustomThemePayload(decrypted);
          if (payload !== null) {
            items.push({
              id: snapshot.id,
              scope: "household",
              payload,
              createdBy: snapshot.createdBy,
              createdAt: snapshot.createdAt,
              updatedAt: snapshot.updatedAt,
            });
          }
        } catch (_error) {
          continue;
        }
      }
      return items;
    },
  };
}
