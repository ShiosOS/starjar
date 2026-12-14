import type { MemberSlot } from "../../shared/domain/household/member-slot";
import {
  isJarOrganizerRole,
  validateJarId,
  validateMemberId,
  type MemberId,
} from "../../shared/domain/jars/jar";
import {
  shouldDeliverPush,
  validateQuietHours,
  type NotificationEventType,
  type PushSubscriptionRecord,
} from "../../shared/domain/notifications/notification-event";
import type { CipherEnvelope } from "../../shared/domain/privacy/cipher-envelope";
import { DomainError } from "../../shared/domain/shared/errors";
import type { HouseholdUnitOfWork, MultiJarUnitOfWork } from "./household-repository";

export type PushDeliveryOutcome = "delivered" | "expired" | "failed";

export interface PushDeliveryPort {
  sendEncryptedPush(
    subscription: PushSubscriptionRecord,
    envelope: CipherEnvelope,
    eventId: string,
    jarId: string,
  ): Promise<PushDeliveryOutcome>;
}

export interface RegisterPushSubscriptionCommand {
  readonly actor: MemberSlot;
  readonly memberId?: MemberId;
  readonly id: string;
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
  readonly enabledEvents: readonly NotificationEventType[];
  readonly mutedJarIds?: readonly string[];
  readonly quietStartMinutes?: number | null;
  readonly quietEndMinutes?: number | null;
  readonly timezone?: string | null;
}

export interface DispatchJarEncryptedPushCommand {
  readonly jarId: string;
  readonly actorMemberId: MemberId;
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
  if (trimmed.length === 0 || trimmed.length > 2048) {
    throw new DomainError("INVALID_INPUT", "Push subscription endpoint must be a valid HTTPS URL.");
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" || parsed.hostname.length === 0) {
      throw new DomainError(
        "INVALID_INPUT",
        "Push subscription endpoint must be a valid HTTPS URL.",
      );
    }
  } catch (error) {
    if (error instanceof DomainError) {
      throw error;
    }
    throw new DomainError("INVALID_INPUT", "Push subscription endpoint must be a valid HTTPS URL.");
  }
  return trimmed;
}

export function listMyPushSubscriptions(
  uow: HouseholdUnitOfWork,
  actorMemberId: MemberId,
): PushSubscriptionListDto {
  return uow.run((repo) => ({
    subscriptions: repo.listPushSubscriptions(actorMemberId),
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
  const memberId = validateMemberId(command.memberId ?? command.actor);
  const dedupedEvents = Array.from(new Set(command.enabledEvents));
  const dedupedMutedJarIds = Array.from(
    new Set((command.mutedJarIds ?? []).map((jarId) => validateJarId(jarId))),
  );
  const record: PushSubscriptionRecord = {
    id: command.id.trim() || endpoint,
    memberSlot: command.actor,
    memberId,
    endpoint,
    p256dh,
    auth,
    enabledEvents: dedupedEvents,
    mutedJarIds: dedupedMutedJarIds,
    quietStartMinutes: quietHours.quietStartMinutes,
    quietEndMinutes: quietHours.quietEndMinutes,
    timezone: quietHours.timezone,
    createdAt: nowMs,
    lastSeenAt: nowMs,
  };

  return uow.run((repo) => {
    repo.upsertPushSubscription(record);
    return (
      repo.listPushSubscriptions(memberId).find((item) => item.endpoint === endpoint) ?? record
    );
  });
}

export function unregisterPushSubscription(
  uow: HouseholdUnitOfWork,
  actorMemberId: MemberId,
  endpoint: string,
): void {
  const cleanEndpoint = validateHttpsEndpoint(endpoint);
  uow.run((repo) => {
    repo.deletePushSubscription(cleanEndpoint, actorMemberId);
  });
}

export async function dispatchJarEncryptedPush(
  uow: MultiJarUnitOfWork,
  delivery: PushDeliveryPort,
  command: DispatchJarEncryptedPushCommand,
  nowMs: number,
): Promise<PushDispatchResult> {
  const jarId = validateJarId(command.jarId);
  const subscriptions = uow.runMultiJar((repo) => {
    const jar = repo.getJar(jarId);
    const callerMembership = repo.getJarMember(jarId, command.actorMemberId);
    if (jar === null || callerMembership === null) {
      throw new DomainError("NOT_FOUND", "Not Found");
    }
    const callerRecord = repo.getMemberById(command.actorMemberId);
    if (callerRecord !== null && callerRecord.revokedAt !== null) {
      throw new DomainError("NOT_FOUND", "Not Found");
    }

    let targetMemberIds: MemberId[];
    if (command.eventType === "test_push") {
      targetMemberIds = [command.actorMemberId];
    } else {
      const jarMembers = repo.listJarMembers(jarId);
      const activeOthers = jarMembers.filter((member) => {
        if (member.memberId === command.actorMemberId) {
          return false;
        }
        const record = repo.getMemberById(member.memberId);
        return (record?.revokedAt ?? null) === null;
      });
      targetMemberIds =
        callerMembership.role === "earner"
          ? activeOthers
              .filter((member) => isJarOrganizerRole(member.role))
              .map((member) => member.memberId)
          : activeOthers
              .filter((member) => member.role === "earner")
              .map((member) => member.memberId);
    }

    return repo.listPushSubscriptionsForMembers(targetMemberIds);
  });

  let sent = 0;
  let pruned = 0;
  let skipped = 0;
  const expiredEndpoints: string[] = [];

  for (const sub of subscriptions) {
    if (!shouldDeliverPush(sub, command.eventType, nowMs, jarId)) {
      skipped += 1;
      continue;
    }

    const outcome = await delivery.sendEncryptedPush(
      sub,
      command.encryptedEnvelope,
      command.eventId,
      jarId,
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
