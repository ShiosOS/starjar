import { DomainError } from "../shared/errors";

export type ThemePreset = "warm" | "minimal";
export type ThemeMode = "dark" | "light";

export interface ThemePreference {
  readonly preset: ThemePreset;
  readonly mode: ThemeMode;
}

export const DEFAULT_THEME_PREFERENCE: ThemePreference = {
  preset: "minimal",
  mode: "dark",
};

export function defaultThemePreferenceForSystem(prefersDark: boolean): ThemePreference {
  return {
    preset: "minimal",
    mode: prefersDark ? "dark" : "light",
  };
}

const THEME_SURFACE_COLORS: Readonly<Record<ThemePreset, Readonly<Record<ThemeMode, string>>>> = {
  minimal: {
    dark: "#141413",
    light: "#faf9f7",
  },
  warm: {
    dark: "#17121b",
    light: "#fdf8f4",
  },
};

export function resolveThemeColorMeta(preference: ThemePreference): string {
  return THEME_SURFACE_COLORS[preference.preset][preference.mode];
}

export function parseThemePreset(raw: string): ThemePreset | null {
  if (raw === "warm" || raw === "minimal") {
    return raw;
  }
  return null;
}

export function parseThemeMode(raw: string): ThemeMode | null {
  if (raw === "dark" || raw === "light") {
    return raw;
  }
  return null;
}

export interface PrivacyLockConfig {
  readonly pinEnabled: boolean;
  readonly pinSaltHex: string | null;
  readonly pinHashHex: string | null;
  readonly blurOnBackground: boolean;
}

export const DEFAULT_PRIVACY_LOCK_CONFIG: PrivacyLockConfig = {
  pinEnabled: false,
  pinSaltHex: null,
  pinHashHex: null,
  blurOnBackground: false,
};

const FOUR_DIGIT_PIN_PATTERN = /^\d{4}$/;

export function validateFourDigitPin(rawPin: string): string {
  const trimmed = rawPin.trim();
  if (!FOUR_DIGIT_PIN_PATTERN.test(trimmed)) {
    throw new DomainError("INVALID_INPUT", "PIN must be exactly 4 digits.");
  }
  return trimmed;
}

export function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
