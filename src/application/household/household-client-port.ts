import type { ActivityEntry } from "../../domain/activity/activity-entry";
import type { HouseholdSnapshot, RoleSwapBalanceMode } from "../../domain/household/household";
import type { PartnerSlot } from "../../domain/household/partner-slot";
import type { CipherEnvelope } from "../../domain/privacy/cipher-envelope";
import type { HouseholdStateDto } from "./use-cases";

export interface InitializeHouseholdRequest {
  readonly assignerSlot: PartnerSlot;
  readonly keyFingerprint: string;
  readonly encryptedProfile: CipherEnvelope;
  readonly timezone: string;
}

export interface UpdateHouseholdProfileRequest {
  readonly encryptedProfile: CipherEnvelope;
  readonly timezone?: string;
}

export interface SwapRolesRequest {
  readonly balanceMode: RoleSwapBalanceMode;
  readonly resetEntryId: string;
  readonly swapEntryId: string;
  readonly idempotencyKey: string;
}

export interface SwapRolesResponse {
  readonly household: HouseholdSnapshot;
  readonly entries: readonly ActivityEntry[];
}

export interface HouseholdClientPort {
  getState(): Promise<HouseholdStateDto>;
  initialize(request: InitializeHouseholdRequest): Promise<HouseholdStateDto>;
  updateProfile(request: UpdateHouseholdProfileRequest): Promise<HouseholdStateDto>;
  swapRoles(request: SwapRolesRequest): Promise<SwapRolesResponse>;
}

export interface QrCodeGeneratorPort {
  toDataUrl(payload: string): Promise<string>;
}

export interface QrDecoderPort {
  decodeRgbaFrame(data: Uint8ClampedArray, width: number, height: number): string | null;
}

export interface PlatformInfoPort {
  isIosNonStandalone(): boolean;
  detectTimezone(): string;
}
