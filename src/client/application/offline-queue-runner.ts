import type { AuthenticatedMember } from "../../shared/domain/household/member-slot";
import { errorText, jarDataScopeFor } from "./controller-types";
import {
  isNetworkError,
  type ClientApiPort,
  type OfflineMutationPayload,
  type OfflineQueuePort,
  type OnlineStatusPort,
  type QueuedOfflineMutation,
} from "./ports";

export async function dispatchQueuedPayload(
  api: ClientApiPort,
  jarId: string,
  payload: OfflineMutationPayload,
): Promise<void> {
  switch (payload.kind) {
    case "adjust_points":
      await api.adjustPoints(
        {
          kind: payload.adjustmentKind,
          amount: payload.amount,
          entryId: payload.entryId,
          encryptedMeta: payload.encryptedMeta,
          idempotencyKey: payload.idempotencyKey,
        },
        jarId,
      );
      return;
    case "complete_quest":
      await api.completeQuest(
        payload.questId,
        {
          entryId: payload.entryId,
          submissionId: payload.submissionId,
          encryptedNote: payload.encryptedNote,
          encryptedActivityMeta: payload.encryptedActivityMeta,
          idempotencyKey: payload.idempotencyKey,
        },
        jarId,
      );
      return;
    case "approve_quest":
      await api.approveQuest(
        payload.questId,
        {
          entryId: payload.entryId,
          encryptedApprovalNote: payload.encryptedApprovalNote,
          encryptedActivityMeta: payload.encryptedActivityMeta,
          idempotencyKey: payload.idempotencyKey,
        },
        jarId,
      );
      return;
    case "redeem_reward":
      await api.redeemReward(
        payload.rewardId,
        {
          redemptionId: payload.redemptionId,
          entryId: payload.entryId,
          encryptedSnapshot: payload.encryptedSnapshot,
          encryptedActivityMeta: payload.encryptedActivityMeta,
          idempotencyKey: payload.idempotencyKey,
        },
        jarId,
      );
      return;
  }
}

export async function replayQueuedMutations(input: {
  readonly member: AuthenticatedMember;
  readonly jarId: string;
  readonly rawKey: Uint8Array;
  readonly epoch: number;
  readonly getRequestEpoch: () => number;
  readonly offlineQueue: OfflineQueuePort;
  readonly onlineStatus: OnlineStatusPort;
  readonly setQueueState: (items: readonly QueuedOfflineMutation[]) => void;
  readonly persistQueue: (
    scope: string,
    rawKey: Uint8Array,
    items: readonly QueuedOfflineMutation[],
    expectedJarId?: string,
  ) => Promise<void>;
  readonly setReplaying: (replaying: boolean) => void;
  readonly dispatchPayload: (jarId: string, payload: OfflineMutationPayload) => Promise<void>;
}): Promise<boolean> {
  const scope = jarDataScopeFor(input.member, input.jarId);
  const loaded = await input.offlineQueue.load(scope, input.rawKey);
  if (input.epoch !== input.getRequestEpoch()) {
    return false;
  }
  input.setQueueState(loaded);
  if (!loaded.some((item) => item.status === "pending")) {
    return false;
  }
  if (!input.onlineStatus.isOnline()) {
    return true;
  }

  input.setReplaying(true);
  let wentOffline = false;
  try {
    let working: readonly QueuedOfflineMutation[] = loaded;
    for (const item of loaded) {
      if (input.epoch !== input.getRequestEpoch()) {
        break;
      }
      if (item.status !== "pending") {
        continue;
      }
      try {
        await input.dispatchPayload(input.jarId, item.payload);
        working = working.filter((entry) => entry.id !== item.id);
        await input.persistQueue(scope, input.rawKey, working, input.jarId);
      } catch (error) {
        if (isNetworkError(error)) {
          wentOffline = true;
          break;
        }
        const failureMessage = errorText(error, "Could not sync this change.");
        working = working.map((entry) =>
          entry.id === item.id
            ? { ...entry, status: "failed", errorMessage: failureMessage }
            : entry,
        );
        await input.persistQueue(scope, input.rawKey, working, input.jarId);
      }
    }
    return wentOffline;
  } finally {
    input.setReplaying(false);
  }
}
