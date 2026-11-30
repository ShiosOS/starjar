import * as v from "valibot";
import type { AuthSessionClientPort } from "../../application/auth/auth-port";
import {
  parsePartnerSlot,
  type AuthenticatedPartner,
  type PartnerSlot,
} from "../../domain/household/partner-slot";

const DEV_PARTNER_STORAGE_KEY = "our-points:dev-partner";

const authenticatedPartnerSchema = v.object({
  slot: v.picklist(["partner_a", "partner_b"]),
  devMode: v.boolean(),
});

function readStoredDevSlot(): PartnerSlot {
  try {
    const stored = window.sessionStorage.getItem(DEV_PARTNER_STORAGE_KEY);
    if (stored === null) {
      return "partner_a";
    }
    return parsePartnerSlot(stored) ?? "partner_a";
  } catch {
    return "partner_a";
  }
}

function writeStoredDevSlot(slot: PartnerSlot): void {
  try {
    window.sessionStorage.setItem(DEV_PARTNER_STORAGE_KEY, slot);
  } catch {
    return;
  }
}

export function createHttpAuthClient(): AuthSessionClientPort {
  let activeDevSlot: PartnerSlot = readStoredDevSlot();

  return {
    getDevPartnerOverride(): PartnerSlot {
      return activeDevSlot;
    },

    setDevPartnerOverride(slot: PartnerSlot): void {
      activeDevSlot = slot;
      writeStoredDevSlot(slot);
    },

    async getCurrentPartner(): Promise<AuthenticatedPartner> {
      const response = await fetch("/api/me", {
        headers: {
          Accept: "application/json",
          "X-Dev-Partner": activeDevSlot,
        },
      });
      if (!response.ok) {
        throw new Error(`Unable to authenticate session (${response.status}).`);
      }
      return v.parse(authenticatedPartnerSchema, await response.json());
    },
  };
}
