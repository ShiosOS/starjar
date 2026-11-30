import type { AuthSessionClientPort } from "../../application/auth/auth-port";
import type {
  NotifyPushRequest,
  PushClientPort,
  PushConfigDto,
  SavePushSubscriptionRequest,
} from "../../application/notifications/push-client-port";
import type { PushDispatchResult } from "../../application/notifications/use-cases";
import type { PushSubscriptionRecord } from "../../domain/notifications/notification-event";
import { createApiRpcClient, readApiErrorMessage } from "../sync/api-client";

export function createHttpPushClient(authClient: AuthSessionClientPort): PushClientPort {
  const api = createApiRpcClient(() => authClient.getDevPartnerOverride());

  return {
    async getConfig(): Promise<PushConfigDto> {
      const response = await api.api.push.config.$get();
      return response.json();
    },

    async listSubscriptions(): Promise<readonly PushSubscriptionRecord[]> {
      const response = await api.api.push.subscriptions.$get();
      if (!response.ok) {
        throw new Error(await readApiErrorMessage(response, "Failed to load push subscriptions."));
      }
      const data = await response.json();
      return data.subscriptions;
    },

    async saveSubscription(request: SavePushSubscriptionRequest): Promise<PushSubscriptionRecord> {
      const response = await api.api.push.subscriptions.$post({
        json: {
          endpoint: request.endpoint,
          p256dh: request.p256dh,
          auth: request.auth,
          enabledEvents: [...request.enabledEvents],
        },
      });
      if (!response.ok) {
        throw new Error(await readApiErrorMessage(response, "Failed to save push subscription."));
      }
      return response.json();
    },

    async deleteSubscription(endpoint: string): Promise<void> {
      const response = await api.api.push.subscriptions.$delete({
        json: { endpoint },
      });
      if (!response.ok) {
        throw new Error(await readApiErrorMessage(response, "Failed to remove push subscription."));
      }
    },

    async notify(request: NotifyPushRequest): Promise<PushDispatchResult> {
      const response = await api.api.push.notify.$post({
        json: {
          eventId: request.eventId,
          eventType: request.eventType,
          encryptedEnvelope: request.encryptedEnvelope,
        },
      });
      if (!response.ok) {
        throw new Error(await readApiErrorMessage(response, "Failed to dispatch notification."));
      }
      return response.json();
    },
  };
}
