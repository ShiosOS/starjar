import {
  DEFAULT_HOUSEHOLD_PROFILE,
  validateHouseholdProfile,
  type HouseholdProfile,
  type HouseholdSnapshot,
  type RoleSwapBalanceMode,
} from "../../domain/household/household";
import type { AuthenticatedPartner, PartnerSlot } from "../../domain/household/partner-slot";
import type { AadContext } from "../../domain/privacy/cipher-envelope";
import { parseQrPayload } from "../../domain/privacy/recovery-key";
import { DomainError } from "../../domain/shared/errors";
import type { PlatformInfoPort } from "../device/browser-ports";
import type { CipherPort, KeyStorePort } from "../privacy/crypto-port";
import type { HouseholdClientPort } from "./household-client-port";

export const PROFILE_AAD: AadContext = {
  entity: "household",
  id: "primary",
  field: "profile",
};

export type SessionViewState =
  | { readonly kind: "uninitialized" }
  | { readonly kind: "needs_pairing"; readonly household: HouseholdSnapshot }
  | {
      readonly kind: "ready";
      readonly household: HouseholdSnapshot;
      readonly profile: HouseholdProfile;
      readonly rawKey: Uint8Array;
    };

export interface HouseholdSessionService {
  load(partner: AuthenticatedPartner): Promise<SessionViewState>;
  initialize(
    partner: AuthenticatedPartner,
    assignerSlot: PartnerSlot,
    profile?: HouseholdProfile,
  ): Promise<Extract<SessionViewState, { readonly kind: "ready" }>>;
  pairWithKeyInput(
    partner: AuthenticatedPartner,
    expectedHousehold: HouseholdSnapshot,
    rawInput: string,
  ): Promise<Extract<SessionViewState, { readonly kind: "ready" }>>;
  updateProfile(
    partner: AuthenticatedPartner,
    rawKey: Uint8Array,
    profile: HouseholdProfile,
    timezone?: string,
  ): Promise<Extract<SessionViewState, { readonly kind: "ready" }>>;
  swapRoles(
    rawKey: Uint8Array,
    profile: HouseholdProfile,
    balanceMode: RoleSwapBalanceMode,
  ): Promise<Extract<SessionViewState, { readonly kind: "ready" }>>;
}

function keyScopeFor(partner: AuthenticatedPartner): string {
  return partner.devMode ? `dev:${partner.slot}` : "household-key";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseDecryptedProfile(raw: unknown): HouseholdProfile {
  if (!isRecord(raw)) {
    throw new DomainError("INVALID_INPUT", "Decrypted household profile has an invalid shape.");
  }
  const partnerAName = raw["partnerAName"];
  const partnerBName = raw["partnerBName"];
  const assignerRoleLabel = raw["assignerRoleLabel"];
  const earnerRoleLabel = raw["earnerRoleLabel"];
  const currencyName = raw["currencyName"];
  const currencyEmoji = raw["currencyEmoji"];
  if (
    typeof partnerAName !== "string" ||
    typeof partnerBName !== "string" ||
    typeof assignerRoleLabel !== "string" ||
    typeof earnerRoleLabel !== "string" ||
    typeof currencyName !== "string" ||
    typeof currencyEmoji !== "string"
  ) {
    throw new DomainError("INVALID_INPUT", "Decrypted household profile fields are invalid.");
  }
  return validateHouseholdProfile({
    partnerAName,
    partnerBName,
    assignerRoleLabel,
    earnerRoleLabel,
    currencyName,
    currencyEmoji,
  });
}

export function createHouseholdSessionService(deps: {
  readonly householdClient: HouseholdClientPort;
  readonly cipher: CipherPort;
  readonly keyStore: KeyStorePort;
  readonly platform: PlatformInfoPort;
  readonly createId: () => string;
}): HouseholdSessionService {
  const { householdClient, cipher, keyStore, platform, createId } = deps;

  return {
    async load(partner: AuthenticatedPartner): Promise<SessionViewState> {
      const state = await householdClient.getState();
      if (!state.initialized) {
        return { kind: "uninitialized" };
      }

      const storedKey = await keyStore.loadKey(keyScopeFor(partner));
      if (storedKey === null) {
        return { kind: "needs_pairing", household: state.household };
      }

      const fingerprint = await cipher.computeFingerprint(storedKey);
      if (fingerprint !== state.household.keyFingerprint) {
        return { kind: "needs_pairing", household: state.household };
      }

      const decrypted = await cipher.decryptJson(
        storedKey,
        PROFILE_AAD,
        state.household.encryptedProfile,
      );
      const profile = parseDecryptedProfile(decrypted);
      return {
        kind: "ready",
        household: state.household,
        profile,
        rawKey: storedKey,
      };
    },

    async initialize(
      partner: AuthenticatedPartner,
      assignerSlot: PartnerSlot,
      profile: HouseholdProfile = DEFAULT_HOUSEHOLD_PROFILE,
    ): Promise<Extract<SessionViewState, { readonly kind: "ready" }>> {
      const validatedProfile = validateHouseholdProfile(profile);
      const rawKey = cipher.generateRawKey();
      const keyFingerprint = await cipher.computeFingerprint(rawKey);
      const encryptedProfile = await cipher.encryptJson(rawKey, PROFILE_AAD, validatedProfile);
      const timezone = platform.detectTimezone();

      const state = await householdClient.initialize({
        assignerSlot,
        keyFingerprint,
        encryptedProfile,
        timezone,
      });
      if (!state.initialized) {
        throw new DomainError(
          "INVALID_STATE_TRANSITION",
          "Household initialization did not commit.",
        );
      }

      await keyStore.saveKey(keyScopeFor(partner), rawKey);
      return {
        kind: "ready",
        household: state.household,
        profile: validatedProfile,
        rawKey,
      };
    },

    async pairWithKeyInput(
      partner: AuthenticatedPartner,
      expectedHousehold: HouseholdSnapshot,
      rawInput: string,
    ): Promise<Extract<SessionViewState, { readonly kind: "ready" }>> {
      const candidateKey = parseQrPayload(rawInput);
      const fingerprint = await cipher.computeFingerprint(candidateKey);
      if (fingerprint !== expectedHousehold.keyFingerprint) {
        throw new DomainError(
          "INVALID_INPUT",
          "This key does not match your household. Verify you scanned or pasted the right key.",
        );
      }

      const decrypted = await cipher.decryptJson(
        candidateKey,
        PROFILE_AAD,
        expectedHousehold.encryptedProfile,
      );
      const profile = parseDecryptedProfile(decrypted);
      await keyStore.saveKey(keyScopeFor(partner), candidateKey);

      return {
        kind: "ready",
        household: expectedHousehold,
        profile,
        rawKey: candidateKey,
      };
    },

    async updateProfile(
      _partner: AuthenticatedPartner,
      rawKey: Uint8Array,
      profile: HouseholdProfile,
      timezone?: string,
    ): Promise<Extract<SessionViewState, { readonly kind: "ready" }>> {
      const validatedProfile = validateHouseholdProfile(profile);
      const encryptedProfile = await cipher.encryptJson(rawKey, PROFILE_AAD, validatedProfile);
      const request =
        timezone !== undefined ? { encryptedProfile, timezone } : { encryptedProfile };
      const state = await householdClient.updateProfile(request);
      if (!state.initialized) {
        throw new DomainError("INVALID_STATE_TRANSITION", "Household is not initialized.");
      }

      return {
        kind: "ready",
        household: state.household,
        profile: validatedProfile,
        rawKey,
      };
    },

    async swapRoles(
      rawKey: Uint8Array,
      profile: HouseholdProfile,
      balanceMode: RoleSwapBalanceMode,
    ): Promise<Extract<SessionViewState, { readonly kind: "ready" }>> {
      const response = await householdClient.swapRoles({
        balanceMode,
        resetEntryId: createId(),
        swapEntryId: createId(),
        idempotencyKey: createId(),
      });

      return {
        kind: "ready",
        household: response.household,
        profile,
        rawKey,
      };
    },
  };
}
