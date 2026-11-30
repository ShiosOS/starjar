import { createStore, get, set } from "idb-keyval";
import * as v from "valibot";
import type { DiscreetPreferencesPort } from "../application/ports";
import {
  DEFAULT_DISCREET_CONFIG,
  validateDiscreetConfig,
  type DiscreetModeConfig,
} from "../../shared/domain/notifications/notification-event";

const DISCREET_STORAGE_KEY = "discreet-mode";

const discreetConfigSchema = v.object({
  enabled: v.boolean(),
  coverTitle: v.string(),
  coverBody: v.string(),
});

export function createLocalDiscreetStore(): DiscreetPreferencesPort {
  const store = createStore("our-points-device-prefs", "prefs");
  let memoryFallback: DiscreetModeConfig = DEFAULT_DISCREET_CONFIG;

  return {
    async load(): Promise<DiscreetModeConfig> {
      try {
        const stored = await get<unknown>(DISCREET_STORAGE_KEY, store);
        const parsed = v.safeParse(discreetConfigSchema, stored);
        if (parsed.success) {
          return validateDiscreetConfig(parsed.output);
        }
        return DEFAULT_DISCREET_CONFIG;
      } catch (_error) {
        return memoryFallback;
      }
    },

    async save(config: DiscreetModeConfig): Promise<void> {
      const validated = validateDiscreetConfig(config);
      try {
        await set(DISCREET_STORAGE_KEY, validated, store);
        memoryFallback = validated;
      } catch (_error) {
        memoryFallback = validated;
      }
    },
  };
}
