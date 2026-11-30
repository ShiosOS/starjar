import * as v from "valibot";
import type { AuthSessionClientPort } from "../../application/auth/auth-port";
import {
  parsePartnerSlot,
  type AuthenticatedPartner,
  type PartnerSlot,
} from "../../domain/household/partner-slot";
import { createApiRpcClient } from "./api-client";

const DEV_PARTNER_STORAGE_KEY = "our-points:dev-partner";

const authenticatedPartnerSchema = v.object({
  slot: v.picklist(["partner_a", "partner_b"]),
  devMode: v.boolean(),
});

function readStoredDevSlot(): PartnerSlot {
  try {
    const stored = window.sessionStorage.getItem(DEV_PARTNER_STORAGE_KEY);
    return stored === null ? "partner_a" : (parsePartnerSlot(stored) ?? "partner_a");
  } catch {
    return "partner_a";
  }
}

export function createHttpAuthClient(): AuthSessionClientPort {
  let activeDevSlot: PartnerSlot = readStoredDevSlot();
  const rpc = createApiRpcClient(() => activeDevSlot);

  return {
    getDevPartnerOverride(): PartnerSlot {
      return activeDevSlot;
    },

    setDevPartnerOverride(slot: PartnerSlot): void {
      activeDevSlot = slot;
      try {
        window.sessionStorage.setItem(DEV_PARTNER_STORAGE_KEY, slot);
      } catch {
        return;
      }
    },

    async getCurrentPartner(): Promise<AuthenticatedPartner> {
      const response: Response = await rpc.api.me.$get();
      if (!response.ok) {
        throw new Error(`Unable to authenticate session (${response.status}).`);
      }
      return v.parse(authenticatedPartnerSchema, await response.json());
    },
  };
}
