import * as v from "valibot";
import {
  activityPageDtoSchema,
  adjustPointsResponseSchema,
  apiErrorBodySchema,
  authenticatedMemberSchema,
  customThemeMutationDtoSchema,
  deleteCustomThemeDtoSchema,
  deleteHouseRuleDtoSchema,
  houseRuleListDtoSchema,
  houseRuleMutationDtoSchema,
  householdStateDtoSchema,
  makeupActionResponseSchema,
  makeupListDtoSchema,
  makeupMutationDtoSchema,
  pushConfigDtoSchema,
  pushDispatchResultSchema,
  pushSubscriptionListDtoSchema,
  pushSubscriptionSchema,
  questActionResponseSchema,
  questListDtoSchema,
  questMutationDtoSchema,
  redemptionActionResponseSchema,
  rewardMutationDtoSchema,
  setActivityReactionResponseSchema,
  shopDtoSchema,
  swapRolesResponseSchema,
  syncStateDtoSchema,
} from "../../shared/contracts/wire-schemas";
import type { ActivityReaction } from "../../shared/domain/activity/activity-entry";
import {
  parseMemberSlot,
  type AuthenticatedMember,
  type MemberSlot,
} from "../../shared/domain/household/member-slot";
import type { PushSubscriptionRecord } from "../../shared/domain/notifications/notification-event";
import {
  ApiHttpError,
  ApiResponseParseError,
  type ActivityPageDto,
  type AdjustPointsResponseDto,
  type ClientApiPort,
  type CustomThemeMutationDto,
  type DeleteCustomThemeDto,
  type DeleteHouseRuleDto,
  type HouseRuleListDto,
  type HouseRuleMutationDto,
  type HouseholdStateDto,
  type MakeupActionResponseDto,
  type MakeupListDto,
  type MakeupMutationDto,
  type PushConfigDto,
  type PushDispatchResult,
  type QuestActionResponseDto,
  type QuestListDto,
  type QuestMutationDto,
  type RedemptionActionResponseDto,
  type ReverseAdjustmentRequest,
  type RewardMutationDto,
  type SavePushSubscriptionRequest,
  type SetActivityReactionResponseDto,
  type ShopDto,
  type SwapRolesResponseDto,
  type SyncStateDto,
  type SyncWorkspaceOptions,
} from "../application/ports";

const DEV_MEMBER_STORAGE_KEY = "starjar:dev-member";

export interface HttpApiClientOptions {
  readonly fetchFn?: typeof fetch;
  readonly storage?: Pick<Storage, "getItem" | "setItem"> | null;
}

function readStoredDevMember(storage: Pick<Storage, "getItem" | "setItem"> | null): MemberSlot {
  if (storage === null) {
    return "member_a";
  }
  try {
    const raw = storage.getItem(DEV_MEMBER_STORAGE_KEY);
    return raw === null ? "member_a" : (parseMemberSlot(raw) ?? "member_a");
  } catch (_error) {
    return "member_a";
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

export function createHttpApiClient(options: HttpApiClientOptions = {}): ClientApiPort {
  const fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
  const storage = options.storage !== undefined ? options.storage : defaultStorage();
  let devMember: MemberSlot = readStoredDevMember(storage);

  async function readErrorBody(
    response: Response,
    fallback: string,
  ): Promise<{ readonly message: string; readonly code: string | null }> {
    try {
      const parsed = v.safeParse(apiErrorBodySchema, await response.json());
      if (parsed.success) {
        return { message: parsed.output.message, code: parsed.output.error };
      }
      return { message: fallback, code: null };
    } catch (_error) {
      return { message: fallback, code: null };
    }
  }

  async function requestJson<T>(input: {
    readonly method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
    readonly path: string;
    readonly schema: v.GenericSchema<T>;
    readonly fallbackError: string;
    readonly body?: unknown;
    readonly idempotencyKey?: string;
  }): Promise<T> {
    const headers = new Headers();
    headers.set("X-Dev-Member", devMember);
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
      const errorBody = await readErrorBody(response, input.fallbackError);
      throw new ApiHttpError(errorBody.message, response.status, errorBody.code);
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch (_error) {
      throw new ApiResponseParseError(`Unexpected response format from ${input.path}.`);
    }
    const parsed = v.safeParse(input.schema, payload);
    if (!parsed.success) {
      throw new ApiResponseParseError(`Unexpected response format from ${input.path}.`);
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
    headers.set("X-Dev-Member", devMember);
    if (input.body !== undefined) {
      headers.set("Content-Type", "application/json");
    }

    const init: RequestInit =
      input.body !== undefined
        ? { method: input.method, headers, body: JSON.stringify(input.body) }
        : { method: input.method, headers };

    const response = await fetchFn(input.path, init);
    if (!response.ok) {
      const errorBody = await readErrorBody(response, input.fallbackError);
      throw new ApiHttpError(errorBody.message, response.status, errorBody.code);
    }
  }

  return {
    getDevMemberOverride(): MemberSlot {
      return devMember;
    },

    setDevMemberOverride(slot: MemberSlot): void {
      if (storage === null) {
        devMember = slot;
        return;
      }
      try {
        storage.setItem(DEV_MEMBER_STORAGE_KEY, slot);
        devMember = slot;
      } catch (_error) {
        devMember = slot;
      }
    },

    getCurrentMember(): Promise<AuthenticatedMember> {
      return requestJson({
        method: "GET",
        path: "/api/me",
        schema: authenticatedMemberSchema,
        fallbackError: "Access denied. Please sign in through Cloudflare Access.",
      });
    },

    syncWorkspace(options: SyncWorkspaceOptions = {}): Promise<SyncStateDto> {
      const params = new URLSearchParams();
      if (options.includeArchivedQuests === true) {
        params.set("includeArchived", "true");
      }
      if (options.includeClearedMakeups === true) {
        params.set("includeCleared", "true");
      }
      if (options.includeInactiveRewards === true) {
        params.set("includeInactive", "true");
      }
      if (options.activityLimit !== undefined) {
        params.set("activityLimit", String(options.activityLimit));
      }
      const query = params.toString();
      return requestJson({
        method: "GET",
        path: query.length > 0 ? `/api/sync?${query}` : "/api/sync",
        schema: syncStateDtoSchema,
        fallbackError: "Failed to sync household state.",
      });
    },

    initializeHousehold(request): Promise<HouseholdStateDto> {
      return requestJson({
        method: "POST",
        path: "/api/household/init",
        schema: householdStateDtoSchema,
        fallbackError: "Failed to initialize household.",
        body: request,
      });
    },

    updateHouseholdProfile(request): Promise<HouseholdStateDto> {
      return requestJson({
        method: "PATCH",
        path: "/api/household/profile",
        schema: householdStateDtoSchema,
        fallbackError: "Failed to update household profile.",
        body: request,
      });
    },

    setPauseMode(paused): Promise<HouseholdStateDto> {
      return requestJson({
        method: "PATCH",
        path: "/api/household/pause",
        schema: householdStateDtoSchema,
        fallbackError: "Failed to update pause mode.",
        body: { paused },
      });
    },

    setPinnedReward(rewardId: string | null): Promise<HouseholdStateDto> {
      return requestJson({
        method: "PATCH",
        path: "/api/household/pinned-reward",
        schema: householdStateDtoSchema,
        fallbackError: "Failed to update pinned goal.",
        body: { rewardId },
      });
    },

    swapRoles(request): Promise<SwapRolesResponseDto> {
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

    adjustPoints(request): Promise<AdjustPointsResponseDto> {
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

    reversePointAdjustment(
      targetEntryId: string,
      request: ReverseAdjustmentRequest,
    ): Promise<AdjustPointsResponseDto> {
      return requestJson({
        method: "POST",
        path: `/api/activity/${encodeURIComponent(targetEntryId)}/reverse`,
        schema: adjustPointsResponseSchema,
        fallbackError: "Failed to reverse adjustment.",
        idempotencyKey: request.idempotencyKey,
        body: {
          entryId: request.entryId,
          encryptedMeta: request.encryptedMeta,
        },
      });
    },

    setActivityReaction(
      entryId: string,
      reaction: ActivityReaction | null,
    ): Promise<SetActivityReactionResponseDto> {
      return requestJson({
        method: "PUT",
        path: `/api/activity/${encodeURIComponent(entryId)}/reaction`,
        schema: setActivityReactionResponseSchema,
        fallbackError: "Failed to save reaction.",
        body: { reaction },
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

    createQuest(request): Promise<QuestMutationDto> {
      return requestJson({
        method: "POST",
        path: "/api/quests",
        schema: questMutationDtoSchema,
        fallbackError: "Failed to create quest.",
        body: request,
      });
    },

    updateQuest(questId, request): Promise<QuestMutationDto> {
      return requestJson({
        method: "PATCH",
        path: `/api/quests/${encodeURIComponent(questId)}`,
        schema: questMutationDtoSchema,
        fallbackError: "Failed to update quest.",
        body: request,
      });
    },

    archiveQuest(questId): Promise<QuestMutationDto> {
      return requestJson({
        method: "POST",
        path: `/api/quests/${encodeURIComponent(questId)}/archive`,
        schema: questMutationDtoSchema,
        fallbackError: "Failed to archive quest.",
      });
    },

    completeQuest(questId, request): Promise<QuestActionResponseDto> {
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

    approveQuest(questId, request): Promise<QuestActionResponseDto> {
      return requestJson({
        method: "POST",
        path: `/api/quests/${encodeURIComponent(questId)}/approve`,
        schema: questActionResponseSchema,
        fallbackError: "Failed to approve quest.",
        idempotencyKey: request.idempotencyKey,
        body: {
          entryId: request.entryId,
          encryptedApprovalNote: request.encryptedApprovalNote ?? null,
          encryptedActivityMeta: request.encryptedActivityMeta,
        },
      });
    },

    rejectQuest(questId, request): Promise<QuestActionResponseDto> {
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

    listHouseRules(): Promise<HouseRuleListDto> {
      return requestJson({
        method: "GET",
        path: "/api/rules",
        schema: houseRuleListDtoSchema,
        fallbackError: "Failed to load house rules.",
      });
    },

    createHouseRule(request): Promise<HouseRuleMutationDto> {
      return requestJson({
        method: "POST",
        path: "/api/rules",
        schema: houseRuleMutationDtoSchema,
        fallbackError: "Failed to create house rule.",
        body: request,
      });
    },

    updateHouseRule(ruleId, request): Promise<HouseRuleMutationDto> {
      return requestJson({
        method: "PATCH",
        path: `/api/rules/${encodeURIComponent(ruleId)}`,
        schema: houseRuleMutationDtoSchema,
        fallbackError: "Failed to update house rule.",
        body: request,
      });
    },

    deleteHouseRule(ruleId): Promise<DeleteHouseRuleDto> {
      return requestJson({
        method: "DELETE",
        path: `/api/rules/${encodeURIComponent(ruleId)}`,
        schema: deleteHouseRuleDtoSchema,
        fallbackError: "Failed to delete house rule.",
      });
    },

    listMakeups(includeCleared = false): Promise<MakeupListDto> {
      return requestJson({
        method: "GET",
        path: includeCleared ? "/api/makeups?includeCleared=true" : "/api/makeups",
        schema: makeupListDtoSchema,
        fallbackError: "Failed to load make-up tasks.",
      });
    },

    createMakeup(request): Promise<MakeupMutationDto> {
      return requestJson({
        method: "POST",
        path: "/api/makeups",
        schema: makeupMutationDtoSchema,
        fallbackError: "Failed to create make-up task.",
        body: request,
      });
    },

    submitMakeupDone(makeupId, request): Promise<MakeupActionResponseDto> {
      return requestJson({
        method: "POST",
        path: `/api/makeups/${encodeURIComponent(makeupId)}/submit`,
        schema: makeupActionResponseSchema,
        fallbackError: "Failed to mark make-up done.",
        body: {
          encryptedNote: request.encryptedNote,
        },
      });
    },

    signOffMakeup(makeupId, request): Promise<MakeupActionResponseDto> {
      return requestJson({
        method: "POST",
        path: `/api/makeups/${encodeURIComponent(makeupId)}/sign-off`,
        schema: makeupActionResponseSchema,
        fallbackError: "Failed to sign off on make-up task.",
        idempotencyKey: request.idempotencyKey,
        body: {
          entryId: request.entryId,
          encryptedActivityMeta: request.encryptedActivityMeta,
        },
      });
    },

    sendBackMakeup(makeupId, request): Promise<MakeupActionResponseDto> {
      return requestJson({
        method: "POST",
        path: `/api/makeups/${encodeURIComponent(makeupId)}/send-back`,
        schema: makeupActionResponseSchema,
        fallbackError: "Failed to send make-up task back.",
        body: {
          encryptedFeedbackNote: request.encryptedFeedbackNote,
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

    createReward(request): Promise<RewardMutationDto> {
      return requestJson({
        method: "POST",
        path: "/api/rewards",
        schema: rewardMutationDtoSchema,
        fallbackError: "Failed to create reward.",
        body: request,
      });
    },

    updateReward(rewardId, request): Promise<RewardMutationDto> {
      return requestJson({
        method: "PATCH",
        path: `/api/rewards/${encodeURIComponent(rewardId)}`,
        schema: rewardMutationDtoSchema,
        fallbackError: "Failed to update reward.",
        body: request,
      });
    },

    redeemReward(rewardId, request): Promise<RedemptionActionResponseDto> {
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

    fulfillRedemption(redemptionId, request): Promise<RedemptionActionResponseDto> {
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

    refundRedemption(redemptionId, request): Promise<RedemptionActionResponseDto> {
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

    createCustomTheme(request): Promise<CustomThemeMutationDto> {
      return requestJson({
        method: "POST",
        path: "/api/themes",
        schema: customThemeMutationDtoSchema,
        fallbackError: "Failed to save custom theme.",
        idempotencyKey: request.idempotencyKey,
        body: {
          id: request.id,
          encryptedPayload: request.encryptedPayload,
        },
      });
    },

    updateCustomTheme(themeId, request): Promise<CustomThemeMutationDto> {
      return requestJson({
        method: "PUT",
        path: `/api/themes/${encodeURIComponent(themeId)}`,
        schema: customThemeMutationDtoSchema,
        fallbackError: "Failed to update custom theme.",
        idempotencyKey: request.idempotencyKey,
        body: {
          encryptedPayload: request.encryptedPayload,
        },
      });
    },

    deleteCustomTheme(themeId, idempotencyKey): Promise<DeleteCustomThemeDto> {
      return requestJson({
        method: "DELETE",
        path: `/api/themes/${encodeURIComponent(themeId)}`,
        schema: deleteCustomThemeDtoSchema,
        fallbackError: "Failed to delete custom theme.",
        idempotencyKey,
      });
    },

    getPushConfig(): Promise<PushConfigDto> {
      return requestJson({
        method: "GET",
        path: "/api/push/config",
        schema: pushConfigDtoSchema,
        fallbackError: "Failed to load push config.",
      });
    },

    async listPushSubscriptions(): Promise<readonly PushSubscriptionRecord[]> {
      const data = await requestJson({
        method: "GET",
        path: "/api/push/subscriptions",
        schema: pushSubscriptionListDtoSchema,
        fallbackError: "Failed to load push subscriptions.",
      });
      return data.subscriptions;
    },

    savePushSubscription(request: SavePushSubscriptionRequest): Promise<PushSubscriptionRecord> {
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
          quietStartMinutes: request.quietStartMinutes,
          quietEndMinutes: request.quietEndMinutes,
          timezone: request.timezone,
        },
      });
    },

    deletePushSubscription(endpoint): Promise<void> {
      return requestVoid({
        method: "DELETE",
        path: "/api/push/subscriptions",
        fallbackError: "Failed to remove push subscription.",
        body: { endpoint },
      });
    },

    notifyPush(request): Promise<PushDispatchResult> {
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
