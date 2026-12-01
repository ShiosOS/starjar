import type { MemberSlot } from "../../shared/domain/household/member-slot";
import {
  isJarOrganizerRole,
  PRIMARY_JAR_ID,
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

export interface DispatchEncryptedPushCommand {
  readonly targetSlot: MemberSlot;
  readonly targetMemberId?: MemberId;
  readonly jarId?: string;
  readonly eventId: string;
  readonly eventType: NotificationEventType;
  readonly encryptedEnvelope: CipherEnvelope;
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
  if (!trimmed.startsWith("https://") || trimmed.length > 2048) {
    throw new DomainError("INVALID_INPUT", "Push subscription endpoint must be a valid HTTPS URL.");
  }
  return trimmed;
}

async function deliverEncryptedPushBatch(
  subscriptions: readonly PushSubscriptionRecord[],
  delivery: PushDeliveryPort,
  input: {
    readonly jarId: string;
    readonly eventId: string;
    readonly eventType: NotificationEventType;
    readonly encryptedEnvelope: CipherEnvelope;
  },
  nowMs: number,
  pruneExpired: (endpoints: readonly string[]) => void,
): Promise<PushDispatchResult> {
  let sent = 0;
  let pruned = 0;
  let skipped = 0;
  const expiredEndpoints: string[] = [];

  for (const sub of subscriptions) {
    if (!shouldDeliverPush(sub, input.eventType, nowMs, input.jarId)) {
      skipped += 1;
      continue;
    }

    const outcome = await delivery.sendEncryptedPush(
      sub,
      input.encryptedEnvelope,
      input.eventId,
      input.jarId,
    );
    if (outcome === "delivered") {
      sent += 1;
    } else if (outcome === "expired") {
      expiredEndpoints.push(sub.endpoint);
    }
  }

  if (expiredEndpoints.length > 0) {
    pruneExpired(expiredEndpoints);
    pruned = expiredEndpoints.length;
  }

  return { sent, pruned, skipped };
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

  uow.run((repo) => {
    repo.upsertPushSubscription(record);
  });

  return record;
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

export async function dispatchEncryptedPush(
  uow: HouseholdUnitOfWork,
  delivery: PushDeliveryPort,
  command: DispatchEncryptedPushCommand,
  nowMs: number,
): Promise<PushDispatchResult> {
  const targetMemberId = command.targetMemberId ?? command.targetSlot;
  const jarId = command.jarId !== undefined ? validateJarId(command.jarId) : PRIMARY_JAR_ID;
  const subscriptions = uow.run((repo) => repo.listPushSubscriptions(targetMemberId));

  return deliverEncryptedPushBatch(
    subscriptions,
    delivery,
    {
      jarId,
      eventId: command.eventId,
      eventType: command.eventType,
      encryptedEnvelope: command.encryptedEnvelope,
    },
    nowMs,
    (expiredEndpoints) => {
      uow.run((repo) => {
        for (const endpoint of expiredEndpoints) {
          repo.deletePushSubscription(endpoint);
        }
      });
    },
  );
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

  return deliverEncryptedPushBatch(
    subscriptions,
    delivery,
    {
      jarId,
      eventId: command.eventId,
      eventType: command.eventType,
      encryptedEnvelope: command.encryptedEnvelope,
    },
    nowMs,
    (expiredEndpoints) => {
      uow.runMultiJar((repo) => {
        for (const endpoint of expiredEndpoints) {
          repo.deletePushSubscription(endpoint);
        }
      });
    },
  );
}
