import type {
  DiscreetModeConfig,
  NotificationEventType,
  PushSubscriptionRecord,
} from "../../domain/notifications/notification-event";
import type { CipherEnvelope } from "../../domain/privacy/cipher-envelope";
import type { PushDispatchResult } from "./use-cases";

export interface PushConfigDto {
  readonly vapidPublicKey: string | null;
  readonly configured: boolean;
}

export interface SavePushSubscriptionRequest {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
  readonly enabledEvents: readonly NotificationEventType[];
}

export interface NotifyPushRequest {
  readonly eventId: string;
  readonly eventType: NotificationEventType;
  readonly encryptedEnvelope: CipherEnvelope;
}

export interface PushClientPort {
  getConfig(): Promise<PushConfigDto>;
  listSubscriptions(): Promise<readonly PushSubscriptionRecord[]>;
  saveSubscription(request: SavePushSubscriptionRequest): Promise<PushSubscriptionRecord>;
  deleteSubscription(endpoint: string): Promise<void>;
  notify(request: NotifyPushRequest): Promise<PushDispatchResult>;
}

export interface DiscreetPreferencesPort {
  load(): Promise<DiscreetModeConfig>;
  save(config: DiscreetModeConfig): Promise<void>;
}

export interface BrowserPushSubscriptionKeys {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
}

export type BrowserNotificationPermission = "default" | "granted" | "denied" | "unsupported";

export interface BrowserPushPort {
  isSupported(): boolean;
  getPermission(): BrowserNotificationPermission;
  registerServiceWorker(): Promise<void>;
  getCurrentSubscription(): Promise<BrowserPushSubscriptionKeys | null>;
  subscribe(vapidPublicKey: string): Promise<BrowserPushSubscriptionKeys>;
  unsubscribe(): Promise<string | null>;
}
