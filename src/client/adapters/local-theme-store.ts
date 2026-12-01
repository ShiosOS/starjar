import * as v from "valibot";
import type { ThemePreferencesPort } from "../application/ports";
import {
  defaultThemePreferenceForSystem,
  parseThemeMode,
  parseThemePreset,
  resolveThemeColorMeta,
  type ThemePreference,
} from "../../shared/domain/device/device-preferences";

const THEME_STORAGE_KEY = "starjar:theme-pref";

const storedThemeSchema = v.object({
  preset: v.string(),
  mode: v.string(),
});

function detectSystemTheme(): ThemePreference {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return defaultThemePreferenceForSystem(true);
  }
  return defaultThemePreferenceForSystem(window.matchMedia("(prefers-color-scheme: dark)").matches);
}

export function createLocalThemeStore(): ThemePreferencesPort {
  let memoryFallback: ThemePreference = detectSystemTheme();

  return {
    load(): ThemePreference {
      if (typeof window === "undefined") {
        return memoryFallback;
      }
      try {
        const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
        if (raw === null) {
          memoryFallback = detectSystemTheme();
          return memoryFallback;
        }
        const parsed = v.safeParse(storedThemeSchema, JSON.parse(raw));
        if (!parsed.success) {
          memoryFallback = detectSystemTheme();
          return memoryFallback;
        }
        const preset = parseThemePreset(parsed.output.preset);
        const mode = parseThemeMode(parsed.output.mode);
        if (preset === null || mode === null) {
          memoryFallback = detectSystemTheme();
          return memoryFallback;
        }
        memoryFallback = { preset, mode };
        return memoryFallback;
      } catch (_error) {
        return memoryFallback;
      }
    },

    save(preference: ThemePreference): void {
      if (typeof window === "undefined") {
        memoryFallback = preference;
        return;
      }
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(preference));
        memoryFallback = preference;
      } catch (_error) {
        memoryFallback = preference;
      }
    },

    apply(preference: ThemePreference): void {
      if (typeof document === "undefined") {
        return;
      }
      const root = document.documentElement;
      root.dataset["themePreset"] = preference.preset;
      root.dataset["themeMode"] = preference.mode;

      const themeColor = resolveThemeColorMeta(preference);
      const existingMeta = document.querySelector('meta[name="theme-color"]');
      if (existingMeta !== null) {
        existingMeta.setAttribute("content", themeColor);
      } else {
        const meta = document.createElement("meta");
        meta.name = "theme-color";
        meta.content = themeColor;
        document.head.appendChild(meta);
      }
    },
  };
}
