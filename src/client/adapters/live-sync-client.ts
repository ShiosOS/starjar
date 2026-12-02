import {
  parseLiveSyncEvent,
  WS_CLOSE_MEMBERSHIP_REVOKED,
} from "../../shared/contracts/wire-schemas";
import type { MemberSlot } from "../../shared/domain/household/member-slot";
import type { LiveSyncCallbacks, LiveSyncPort } from "../application/ports";

const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 15_000;

export function createWebSocketLiveSync(getDevMember: () => MemberSlot): LiveSyncPort {
  return {
    connect(callbacks: LiveSyncCallbacks): () => void {
      let disposed = false;
      let revoked = false;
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
        if (disposed || revoked || reconnectTimer !== null) {
          return;
        }
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          openSocket();
        }, backoffMs);
        backoffMs = Math.min(MAX_BACKOFF_MS, backoffMs * 2);
      }

      function openSocket(): void {
        if (disposed || revoked) {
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
            if (disposed || revoked) {
              ws.close();
              return;
            }
            backoffMs = INITIAL_BACKOFF_MS;
            callbacks.onStatusChange(true);
          });
          ws.addEventListener("message", (event) => {
            if (disposed || revoked) {
              return;
            }
            if (typeof event.data !== "string" || event.data === "pong") {
              return;
            }
            const parsed = parseLiveSyncEvent(event.data);
            if (parsed !== null) {
              callbacks.onEvent(parsed);
            }
          });
          ws.addEventListener("close", (event) => {
            if (socket === ws) {
              socket = null;
            }
            if (disposed) {
              return;
            }
            callbacks.onStatusChange(false);
            if (event.code === WS_CLOSE_MEMBERSHIP_REVOKED) {
              revoked = true;
              clearReconnect();
              callbacks.onMembershipRevoked();
              return;
            }
            scheduleReconnect();
          });
          ws.addEventListener("error", () => {
            if (disposed) {
              return;
            }
            ws.close();
          });
        } catch (_error) {
          callbacks.onStatusChange(false);
          scheduleReconnect();
        }
      }

      function handleResume(): void {
        if (disposed || revoked) {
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
        if (disposed || revoked) {
          return;
        }
        clearReconnect();
        backoffMs = INITIAL_BACKOFF_MS;
        openSocket();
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
