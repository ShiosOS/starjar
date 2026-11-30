import {
  validateOptionalNote,
  validatePositivePointAmount,
  type ActivityEntry,
  type PointAdjustmentKind,
} from "../../domain/activity/activity-entry";
import type { HouseholdSnapshot } from "../../domain/household/household";
import type { AadContext } from "../../domain/privacy/cipher-envelope";
import type { CipherPort } from "../privacy/crypto-port";
import type { ActivityClientPort } from "./activity-client-port";

export interface DecryptedActivityItem {
  readonly entry: ActivityEntry;
  readonly note: string | null;
}

export interface DecryptedActivityPage {
  readonly items: readonly DecryptedActivityItem[];
  readonly hasMore: boolean;
}

export interface ActivitySessionService {
  adjustPoints(
    rawKey: Uint8Array,
    input: { readonly kind: PointAdjustmentKind; readonly amount: number; readonly note: string },
  ): Promise<{ readonly household: HouseholdSnapshot; readonly item: DecryptedActivityItem }>;
  listActivity(
    rawKey: Uint8Array,
    limit?: number,
    beforeSeq?: number,
  ): Promise<DecryptedActivityPage>;
}

export function activityMetaAad(entryId: string): AadContext {
  return { entity: "activity", id: entryId, field: "meta" };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function extractNote(decrypted: unknown): string | null {
  if (!isRecord(decrypted)) {
    return null;
  }
  const value = decrypted["note"];
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

export function createActivitySessionService(deps: {
  readonly activityClient: ActivityClientPort;
  readonly cipher: CipherPort;
  readonly createId: () => string;
}): ActivitySessionService {
  const { activityClient, cipher, createId } = deps;

  return {
    async adjustPoints(
      rawKey: Uint8Array,
      input: { readonly kind: PointAdjustmentKind; readonly amount: number; readonly note: string },
    ): Promise<{ readonly household: HouseholdSnapshot; readonly item: DecryptedActivityItem }> {
      const amount = validatePositivePointAmount(input.amount);
      const cleanNote = validateOptionalNote(input.note);
      const entryId = createId();
      const idempotencyKey = createId();
      const encryptedMeta =
        cleanNote === null
          ? null
          : await cipher.encryptJson(rawKey, activityMetaAad(entryId), { note: cleanNote });

      const response = await activityClient.adjustPoints({
        kind: input.kind,
        amount,
        entryId,
        encryptedMeta,
        idempotencyKey,
      });

      return {
        household: response.household,
        item: {
          entry: response.entry,
          note: cleanNote,
        },
      };
    },

    async listActivity(
      rawKey: Uint8Array,
      limit = 30,
      beforeSeq?: number,
    ): Promise<DecryptedActivityPage> {
      const page = await activityClient.listActivity(limit, beforeSeq);
      const items: DecryptedActivityItem[] = [];
      for (const entry of page.entries) {
        let note: string | null = null;
        if (entry.encryptedMeta !== null) {
          try {
            const decrypted = await cipher.decryptJson(
              rawKey,
              activityMetaAad(entry.id),
              entry.encryptedMeta,
            );
            note = extractNote(decrypted);
          } catch {
            note = null;
          }
        }
        items.push({ entry, note });
      }
      return { items, hasMore: page.hasMore };
    },
  };
}
