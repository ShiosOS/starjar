import { buildPushPayload } from "@block65/webcrypto-web-push";
import type { PushDeliveryOutcome, PushDeliveryPort } from "../use-cases/notifications";
import type { PushSubscriptionRecord } from "../../shared/domain/notifications/notification-event";
import type { CipherEnvelope } from "../../shared/domain/privacy/cipher-envelope";

export interface VapidEnvConfig {
  readonly VAPID_PUBLIC_KEY?: string | undefined;
  readonly VAPID_PRIVATE_KEY?: string | undefined;
  readonly VAPID_SUBJECT?: string | undefined;
}

export function isVapidConfigured(env: VapidEnvConfig): boolean {
  const pub = env.VAPID_PUBLIC_KEY?.trim() ?? "";
  const priv = env.VAPID_PRIVATE_KEY?.trim() ?? "";
  const subj = env.VAPID_SUBJECT?.trim() ?? "";
  return pub.length > 0 && priv.length > 0 && subj.length > 0;
}

export interface PushPayload {
  readonly v: 1;
  readonly jarId: string;
  readonly eventId: string;
  readonly envelope: {
    readonly v: 1;
    readonly iv: string;
    readonly ct: string;
  };
}

export function createPushPayload(
  jarId: string,
  eventId: string,
  envelope: CipherEnvelope,
): PushPayload {
  return {
    v: 1,
    jarId,
    eventId,
    envelope: {
      v: envelope.v,
      iv: envelope.iv,
      ct: envelope.ct,
    },
  };
}

export function createVapidPushDelivery(env: VapidEnvConfig): PushDeliveryPort {
  return {
    async sendEncryptedPush(
      subscription: PushSubscriptionRecord,
      envelope: CipherEnvelope,
      eventId: string,
      jarId: string,
    ): Promise<PushDeliveryOutcome> {
      const publicKey = env.VAPID_PUBLIC_KEY?.trim();
      const privateKey = env.VAPID_PRIVATE_KEY?.trim();
      const subject = env.VAPID_SUBJECT?.trim();
      if (
        publicKey === undefined ||
        publicKey.length === 0 ||
        privateKey === undefined ||
        privateKey.length === 0 ||
        subject === undefined ||
        subject.length === 0
      ) {
        return "failed";
      }

      try {
        const pushPayload = createPushPayload(jarId, eventId, envelope);
        const payload = await buildPushPayload(
          {
            data: {
              v: pushPayload.v,
              jarId: pushPayload.jarId,
              eventId: pushPayload.eventId,
              envelope: {
                v: pushPayload.envelope.v,
                iv: pushPayload.envelope.iv,
                ct: pushPayload.envelope.ct,
              },
            },
            options: {
              ttl: 86_400,
              urgency: "high",
            },
          },
          {
            endpoint: subscription.endpoint,
            expirationTime: null,
            keys: {
              p256dh: subscription.p256dh,
              auth: subscription.auth,
            },
          },
          {
            subject,
            publicKey,
            privateKey,
          },
        );

        const headers = new Headers();
        headers.set("Authorization", payload.headers.authorization);
        headers.set("TTL", payload.headers.ttl);
        headers.set("Content-Encoding", payload.headers["content-encoding"]);
        headers.set("Content-Length", payload.headers["content-length"]);
        headers.set("Content-Type", payload.headers["content-type"]);
        if (payload.headers.urgency !== undefined) {
          headers.set("Urgency", payload.headers.urgency);
        }
        if (payload.headers.topic !== undefined) {
          headers.set("Topic", payload.headers.topic);
        }

        const response = await fetch(subscription.endpoint, {
          method: payload.method,
          headers,
          body: payload.body,
        });

        if (response.ok) {
          return "delivered";
        }
        if (response.status === 404 || response.status === 410) {
          return "expired";
        }
        return "failed";
      } catch (_error) {
        return "failed";
      }
    },
  };
}
