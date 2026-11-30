import type { OnlineStatusPort } from "../../application/device/device-ports";

export function createBrowserOnlineStatus(): OnlineStatusPort {
  return {
    isOnline(): boolean {
      if (typeof navigator === "undefined") {
        return true;
      }
      return navigator.onLine;
    },

    subscribe(onChange: (online: boolean) => void): () => void {
      if (typeof window === "undefined") {
        return () => undefined;
      }
      const handleOnline = (): void => {
        onChange(true);
      };
      const handleOffline = (): void => {
        onChange(false);
      };
      window.addEventListener("online", handleOnline);
      window.addEventListener("offline", handleOffline);
      return () => {
        window.removeEventListener("online", handleOnline);
        window.removeEventListener("offline", handleOffline);
      };
    },
  };
}
