import { DurableObject } from "cloudflare:workers";
import {
  adjustPoints,
  listActivity,
  type ActivityPageDto,
  type AdjustPointsCommand,
  type AdjustPointsResult,
} from "../../application/activity/use-cases";
import {
  getHouseholdState,
  initializeHousehold,
  swapRoles,
  updateHouseholdProfile,
  type HouseholdStateDto,
  type InitializeHouseholdCommand,
  type SwapRolesCommand,
  type SwapRolesResult,
  type UpdateHouseholdProfileCommand,
} from "../../application/household/use-cases";
import {
  dispatchEncryptedPush,
  listMyPushSubscriptions,
  registerPushSubscription,
  unregisterPushSubscription,
  type DispatchEncryptedPushCommand,
  type PushDispatchResult,
  type PushSubscriptionListDto,
  type RegisterPushSubscriptionCommand,
} from "../../application/notifications/use-cases";
import {
  approveQuest,
  archiveQuest,
  completeQuest,
  createQuest,
  listQuests,
  rejectQuest,
  updateQuest,
  type ApproveQuestCommand,
  type ArchiveQuestCommand,
  type CompleteQuestCommand,
  type CreateQuestCommand,
  type QuestActionResult,
  type QuestListDto,
  type QuestMutationDto,
  type RejectQuestCommand,
  type UpdateQuestCommand,
} from "../../application/quests/use-cases";
import {
  createReward,
  fulfillRedemption,
  listShop,
  redeemReward,
  refundRedemption,
  updateReward,
  type CreateRewardCommand,
  type FulfillRedemptionCommand,
  type RedeemRewardCommand,
  type RedemptionActionResult,
  type RefundRedemptionCommand,
  type RewardMutationDto,
  type ShopDto,
  type UpdateRewardCommand,
} from "../../application/rewards/use-cases";
import type { PartnerSlot } from "../../domain/household/partner-slot";
import type { PushSubscriptionRecord } from "../../domain/notifications/notification-event";
import { DomainError } from "../../domain/shared/errors";
import { createHealthStatus, type HealthStatus } from "../../domain/shared/health";
import { SqliteHouseholdUnitOfWork } from "./sqlite-household-repository";
import { createVapidPushDelivery, type VapidEnvConfig } from "./vapid-push-adapter";
import type { DoResult } from "./worker-routes";

export type { DoResult };

function executeDomainAction<T>(action: () => T): DoResult<T> {
  try {
    return { ok: true, data: action() };
  } catch (error) {
    if (error instanceof DomainError) {
      return { ok: false, code: error.code, message: error.message };
    }
    throw error;
  }
}

export class HouseholdDurableObject extends DurableObject<Env> {
  readonly #uow: SqliteHouseholdUnitOfWork;

  public constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.#uow = new SqliteHouseholdUnitOfWork(ctx.storage);
  }

  public override fetch(request: Request): Response {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Not Found", { status: 404 });
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  public override webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): void {
    if (message === "ping") {
      try {
        ws.send("pong");
      } catch {
        return;
      }
    }
  }

  public override webSocketClose(ws: WebSocket, code: number, reason: string): void {
    try {
      ws.close(code, reason);
    } catch {
      return;
    }
  }

  public checkHealth(): HealthStatus {
    const row = this.ctx.storage.sql.exec<{ ok: number }>("SELECT 1 AS ok").one();
    return createHealthStatus(row.ok);
  }

  public getHousehold(): DoResult<HouseholdStateDto> {
    return executeDomainAction(() => getHouseholdState(this.#uow));
  }

  public initializeHousehold(command: InitializeHouseholdCommand): DoResult<HouseholdStateDto> {
    const result = executeDomainAction(() => initializeHousehold(this.#uow, command, Date.now()));
    if (result.ok && result.data.initialized) {
      this.#broadcastStateUpdated(result.data.household.version);
    }
    return result;
  }

  public updateHouseholdProfile(
    command: UpdateHouseholdProfileCommand,
  ): DoResult<HouseholdStateDto> {
    const result = executeDomainAction(() =>
      updateHouseholdProfile(this.#uow, command, Date.now()),
    );
    if (result.ok && result.data.initialized) {
      this.#broadcastStateUpdated(result.data.household.version);
    }
    return result;
  }

  public swapRoles(command: SwapRolesCommand): DoResult<SwapRolesResult> {
    const result = executeDomainAction(() => swapRoles(this.#uow, command, Date.now()));
    if (result.ok && !result.data.replayed) {
      this.#broadcastStateUpdated(result.data.household.version);
    }
    return result;
  }

  public adjustPoints(command: AdjustPointsCommand): DoResult<AdjustPointsResult> {
    const result = executeDomainAction(() => adjustPoints(this.#uow, command, Date.now()));
    if (result.ok && !result.data.replayed) {
      this.#broadcastStateUpdated(result.data.household.version);
    }
    return result;
  }

  public listActivity(limit?: number, beforeSeq?: number): DoResult<ActivityPageDto> {
    return executeDomainAction(() => listActivity(this.#uow, limit, beforeSeq));
  }

  public listQuests(includeArchived?: boolean): DoResult<QuestListDto> {
    return executeDomainAction(() => listQuests(this.#uow, Date.now(), includeArchived));
  }

  public createQuest(command: CreateQuestCommand): DoResult<QuestMutationDto> {
    const result = executeDomainAction(() => createQuest(this.#uow, command, Date.now()));
    if (result.ok) {
      this.#broadcastStateUpdated(result.data.version);
    }
    return result;
  }

  public updateQuest(command: UpdateQuestCommand): DoResult<QuestMutationDto> {
    const result = executeDomainAction(() => updateQuest(this.#uow, command, Date.now()));
    if (result.ok) {
      this.#broadcastStateUpdated(result.data.version);
    }
    return result;
  }

  public archiveQuest(command: ArchiveQuestCommand): DoResult<QuestMutationDto> {
    const result = executeDomainAction(() => archiveQuest(this.#uow, command, Date.now()));
    if (result.ok) {
      this.#broadcastStateUpdated(result.data.version);
    }
    return result;
  }

  public completeQuest(command: CompleteQuestCommand): DoResult<QuestActionResult> {
    const result = executeDomainAction(() => completeQuest(this.#uow, command, Date.now()));
    if (result.ok && !result.data.replayed) {
      this.#broadcastStateUpdated(result.data.household.version);
    }
    return result;
  }

  public approveQuest(command: ApproveQuestCommand): DoResult<QuestActionResult> {
    const result = executeDomainAction(() => approveQuest(this.#uow, command, Date.now()));
    if (result.ok && !result.data.replayed) {
      this.#broadcastStateUpdated(result.data.household.version);
    }
    return result;
  }

  public rejectQuest(command: RejectQuestCommand): DoResult<QuestActionResult> {
    const result = executeDomainAction(() => rejectQuest(this.#uow, command, Date.now()));
    if (result.ok) {
      this.#broadcastStateUpdated(result.data.household.version);
    }
    return result;
  }

  public listShop(includeInactive?: boolean): DoResult<ShopDto> {
    return executeDomainAction(() => listShop(this.#uow, includeInactive));
  }

  public createReward(command: CreateRewardCommand): DoResult<RewardMutationDto> {
    const result = executeDomainAction(() => createReward(this.#uow, command, Date.now()));
    if (result.ok) {
      this.#broadcastStateUpdated(result.data.version);
    }
    return result;
  }

  public updateReward(command: UpdateRewardCommand): DoResult<RewardMutationDto> {
    const result = executeDomainAction(() => updateReward(this.#uow, command, Date.now()));
    if (result.ok) {
      this.#broadcastStateUpdated(result.data.version);
    }
    return result;
  }

  public redeemReward(command: RedeemRewardCommand): DoResult<RedemptionActionResult> {
    const result = executeDomainAction(() => redeemReward(this.#uow, command, Date.now()));
    if (result.ok && !result.data.replayed) {
      this.#broadcastStateUpdated(result.data.household.version);
    }
    return result;
  }

  public fulfillRedemption(command: FulfillRedemptionCommand): DoResult<RedemptionActionResult> {
    const result = executeDomainAction(() => fulfillRedemption(this.#uow, command, Date.now()));
    if (result.ok && !result.data.replayed) {
      this.#broadcastStateUpdated(result.data.household.version);
    }
    return result;
  }

  public refundRedemption(command: RefundRedemptionCommand): DoResult<RedemptionActionResult> {
    const result = executeDomainAction(() => refundRedemption(this.#uow, command, Date.now()));
    if (result.ok && !result.data.replayed) {
      this.#broadcastStateUpdated(result.data.household.version);
    }
    return result;
  }

  public listPushSubscriptions(actor: PartnerSlot): DoResult<PushSubscriptionListDto> {
    return executeDomainAction(() => listMyPushSubscriptions(this.#uow, actor));
  }

  public registerPushSubscription(
    command: RegisterPushSubscriptionCommand,
  ): DoResult<PushSubscriptionRecord> {
    return executeDomainAction(() => registerPushSubscription(this.#uow, command, Date.now()));
  }

  public unregisterPushSubscription(
    actor: PartnerSlot,
    endpoint: string,
  ): DoResult<{ readonly deleted: boolean }> {
    return executeDomainAction(() => {
      unregisterPushSubscription(this.#uow, actor, endpoint);
      return { deleted: true };
    });
  }

  public async dispatchEncryptedPush(
    command: DispatchEncryptedPushCommand,
    vapid: VapidEnvConfig,
  ): Promise<DoResult<PushDispatchResult>> {
    try {
      const delivery = createVapidPushDelivery(vapid);
      const result = await dispatchEncryptedPush(this.#uow, delivery, command);
      return { ok: true, data: result };
    } catch (error) {
      if (error instanceof DomainError) {
        return { ok: false, code: error.code, message: error.message };
      }
      throw error;
    }
  }

  #broadcastStateUpdated(version: number): void {
    const payload = JSON.stringify({ type: "state_updated", version });
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(payload);
      } catch {
        continue;
      }
    }
  }
}
