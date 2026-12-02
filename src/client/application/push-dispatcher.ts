import type { HouseholdProfile } from "../../shared/domain/household/household";
import type {
  DecryptedPushContent,
  NotificationEventType,
} from "../../shared/domain/notifications/notification-event";
import type { CipherPort, ClientApiPort, PushDispatchResult } from "./ports";
import { pushPayloadAad } from "./workspace-codec";

interface PushDispatcher {
  sendBestEffort(
    rawKey: Uint8Array,
    eventType: NotificationEventType,
    content: DecryptedPushContent,
    jarId?: string,
  ): void;
  sendTestPush(
    rawKey: Uint8Array,
    profile: HouseholdProfile,
    jarId?: string,
  ): Promise<PushDispatchResult>;
}

export function createPushDispatcher(deps: {
  readonly api: Pick<ClientApiPort, "notifyPush">;
  readonly cipher: Pick<CipherPort, "encryptJson">;
  readonly createId: () => string;
}): PushDispatcher {
  return {
    sendBestEffort(
      rawKey: Uint8Array,
      eventType: NotificationEventType,
      content: DecryptedPushContent,
      jarId?: string,
    ): void {
      const eventId = deps.createId();
      void deps.cipher
        .encryptJson(rawKey, pushPayloadAad(eventId, jarId), content)
        .then((encryptedEnvelope) =>
          deps.api.notifyPush({ eventId, eventType, encryptedEnvelope }, jarId),
        )
        .catch(() => undefined);
    },

    async sendTestPush(
      rawKey: Uint8Array,
      profile: HouseholdProfile,
      jarId?: string,
    ): Promise<PushDispatchResult> {
      const eventId = deps.createId();
      const encryptedEnvelope = await deps.cipher.encryptJson(
        rawKey,
        pushPayloadAad(eventId, jarId),
        {
          title: `${profile.currencyEmoji} Starjar Test`,
          body: "End-to-end encrypted push decrypted locally on your device.",
          url: "/",
        },
      );
      return deps.api.notifyPush(
        {
          eventId,
          eventType: "test_push",
          encryptedEnvelope,
        },
        jarId,
      );
    },
  };
}
