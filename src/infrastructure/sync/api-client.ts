import { hc } from "hono/client";
import * as v from "valibot";
import type { PartnerSlot } from "../../domain/household/partner-slot";
import type { WorkerAppType } from "../cloudflare/worker-routes";

const errorBodySchema = v.object({
  error: v.string(),
  message: v.string(),
});

export type ApiRpcClient = ReturnType<typeof hc<WorkerAppType>>;

export function createApiRpcClient(getDevPartner?: () => PartnerSlot): ApiRpcClient {
  return hc<WorkerAppType>("/", {
    fetch: (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const headers = new Headers(init?.headers);
      if (getDevPartner !== undefined && !headers.has("X-Dev-Partner")) {
        headers.set("X-Dev-Partner", getDevPartner());
      }
      return fetch(input, { ...init, headers });
    },
  });
}

export async function readApiErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const parsed = v.safeParse(errorBodySchema, await response.json());
    return parsed.success ? parsed.output.message : fallback;
  } catch {
    return fallback;
  }
}
