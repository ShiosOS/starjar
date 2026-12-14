import type { CacheMaintenancePort, OfflineCachePort } from "../application/ports";

async function clearShellCaches(): Promise<boolean> {
  if (typeof window === "undefined" || !("caches" in window)) {
    return false;
  }
  try {
    const names = await window.caches.keys();
    await Promise.all(
      names
        .filter((name) => name.startsWith("starjar-shell-"))
        .map((name) => window.caches.delete(name)),
    );
    return true;
  } catch (_error) {
    return false;
  }
}

export function createCacheMaintenance(offlineCache: OfflineCachePort): CacheMaintenancePort {
  return {
    async clearAppCachesAndReload(scope: string): Promise<void> {
      await offlineCache.clear(scope);
      await clearShellCaches();
      if (typeof window !== "undefined") {
        window.location.reload();
      }
    },
  };
}
