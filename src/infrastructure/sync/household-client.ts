import * as v from "valibot";
import type { AuthSessionClientPort } from "../../application/auth/auth-port";
import type {
  HouseholdClientPort,
  InitializeHouseholdRequest,
  UpdateHouseholdProfileRequest,
} from "../../application/household/household-client-port";
import type { HouseholdStateDto } from "../../application/household/use-cases";

const cipherEnvelopeSchema = v.object({
  v: v.literal(1),
  iv: v.string(),
  ct: v.string(),
});

const householdStateSchema = v.union([
  v.object({ initialized: v.literal(false) }),
  v.object({
    initialized: v.literal(true),
    household: v.object({
      assignerSlot: v.picklist(["partner_a", "partner_b"]),
      balance: v.number(),
      keyFingerprint: v.string(),
      encryptedProfile: cipherEnvelopeSchema,
      timezone: v.string(),
      version: v.number(),
      updatedAt: v.number(),
    }),
  }),
]);

const errorBodySchema = v.object({
  error: v.string(),
  message: v.string(),
});

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const parsed = v.safeParse(errorBodySchema, await response.json());
    if (parsed.success) {
      return parsed.output.message;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

export function createHttpHouseholdClient(authClient: AuthSessionClientPort): HouseholdClientPort {
  function baseHeaders(): Record<string, string> {
    return {
      Accept: "application/json",
      "X-Dev-Partner": authClient.getDevPartnerOverride(),
    };
  }

  return {
    async getState(): Promise<HouseholdStateDto> {
      const response = await fetch("/api/household", {
        headers: baseHeaders(),
      });
      if (!response.ok) {
        throw new Error(
          await readErrorMessage(response, `Failed to load household (${response.status}).`),
        );
      }
      return v.parse(householdStateSchema, await response.json());
    },

    async initialize(request: InitializeHouseholdRequest): Promise<HouseholdStateDto> {
      const response = await fetch("/api/household/init", {
        method: "POST",
        headers: {
          ...baseHeaders(),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(request),
      });
      if (!response.ok) {
        throw new Error(
          await readErrorMessage(response, `Failed to initialize household (${response.status}).`),
        );
      }
      return v.parse(householdStateSchema, await response.json());
    },

    async updateProfile(request: UpdateHouseholdProfileRequest): Promise<HouseholdStateDto> {
      const response = await fetch("/api/household/profile", {
        method: "PATCH",
        headers: {
          ...baseHeaders(),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(request),
      });
      if (!response.ok) {
        throw new Error(
          await readErrorMessage(response, `Failed to update profile (${response.status}).`),
        );
      }
      return v.parse(householdStateSchema, await response.json());
    },
  };
}
