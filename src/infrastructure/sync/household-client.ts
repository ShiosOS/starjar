import * as v from "valibot";
import type { AuthSessionClientPort } from "../../application/auth/auth-port";
import type {
  HouseholdClientPort,
  InitializeHouseholdRequest,
  SwapRolesRequest,
  SwapRolesResponse,
  UpdateHouseholdProfileRequest,
} from "../../application/household/household-client-port";
import type { HouseholdStateDto } from "../../application/household/use-cases";
import { createApiRpcClient, readApiErrorMessage } from "./api-client";

const cipherEnvelopeSchema = v.object({
  v: v.literal(1),
  iv: v.string(),
  ct: v.string(),
});

const householdSnapshotSchema = v.object({
  assignerSlot: v.picklist(["partner_a", "partner_b"]),
  balance: v.number(),
  keyFingerprint: v.string(),
  encryptedProfile: cipherEnvelopeSchema,
  timezone: v.string(),
  version: v.number(),
  updatedAt: v.number(),
});

const householdStateSchema = v.union([
  v.object({ initialized: v.literal(false) }),
  v.object({
    initialized: v.literal(true),
    household: householdSnapshotSchema,
  }),
]);

const activityEntrySchema = v.object({
  seq: v.number(),
  id: v.string(),
  entryType: v.picklist([
    "quest_completed",
    "quest_approved",
    "bonus_awarded",
    "points_deducted",
    "reward_redeemed",
    "reward_refunded",
    "role_swapped",
    "balance_reset",
  ]),
  delta: v.number(),
  balanceAfter: v.number(),
  actorSlot: v.picklist(["partner_a", "partner_b"]),
  refId: v.nullable(v.string()),
  encryptedMeta: v.nullable(cipherEnvelopeSchema),
  createdAt: v.number(),
});

const swapRolesResponseSchema = v.object({
  household: householdSnapshotSchema,
  entries: v.array(activityEntrySchema),
});

export function createHttpHouseholdClient(authClient: AuthSessionClientPort): HouseholdClientPort {
  const rpc = createApiRpcClient(() => authClient.getDevPartnerOverride());

  return {
    async getState(): Promise<HouseholdStateDto> {
      const response = await rpc.api.household.$get();
      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(response, `Failed to load household (${response.status}).`),
        );
      }
      return v.parse(householdStateSchema, await response.json());
    },

    async initialize(request: InitializeHouseholdRequest): Promise<HouseholdStateDto> {
      const response = await rpc.api.household.init.$post(undefined, {
        headers: { "Content-Type": "application/json" },
        init: {
          body: JSON.stringify(request),
        },
      });
      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(
            response,
            `Failed to initialize household (${response.status}).`,
          ),
        );
      }
      return v.parse(householdStateSchema, await response.json());
    },

    async updateProfile(request: UpdateHouseholdProfileRequest): Promise<HouseholdStateDto> {
      const response = await rpc.api.household.profile.$patch(undefined, {
        headers: { "Content-Type": "application/json" },
        init: {
          body: JSON.stringify(request),
        },
      });
      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(response, `Failed to update profile (${response.status}).`),
        );
      }
      return v.parse(householdStateSchema, await response.json());
    },

    async swapRoles(request: SwapRolesRequest): Promise<SwapRolesResponse> {
      const response = await rpc.api.household["swap-roles"].$post(undefined, {
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": request.idempotencyKey,
        },
        init: {
          body: JSON.stringify({
            balanceMode: request.balanceMode,
            resetEntryId: request.resetEntryId,
            swapEntryId: request.swapEntryId,
          }),
        },
      });
      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(response, `Failed to swap roles (${response.status}).`),
        );
      }
      return v.parse(swapRolesResponseSchema, await response.json());
    },
  };
}
