import type { AuthenticatedPartner, PartnerSlot } from "../../domain/household/partner-slot";

export interface AuthSessionClientPort {
  getCurrentPartner(): Promise<AuthenticatedPartner>;
  getDevPartnerOverride(): PartnerSlot;
  setDevPartnerOverride(slot: PartnerSlot): void;
}
