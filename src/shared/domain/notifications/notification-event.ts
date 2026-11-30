import type { PartnerSlot } from "../household/partner-slot";
import { DomainError } from "../shared/errors";

export type NotificationEventType =
  | "quest_submitted"
  | "quest_approved"
  | "quest_rejected"
  | "points_adjusted"
  | "reward_redeemed"
  | "reward_fulfilled"
  | "role_swapped"
  | "test_push";

export const SUBSCRIBABLE_NOTIFICATION_EVENTS: readonly NotificationEventType[] = [
  "quest_submitted",
  "quest_approved",
  "quest_rejected",
  "points_adjusted",
  "reward_redeemed",
  "reward_fulfilled",
  "role_swapped",
];

export const ALL_NOTIFICATION_EVENTS: readonly NotificationEventType[] = [
  ...SUBSCRIBABLE_NOTIFICATION_EVENTS,
  "test_push",
];

export function parseNotificationEventType(raw: string): NotificationEventType | null {
  for (const event of ALL_NOTIFICATION_EVENTS) {
    if (event === raw) {
      return event;
    }
  }
  return null;
}

export interface PushSubscriptionRecord {
  readonly id: string;
  readonly partnerSlot: PartnerSlot;
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
  readonly enabledEvents: readonly NotificationEventType[];
  readonly createdAt: number;
  readonly lastSeenAt: number;
}

export interface DiscreetModeConfig {
  readonly enabled: boolean;
  readonly coverTitle: string;
  readonly coverBody: string;
}

export const DEFAULT_DISCREET_CONFIG: DiscreetModeConfig = {
  enabled: false,
  coverTitle: "Our Points",
  coverBody: "New update available",
};

export interface DecryptedPushContent {
  readonly title: string;
  readonly body: string;
  readonly url?: string;
}

export function validateDiscreetConfig(config: DiscreetModeConfig): DiscreetModeConfig {
  const coverTitle = config.coverTitle.trim();
  const coverBody = config.coverBody.trim();
  if (coverTitle.length === 0 || coverTitle.length > 60) {
    throw new DomainError(
      "INVALID_INPUT",
      "Discreet cover title must be between 1 and 60 characters.",
    );
  }
  if (coverBody.length === 0 || coverBody.length > 140) {
    throw new DomainError(
      "INVALID_INPUT",
      "Discreet cover body must be between 1 and 140 characters.",
    );
  }
  return {
    enabled: config.enabled,
    coverTitle,
    coverBody,
  };
}

export function shouldDeliverPush(
  subscription: PushSubscriptionRecord,
  eventType: NotificationEventType,
): boolean {
  if (eventType === "test_push") {
    return true;
  }
  return subscription.enabledEvents.includes(eventType);
}

export function resolveNotificationDisplay(input: {
  readonly discreet: DiscreetModeConfig;
  readonly decrypted: DecryptedPushContent | null;
}): { readonly title: string; readonly body: string; readonly url: string } {
  if (input.discreet.enabled || input.decrypted === null) {
    return {
      title: input.discreet.coverTitle,
      body: input.discreet.coverBody,
      url: "/",
    };
  }
  return {
    title: input.decrypted.title,
    body: input.decrypted.body,
    url: input.decrypted.url ?? "/",
  };
}
