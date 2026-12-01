import type { MemberSlot } from "../household/member-slot";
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

export interface QuietHoursConfig {
  readonly quietStartMinutes: number | null;
  readonly quietEndMinutes: number | null;
  readonly timezone: string | null;
}

export interface PushSubscriptionRecord extends QuietHoursConfig {
  readonly id: string;
  readonly memberSlot: MemberSlot;
  readonly memberId: string;
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
  readonly enabledEvents: readonly NotificationEventType[];
  readonly mutedJarIds: readonly string[];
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
  coverTitle: "Starjar",
  coverBody: "New update available",
};

export interface DecryptedPushContent {
  readonly title: string;
  readonly body: string;
  readonly url?: string;
}

function isValidQuietMinute(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= 1439;
}

export function validateQuietHours(input: QuietHoursConfig): QuietHoursConfig {
  const { quietStartMinutes, quietEndMinutes, timezone } = input;
  if (quietStartMinutes === null && quietEndMinutes === null && timezone === null) {
    return { quietStartMinutes: null, quietEndMinutes: null, timezone: null };
  }
  if (quietStartMinutes === null || quietEndMinutes === null || timezone === null) {
    throw new DomainError(
      "INVALID_INPUT",
      "Quiet hours require start time, end time, and timezone together.",
    );
  }
  if (!isValidQuietMinute(quietStartMinutes) || !isValidQuietMinute(quietEndMinutes)) {
    throw new DomainError(
      "INVALID_INPUT",
      "Quiet hours start and end must be integers between 0 and 1439.",
    );
  }
  const trimmedTz = timezone.trim();
  if (trimmedTz.length === 0 || trimmedTz.length > 64) {
    throw new DomainError(
      "INVALID_INPUT",
      "Quiet hours timezone must be a valid IANA timezone name.",
    );
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmedTz });
  } catch (_error) {
    throw new DomainError("INVALID_INPUT", `Invalid IANA timezone: ${trimmedTz}.`);
  }
  return {
    quietStartMinutes,
    quietEndMinutes,
    timezone: trimmedTz,
  };
}

export function isWithinQuietHours(subscription: QuietHoursConfig, nowMs: number): boolean {
  const { quietStartMinutes: start, quietEndMinutes: end, timezone } = subscription;
  if (start === null || end === null || timezone === null || start === end) {
    return false;
  }
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(nowMs));
  } catch (_error) {
    return false;
  }
  const hourStr = parts.find((part) => part.type === "hour")?.value;
  const minuteStr = parts.find((part) => part.type === "minute")?.value;
  if (hourStr === undefined || minuteStr === undefined) {
    return false;
  }
  const rawHour = Number(hourStr);
  const minute = Number(minuteStr);
  const hour = rawHour === 24 ? 0 : rawHour;
  const localMinutes = hour * 60 + minute;
  if (start > end) {
    return localMinutes >= start || localMinutes < end;
  }
  return localMinutes >= start && localMinutes < end;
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
  nowMs?: number,
  jarId?: string,
): boolean {
  if (eventType === "test_push") {
    return true;
  }
  if (jarId !== undefined && subscription.mutedJarIds.includes(jarId)) {
    return false;
  }
  if (!subscription.enabledEvents.includes(eventType)) {
    return false;
  }
  if (nowMs !== undefined && isWithinQuietHours(subscription, nowMs)) {
    return false;
  }
  return true;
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
