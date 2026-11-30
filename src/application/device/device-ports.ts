import type { PrivacyLockConfig, ThemePreference } from "../../domain/device/device-preferences";
import type { HouseholdProfile, HouseholdSnapshot } from "../../domain/household/household";
import type { AuthenticatedPartner } from "../../domain/household/partner-slot";
import type { DecryptedActivityItem } from "../activity/activity-session";
import type { DecryptedQuestItem } from "../quests/quest-session";
import type { DecryptedRedemptionItem, DecryptedRewardItem } from "../rewards/reward-session";

export interface ThemePreferencesPort {
  load(): ThemePreference;
  save(preference: ThemePreference): void;
  apply(preference: ThemePreference): void;
}

export interface PrivacyLockPort {
  load(): Promise<PrivacyLockConfig>;
  save(config: PrivacyLockConfig): Promise<void>;
  generateSaltHex(): string;
  hashPin(pin: string, saltHex: string): Promise<string>;
}

export interface OfflineWorkspaceSnapshot {
  readonly partner: AuthenticatedPartner;
  readonly household: HouseholdSnapshot;
  readonly profile: HouseholdProfile;
  readonly quests: readonly DecryptedQuestItem[];
  readonly rewards: readonly DecryptedRewardItem[];
  readonly redemptions: readonly DecryptedRedemptionItem[];
  readonly activity: readonly DecryptedActivityItem[];
  readonly cachedAt: number;
}

export interface OfflineCachePort {
  saveLastPartner(partner: AuthenticatedPartner): void;
  loadLastPartner(): AuthenticatedPartner | null;
  save(scope: string, rawKey: Uint8Array, snapshot: OfflineWorkspaceSnapshot): Promise<void>;
  load(scope: string, rawKey: Uint8Array): Promise<OfflineWorkspaceSnapshot | null>;
  clear(scope: string): Promise<void>;
}

export interface OnlineStatusPort {
  isOnline(): boolean;
  subscribe(onChange: (online: boolean) => void): () => void;
}
