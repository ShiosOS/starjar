import { DurableObject } from "cloudflare:workers";
import {
  getHouseholdState,
  initializeHousehold,
  updateHouseholdProfile,
  type HouseholdStateDto,
  type InitializeHouseholdCommand,
  type UpdateHouseholdProfileCommand,
} from "../../application/household/use-cases";
import { DomainError, type DomainErrorCode } from "../../domain/shared/errors";
import { createHealthStatus, type HealthStatus } from "../../domain/shared/health";
import { SqliteHouseholdUnitOfWork } from "./sqlite-household-repository";

export type DoResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly code: DomainErrorCode; readonly message: string };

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

  public checkHealth(): HealthStatus {
    const row = this.ctx.storage.sql.exec<{ ok: number }>("SELECT 1 AS ok").one();
    return createHealthStatus(row.ok);
  }

  public getHousehold(): DoResult<HouseholdStateDto> {
    return executeDomainAction(() => getHouseholdState(this.#uow));
  }

  public initializeHousehold(command: InitializeHouseholdCommand): DoResult<HouseholdStateDto> {
    return executeDomainAction(() => initializeHousehold(this.#uow, command, Date.now()));
  }

  public updateHouseholdProfile(
    command: UpdateHouseholdProfileCommand,
  ): DoResult<HouseholdStateDto> {
    return executeDomainAction(() => updateHouseholdProfile(this.#uow, command, Date.now()));
  }
}
