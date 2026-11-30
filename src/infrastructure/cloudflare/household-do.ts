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
  archiveQuest,
  createQuest,
  listQuests,
  updateQuest,
  type ArchiveQuestCommand,
  type CreateQuestCommand,
  type QuestListDto,
  type QuestMutationDto,
  type UpdateQuestCommand,
} from "../../application/quests/use-cases";
import { DomainError } from "../../domain/shared/errors";
import { createHealthStatus, type HealthStatus } from "../../domain/shared/health";
import { SqliteHouseholdUnitOfWork } from "./sqlite-household-repository";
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
    return executeDomainAction(() => listQuests(this.#uow, includeArchived));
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
