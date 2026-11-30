import {
  SUBSCRIBABLE_NOTIFICATION_EVENTS,
  validateDiscreetConfig,
  type DecryptedPushContent,
  type DiscreetModeConfig,
  type NotificationEventType,
} from "../../domain/notifications/notification-event";
import type { AadContext } from "../../domain/privacy/cipher-envelope";
import type { CipherPort } from "../privacy/crypto-port";
import type { DiscreetPreferencesPort, PushClientPort, PushConfigDto } from "./push-client-port";
import type { PushDispatchResult } from "./use-cases";

export interface PushSessionService {
  getConfig(): Promise<PushConfigDto>;
  loadDiscreetConfig(): Promise<DiscreetModeConfig>;
  saveDiscreetConfig(config: DiscreetModeConfig): Promise<DiscreetModeConfig>;
  getActiveSubscriptionEvents(endpoint: string | null): Promise<readonly NotificationEventType[]>;
  saveSubscription(input: {
    readonly endpoint: string;
    readonly p256dh: string;
    readonly auth: string;
    readonly enabledEvents: readonly NotificationEventType[];
  }): Promise<void>;
  removeSubscription(endpoint: string): Promise<void>;
  sendEncryptedEvent(
    rawKey: Uint8Array,
    eventType: NotificationEventType,
    content: DecryptedPushContent,
  ): Promise<PushDispatchResult>;
}

export function pushPayloadAad(eventId: string): AadContext {
  return { entity: "push", id: eventId, field: "payload" };
}

export function createPushSessionService(deps: {
  readonly pushClient: PushClientPort;
  readonly discreetStore: DiscreetPreferencesPort;
  readonly cipher: CipherPort;
  readonly createId: () => string;
}): PushSessionService {
  const { pushClient, discreetStore, cipher, createId } = deps;

  return {
    getConfig(): Promise<PushConfigDto> {
      return pushClient.getConfig();
    },

    loadDiscreetConfig(): Promise<DiscreetModeConfig> {
      return discreetStore.load();
    },

    async saveDiscreetConfig(config: DiscreetModeConfig): Promise<DiscreetModeConfig> {
      const validated = validateDiscreetConfig(config);
      await discreetStore.save(validated);
      return validated;
    },

    async getActiveSubscriptionEvents(
      endpoint: string | null,
    ): Promise<readonly NotificationEventType[]> {
      if (endpoint === null) {
        return SUBSCRIBABLE_NOTIFICATION_EVENTS;
      }
      const subs = await pushClient.listSubscriptions();
      const match = subs.find((s) => s.endpoint === endpoint);
      return match?.enabledEvents ?? SUBSCRIBABLE_NOTIFICATION_EVENTS;
    },

    async saveSubscription(input: {
      readonly endpoint: string;
      readonly p256dh: string;
      readonly auth: string;
      readonly enabledEvents: readonly NotificationEventType[];
    }): Promise<void> {
      await pushClient.saveSubscription(input);
    },

    async removeSubscription(endpoint: string): Promise<void> {
      await pushClient.deleteSubscription(endpoint);
    },

    async sendEncryptedEvent(
      rawKey: Uint8Array,
      eventType: NotificationEventType,
      content: DecryptedPushContent,
    ): Promise<PushDispatchResult> {
      const eventId = createId();
      const encryptedEnvelope = await cipher.encryptJson(rawKey, pushPayloadAad(eventId), content);
      return pushClient.notify({
        eventId,
        eventType,
        encryptedEnvelope,
      });
    },
  };
}
