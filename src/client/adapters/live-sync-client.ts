import * as v from "valibot";
import type { LiveSyncCallbacks, LiveSyncPort } from "../application/ports";
import type { MemberSlot } from "../../shared/domain/household/member-slot";

const wsEventSchema = v.object({
  type: v.literal("state_updated"),
  version: v.number(),
  jarId: v.exactOptional(v.string()),
});

function parseStateUpdateEvent(
  raw: string,
): { readonly version: number; readonly jarId?: string } | null {
  try {
    const parsed = v.safeParse(wsEventSchema, JSON.parse(raw));
    if (!parsed.success) {
      return null;
    }
    return parsed.output.jarId !== undefined
      ? { version: parsed.output.version, jarId: parsed.output.jarId }
      : { version: parsed.output.version };
  } catch (_error) {
    return null;
  }
}

const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 15_000;

export function createWebSocketLiveSync(getDevMember: () => MemberSlot): LiveSyncPort {
  return {
    connect(callbacks: LiveSyncCallbacks): () => void {
      let disposed = false;
      let socket: WebSocket | null = null;
      let reconnectTimer: number | null = null;
      let backoffMs = INITIAL_BACKOFF_MS;

      function clearReconnect(): void {
        if (reconnectTimer !== null) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
      }

      function buildWsUrl(): string {
        const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
        const devSlot = getDevMember();
        return `${protocol}//${window.location.host}/api/ws?devMember=${encodeURIComponent(devSlot)}`;
      }

      function scheduleReconnect(): void {
        if (disposed || reconnectTimer !== null) {
          return;
        }
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          openSocket();
        }, backoffMs);
        backoffMs = Math.min(MAX_BACKOFF_MS, backoffMs * 2);
      }

      function openSocket(): void {
        if (disposed) {
          return;
        }
        if (
          socket !== null &&
          (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)
        ) {
          return;
        }
        try {
          const ws = new WebSocket(buildWsUrl());
          socket = ws;
          ws.addEventListener("open", () => {
            if (disposed) {
              ws.close();
              return;
            }
            backoffMs = INITIAL_BACKOFF_MS;
            callbacks.onStatusChange(true);
          });
          ws.addEventListener("message", (event) => {
            if (typeof event.data !== "string" || event.data === "pong") {
              return;
            }
            const parsed = parseStateUpdateEvent(event.data);
            if (parsed !== null) {
              callbacks.onVersionChanged(parsed.version, parsed.jarId);
            }
          });
          ws.addEventListener("close", () => {
            if (socket === ws) {
              socket = null;
            }
            callbacks.onStatusChange(false);
            scheduleReconnect();
          });
          ws.addEventListener("error", () => {
            ws.close();
          });
        } catch (_error) {
          callbacks.onStatusChange(false);
          scheduleReconnect();
        }
      }

      function handleResume(): void {
        if (disposed) {
          return;
        }
        if (document.visibilityState === "visible") {
          clearReconnect();
          backoffMs = INITIAL_BACKOFF_MS;
          openSocket();
          callbacks.onResume();
        }
      }

      function handleOnline(): void {
        if (disposed) {
          return;
        }
        clearReconnect();
        backoffMs = INITIAL_BACKOFF_MS;
        openSocket();
        callbacks.onResume();
      }

      document.addEventListener("visibilitychange", handleResume);
      window.addEventListener("pageshow", handleResume);
      window.addEventListener("online", handleOnline);
      openSocket();

      return () => {
        disposed = true;
        clearReconnect();
        document.removeEventListener("visibilitychange", handleResume);
        window.removeEventListener("pageshow", handleResume);
        window.removeEventListener("online", handleOnline);
        if (socket !== null) {
          socket.close();
          socket = null;
        }
      };
    },
  };
}
