import type { MemberSlot } from "../../shared/domain/household/member-slot";
import {
  shouldDeliverPush,
  validateQuietHours,
  type NotificationEventType,
  type PushSubscriptionRecord,
} from "../../shared/domain/notifications/notification-event";
import type { CipherEnvelope } from "../../shared/domain/privacy/cipher-envelope";
import { DomainError } from "../../shared/domain/shared/errors";
import type { HouseholdUnitOfWork } from "./household-repository";

export type PushDeliveryOutcome = "delivered" | "expired" | "failed";

export interface PushDeliveryPort {
  sendEncryptedPush(
    subscription: PushSubscriptionRecord,
    envelope: CipherEnvelope,
    eventId: string,
  ): Promise<PushDeliveryOutcome>;
}

export interface RegisterPushSubscriptionCommand {
  readonly actor: MemberSlot;
  readonly id: string;
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
  readonly enabledEvents: readonly NotificationEventType[];
  readonly quietStartMinutes?: number | null;
  readonly quietEndMinutes?: number | null;
  readonly timezone?: string | null;
}

export interface DispatchEncryptedPushCommand {
  readonly targetSlot: MemberSlot;
  readonly eventId: string;
  readonly eventType: NotificationEventType;
  readonly encryptedEnvelope: CipherEnvelope;
}

export interface PushDispatchResult {
  readonly sent: number;
  readonly pruned: number;
  readonly skipped: number;
}

export interface PushSubscriptionListDto {
  readonly subscriptions: readonly PushSubscriptionRecord[];
}

function validateHttpsEndpoint(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("https://") || trimmed.length > 2048) {
    throw new DomainError("INVALID_INPUT", "Push subscription endpoint must be a valid HTTPS URL.");
  }
  return trimmed;
}

export function listMyPushSubscriptions(
  uow: HouseholdUnitOfWork,
  actor: MemberSlot,
): PushSubscriptionListDto {
  return uow.run((repo) => ({
    subscriptions: repo.listPushSubscriptions(actor),
  }));
}

export function registerPushSubscription(
  uow: HouseholdUnitOfWork,
  command: RegisterPushSubscriptionCommand,
  nowMs: number,
): PushSubscriptionRecord {
  const endpoint = validateHttpsEndpoint(command.endpoint);
  const p256dh = command.p256dh.trim();
  const auth = command.auth.trim();
  if (p256dh.length === 0 || auth.length === 0) {
    throw new DomainError("INVALID_INPUT", "Push subscription encryption keys are required.");
  }

  const quietHours = validateQuietHours({
    quietStartMinutes: command.quietStartMinutes ?? null,
    quietEndMinutes: command.quietEndMinutes ?? null,
    timezone: command.timezone ?? null,
  });
  const dedupedEvents = Array.from(new Set(command.enabledEvents));
  const record: PushSubscriptionRecord = {
    id: command.id.trim() || endpoint,
    memberSlot: command.actor,
    endpoint,
    p256dh,
    auth,
    enabledEvents: dedupedEvents,
    quietStartMinutes: quietHours.quietStartMinutes,
    quietEndMinutes: quietHours.quietEndMinutes,
    timezone: quietHours.timezone,
    createdAt: nowMs,
    lastSeenAt: nowMs,
  };

  uow.run((repo) => {
    repo.upsertPushSubscription(record);
  });

  return record;
}

export function unregisterPushSubscription(
  uow: HouseholdUnitOfWork,
  actor: MemberSlot,
  endpoint: string,
): void {
  const cleanEndpoint = validateHttpsEndpoint(endpoint);
  uow.run((repo) => {
    repo.deletePushSubscription(cleanEndpoint, actor);
  });
}

export async function dispatchEncryptedPush(
  uow: HouseholdUnitOfWork,
  delivery: PushDeliveryPort,
  command: DispatchEncryptedPushCommand,
  nowMs: number,
): Promise<PushDispatchResult> {
  const subscriptions = uow.run((repo) => repo.listPushSubscriptions(command.targetSlot));

  let sent = 0;
  let pruned = 0;
  let skipped = 0;
  const expiredEndpoints: string[] = [];

  for (const sub of subscriptions) {
    if (!shouldDeliverPush(sub, command.eventType, nowMs)) {
      skipped += 1;
      continue;
    }

    const outcome = await delivery.sendEncryptedPush(
      sub,
      command.encryptedEnvelope,
      command.eventId,
    );
    if (outcome === "delivered") {
      sent += 1;
    } else if (outcome === "expired") {
      expiredEndpoints.push(sub.endpoint);
    }
  }

  if (expiredEndpoints.length > 0) {
    uow.run((repo) => {
      for (const endpoint of expiredEndpoints) {
        repo.deletePushSubscription(endpoint);
      }
    });
    pruned = expiredEndpoints.length;
  }

  return { sent, pruned, skipped };
}
