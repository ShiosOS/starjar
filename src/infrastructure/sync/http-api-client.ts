import * as v from "valibot";
import type {
  ActivityClientPort,
  AdjustPointsRequest,
  AdjustPointsResponseDto,
} from "../../application/activity/activity-client-port";
import type { ActivityPageDto } from "../../application/activity/use-cases";
import type { AuthSessionClientPort } from "../../application/auth/auth-port";
import type {
  HouseholdClientPort,
  InitializeHouseholdRequest,
  SwapRolesRequest,
  SwapRolesResponse,
  UpdateHouseholdProfileRequest,
} from "../../application/household/household-client-port";
import type { HouseholdStateDto } from "../../application/household/use-cases";
import type {
  NotifyPushRequest,
  PushClientPort,
  PushConfigDto,
  SavePushSubscriptionRequest,
} from "../../application/notifications/push-client-port";
import type { PushDispatchResult } from "../../application/notifications/use-cases";
import type {
  ApproveQuestRequest,
  CompleteQuestRequest,
  CreateQuestRequest,
  QuestActionResponseDto,
  QuestClientPort,
  RejectQuestRequest,
  UpdateQuestRequest,
} from "../../application/quests/quest-client-port";
import type { QuestListDto, QuestMutationDto } from "../../application/quests/use-cases";
import type {
  CreateRewardRequest,
  FulfillRedemptionRequest,
  RedeemRewardRequest,
  RedemptionActionResponseDto,
  RefundRedemptionRequest,
  RewardClientPort,
  UpdateRewardRequest,
} from "../../application/rewards/reward-client-port";
import type { RewardMutationDto, ShopDto } from "../../application/rewards/use-cases";
import {
  parsePartnerSlot,
  type AuthenticatedPartner,
  type PartnerSlot,
} from "../../domain/household/partner-slot";
import type { PushSubscriptionRecord } from "../../domain/notifications/notification-event";
import {
  activityPageDtoSchema,
  adjustPointsResponseSchema,
  apiErrorBodySchema,
  authenticatedPartnerSchema,
  householdStateDtoSchema,
  pushConfigDtoSchema,
  pushDispatchResultSchema,
  pushSubscriptionListDtoSchema,
  pushSubscriptionSchema,
  questActionResponseSchema,
  questListDtoSchema,
  questMutationDtoSchema,
  redemptionActionResponseSchema,
  rewardMutationDtoSchema,
  shopDtoSchema,
  swapRolesResponseSchema,
} from "../../shared/contracts/wire-schemas";

const DEV_PARTNER_STORAGE_KEY = "our-points:dev-partner";

export type HttpApiClient = AuthSessionClientPort &
  HouseholdClientPort &
  ActivityClientPort &
  QuestClientPort &
  RewardClientPort &
  PushClientPort;

export interface HttpApiClientOptions {
  readonly fetchFn?: typeof fetch;
  readonly storage?: Pick<Storage, "getItem" | "setItem"> | null;
}

function readStoredDevPartner(storage: Pick<Storage, "getItem" | "setItem"> | null): PartnerSlot {
  if (storage === null) {
    return "partner_a";
  }
  try {
    const raw = storage.getItem(DEV_PARTNER_STORAGE_KEY);
    return raw === null ? "partner_a" : (parsePartnerSlot(raw) ?? "partner_a");
  } catch {
    return "partner_a";
  }
}

function isStorageLike(value: unknown): value is Pick<Storage, "getItem" | "setItem"> {
  return (
    typeof value === "object" &&
    value !== null &&
    "getItem" in value &&
    "setItem" in value &&
    typeof value.getItem === "function" &&
    typeof value.setItem === "function"
  );
}

function defaultStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  if (!("localStorage" in globalThis)) {
    return null;
  }
  const candidate: unknown = globalThis.localStorage;
  return isStorageLike(candidate) ? candidate : null;
}

export function createHttpApiClient(options: HttpApiClientOptions = {}): HttpApiClient {
  const fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
  const storage = options.storage !== undefined ? options.storage : defaultStorage();
  let devPartner: PartnerSlot = readStoredDevPartner(storage);

  async function readErrorMessage(response: Response, fallback: string): Promise<string> {
    try {
      const parsed = v.safeParse(apiErrorBodySchema, await response.json());
      return parsed.success ? parsed.output.message : fallback;
    } catch {
      return fallback;
    }
  }

  async function requestJson<T>(input: {
    readonly method: "GET" | "POST" | "PATCH" | "DELETE";
    readonly path: string;
    readonly schema: v.GenericSchema<T>;
    readonly fallbackError: string;
    readonly body?: unknown;
    readonly idempotencyKey?: string;
  }): Promise<T> {
    const headers = new Headers();
    headers.set("X-Dev-Partner", devPartner);
    if (input.idempotencyKey !== undefined) {
      headers.set("Idempotency-Key", input.idempotencyKey);
    }
    if (input.body !== undefined) {
      headers.set("Content-Type", "application/json");
    }

    const init: RequestInit =
      input.body !== undefined
        ? { method: input.method, headers, body: JSON.stringify(input.body) }
        : { method: input.method, headers };

    const response = await fetchFn(input.path, init);
    if (!response.ok) {
      throw new Error(await readErrorMessage(response, input.fallbackError));
    }

    const payload: unknown = await response.json();
    const parsed = v.safeParse(input.schema, payload);
    if (!parsed.success) {
      throw new Error(`Unexpected response format from ${input.path}.`);
    }
    return parsed.output;
  }

  async function requestVoid(input: {
    readonly method: "DELETE";
    readonly path: string;
    readonly fallbackError: string;
    readonly body?: unknown;
  }): Promise<void> {
    const headers = new Headers();
    headers.set("X-Dev-Partner", devPartner);
    if (input.body !== undefined) {
      headers.set("Content-Type", "application/json");
    }

    const init: RequestInit =
      input.body !== undefined
        ? { method: input.method, headers, body: JSON.stringify(input.body) }
        : { method: input.method, headers };

    const response = await fetchFn(input.path, init);
    if (!response.ok) {
      throw new Error(await readErrorMessage(response, input.fallbackError));
    }
  }

  return {
    getDevPartnerOverride(): PartnerSlot {
      return devPartner;
    },

    setDevPartnerOverride(slot: PartnerSlot): void {
      devPartner = slot;
      if (storage === null) {
        return;
      }
      try {
        storage.setItem(DEV_PARTNER_STORAGE_KEY, slot);
      } catch {
        return;
      }
    },

    getCurrentPartner(): Promise<AuthenticatedPartner> {
      return requestJson({
        method: "GET",
        path: "/api/me",
        schema: authenticatedPartnerSchema,
        fallbackError: "Access denied. Please sign in through Cloudflare Access.",
      });
    },

    getState(): Promise<HouseholdStateDto> {
      return requestJson({
        method: "GET",
        path: "/api/household",
        schema: householdStateDtoSchema,
        fallbackError: "Failed to load household state.",
      });
    },

    initialize(request: InitializeHouseholdRequest): Promise<HouseholdStateDto> {
      return requestJson({
        method: "POST",
        path: "/api/household/init",
        schema: householdStateDtoSchema,
        fallbackError: "Failed to initialize household.",
        body: request,
      });
    },

    updateProfile(request: UpdateHouseholdProfileRequest): Promise<HouseholdStateDto> {
      return requestJson({
        method: "PATCH",
        path: "/api/household/profile",
        schema: householdStateDtoSchema,
        fallbackError: "Failed to update household profile.",
        body: request,
      });
    },

    swapRoles(request: SwapRolesRequest): Promise<SwapRolesResponse> {
      return requestJson({
        method: "POST",
        path: "/api/household/swap-roles",
        schema: swapRolesResponseSchema,
        fallbackError: "Failed to swap roles.",
        idempotencyKey: request.idempotencyKey,
        body: {
          balanceMode: request.balanceMode,
          resetEntryId: request.resetEntryId,
          swapEntryId: request.swapEntryId,
        },
      });
    },

    adjustPoints(request: AdjustPointsRequest): Promise<AdjustPointsResponseDto> {
      return requestJson({
        method: "POST",
        path: "/api/points/adjust",
        schema: adjustPointsResponseSchema,
        fallbackError: "Failed to adjust points.",
        idempotencyKey: request.idempotencyKey,
        body: {
          kind: request.kind,
          amount: request.amount,
          entryId: request.entryId,
          encryptedMeta: request.encryptedMeta,
        },
      });
    },

    listActivity(limit?: number, beforeSeq?: number): Promise<ActivityPageDto> {
      const params = new URLSearchParams();
      if (limit !== undefined) {
        params.set("limit", String(limit));
      }
      if (beforeSeq !== undefined) {
        params.set("beforeSeq", String(beforeSeq));
      }
      const query = params.toString();
      return requestJson({
        method: "GET",
        path: query.length > 0 ? `/api/activity?${query}` : "/api/activity",
        schema: activityPageDtoSchema,
        fallbackError: "Failed to load activity.",
      });
    },

    listQuests(includeArchived = false): Promise<QuestListDto> {
      return requestJson({
        method: "GET",
        path: includeArchived ? "/api/quests?includeArchived=true" : "/api/quests",
        schema: questListDtoSchema,
        fallbackError: "Failed to load quests.",
      });
    },

    createQuest(request: CreateQuestRequest): Promise<QuestMutationDto> {
      return requestJson({
        method: "POST",
        path: "/api/quests",
        schema: questMutationDtoSchema,
        fallbackError: "Failed to create quest.",
        body: request,
      });
    },

    updateQuest(questId: string, request: UpdateQuestRequest): Promise<QuestMutationDto> {
      return requestJson({
        method: "PATCH",
        path: `/api/quests/${encodeURIComponent(questId)}`,
        schema: questMutationDtoSchema,
        fallbackError: "Failed to update quest.",
        body: request,
      });
    },

    archiveQuest(questId: string): Promise<QuestMutationDto> {
      return requestJson({
        method: "POST",
        path: `/api/quests/${encodeURIComponent(questId)}/archive`,
        schema: questMutationDtoSchema,
        fallbackError: "Failed to archive quest.",
      });
    },

    completeQuest(questId: string, request: CompleteQuestRequest): Promise<QuestActionResponseDto> {
      return requestJson({
        method: "POST",
        path: `/api/quests/${encodeURIComponent(questId)}/complete`,
        schema: questActionResponseSchema,
        fallbackError: "Failed to complete quest.",
        idempotencyKey: request.idempotencyKey,
        body: {
          entryId: request.entryId,
          submissionId: request.submissionId,
          encryptedNote: request.encryptedNote,
          encryptedActivityMeta: request.encryptedActivityMeta,
        },
      });
    },

    approveQuest(questId: string, request: ApproveQuestRequest): Promise<QuestActionResponseDto> {
      return requestJson({
        method: "POST",
        path: `/api/quests/${encodeURIComponent(questId)}/approve`,
        schema: questActionResponseSchema,
        fallbackError: "Failed to approve quest.",
        idempotencyKey: request.idempotencyKey,
        body: {
          entryId: request.entryId,
          encryptedActivityMeta: request.encryptedActivityMeta,
        },
      });
    },

    rejectQuest(questId: string, request: RejectQuestRequest): Promise<QuestActionResponseDto> {
      return requestJson({
        method: "POST",
        path: `/api/quests/${encodeURIComponent(questId)}/reject`,
        schema: questActionResponseSchema,
        fallbackError: "Failed to send quest back.",
        body: {
          encryptedRejectionNote: request.encryptedRejectionNote,
        },
      });
    },

    listShop(includeInactive = false): Promise<ShopDto> {
      return requestJson({
        method: "GET",
        path: includeInactive ? "/api/shop?includeInactive=true" : "/api/shop",
        schema: shopDtoSchema,
        fallbackError: "Failed to load shop.",
      });
    },

    createReward(request: CreateRewardRequest): Promise<RewardMutationDto> {
      return requestJson({
        method: "POST",
        path: "/api/rewards",
        schema: rewardMutationDtoSchema,
        fallbackError: "Failed to create reward.",
        body: request,
      });
    },

    updateReward(rewardId: string, request: UpdateRewardRequest): Promise<RewardMutationDto> {
      return requestJson({
        method: "PATCH",
        path: `/api/rewards/${encodeURIComponent(rewardId)}`,
        schema: rewardMutationDtoSchema,
        fallbackError: "Failed to update reward.",
        body: request,
      });
    },

    redeemReward(
      rewardId: string,
      request: RedeemRewardRequest,
    ): Promise<RedemptionActionResponseDto> {
      return requestJson({
        method: "POST",
        path: `/api/rewards/${encodeURIComponent(rewardId)}/redeem`,
        schema: redemptionActionResponseSchema,
        fallbackError: "Failed to redeem reward.",
        idempotencyKey: request.idempotencyKey,
        body: {
          redemptionId: request.redemptionId,
          entryId: request.entryId,
          encryptedSnapshot: request.encryptedSnapshot,
          encryptedActivityMeta: request.encryptedActivityMeta,
        },
      });
    },

    fulfillRedemption(
      redemptionId: string,
      request: FulfillRedemptionRequest,
    ): Promise<RedemptionActionResponseDto> {
      return requestJson({
        method: "POST",
        path: `/api/redemptions/${encodeURIComponent(redemptionId)}/fulfill`,
        schema: redemptionActionResponseSchema,
        fallbackError: "Failed to fulfill redemption.",
        idempotencyKey: request.idempotencyKey,
        body: {
          encryptedResolvedNote: request.encryptedResolvedNote,
        },
      });
    },

    refundRedemption(
      redemptionId: string,
      request: RefundRedemptionRequest,
    ): Promise<RedemptionActionResponseDto> {
      return requestJson({
        method: "POST",
        path: `/api/redemptions/${encodeURIComponent(redemptionId)}/refund`,
        schema: redemptionActionResponseSchema,
        fallbackError: "Failed to refund redemption.",
        idempotencyKey: request.idempotencyKey,
        body: {
          entryId: request.entryId,
          encryptedResolvedNote: request.encryptedResolvedNote,
          encryptedActivityMeta: request.encryptedActivityMeta,
        },
      });
    },

    getConfig(): Promise<PushConfigDto> {
      return requestJson({
        method: "GET",
        path: "/api/push/config",
        schema: pushConfigDtoSchema,
        fallbackError: "Failed to load push config.",
      });
    },

    async listSubscriptions(): Promise<readonly PushSubscriptionRecord[]> {
      const data = await requestJson({
        method: "GET",
        path: "/api/push/subscriptions",
        schema: pushSubscriptionListDtoSchema,
        fallbackError: "Failed to load push subscriptions.",
      });
      return data.subscriptions;
    },

    saveSubscription(request: SavePushSubscriptionRequest): Promise<PushSubscriptionRecord> {
      return requestJson({
        method: "POST",
        path: "/api/push/subscriptions",
        schema: pushSubscriptionSchema,
        fallbackError: "Failed to save push subscription.",
        body: {
          endpoint: request.endpoint,
          p256dh: request.p256dh,
          auth: request.auth,
          enabledEvents: [...request.enabledEvents],
        },
      });
    },

    deleteSubscription(endpoint: string): Promise<void> {
      return requestVoid({
        method: "DELETE",
        path: "/api/push/subscriptions",
        fallbackError: "Failed to remove push subscription.",
        body: { endpoint },
      });
    },

    notify(request: NotifyPushRequest): Promise<PushDispatchResult> {
      return requestJson({
        method: "POST",
        path: "/api/push/notify",
        schema: pushDispatchResultSchema,
        fallbackError: "Failed to dispatch notification.",
        body: request,
      });
    },
  };
}
