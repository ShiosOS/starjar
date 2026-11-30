import * as v from "valibot";
import type { AuthSessionClientPort } from "../../application/auth/auth-port";
import type {
  HouseholdClientPort,
  InitializeHouseholdRequest,
  UpdateHouseholdProfileRequest,
} from "../../application/household/household-client-port";
import type { HouseholdStateDto } from "../../application/household/use-cases";
import { createApiRpcClient, readApiErrorMessage } from "./api-client";

const householdStateSchema = v.union([
  v.object({ initialized: v.literal(false) }),
  v.object({
    initialized: v.literal(true),
    household: v.object({
      assignerSlot: v.picklist(["partner_a", "partner_b"]),
      balance: v.number(),
      keyFingerprint: v.string(),
      encryptedProfile: v.object({
        v: v.literal(1),
        iv: v.string(),
        ct: v.string(),
      }),
      timezone: v.string(),
      version: v.number(),
      updatedAt: v.number(),
    }),
  }),
]);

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
        init: {
          headers: { "Content-Type": "application/json" },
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
        init: {
          headers: { "Content-Type": "application/json" },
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
  };
}
