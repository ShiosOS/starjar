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

export interface HouseholdClientPort {
  getState(): Promise<HouseholdStateDto>;
  initialize(request: InitializeHouseholdRequest): Promise<HouseholdStateDto>;
  updateProfile(request: UpdateHouseholdProfileRequest): Promise<HouseholdStateDto>;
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
