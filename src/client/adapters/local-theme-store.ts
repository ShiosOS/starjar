import * as v from "valibot";
import {
  defaultThemePreferenceForSystem,
  parseThemeMode,
  parseThemePreset,
  resolveBuiltInThemeDefinition,
  resolveThemeColorMetaFromDefinition,
  type ThemeDefinition,
  type ThemePaletteTokens,
  type ThemePreference,
} from "../../shared/domain/device/device-preferences";
import type { ThemePreferencesPort } from "../application/ports";

const THEME_STORAGE_KEY = "starjar:theme-pref";

const storedThemeSchema = v.object({
  preset: v.string(),
  mode: v.string(),
});

interface ThemeStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

interface ThemeStyleLike {
  setProperty(property: string, value: string): void;
}

interface ThemeRootElementLike {
  readonly dataset: Record<string, string | undefined>;
  readonly style: ThemeStyleLike;
}

interface ThemeMetaElementLike {
  name: string;
  content: string;
  setAttribute(qualifiedName: string, value: string): void;
}

interface ThemeHeadLike {
  appendChild(node: ThemeMetaElementLike): unknown;
}

interface ThemeDocumentLike {
  readonly documentElement: ThemeRootElementLike;
  readonly head: ThemeHeadLike;
  querySelector(selectors: string): Pick<ThemeMetaElementLike, "setAttribute"> | null;
  createElement(tagName: "meta"): ThemeMetaElementLike;
}

interface LocalThemeStoreOptions {
  readonly storage?: ThemeStorageLike | null;
  readonly document?: ThemeDocumentLike | null;
  readonly prefersDark?: () => boolean;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isStorageLike(value: unknown): value is ThemeStorageLike {
  return (
    isObjectRecord(value) &&
    typeof value["getItem"] === "function" &&
    typeof value["setItem"] === "function"
  );
}

function isDocumentLike(value: unknown): value is ThemeDocumentLike {
  if (!isObjectRecord(value)) {
    return false;
  }
  const root = value["documentElement"];
  const head = value["head"];
  return (
    isObjectRecord(root) &&
    isObjectRecord(root["dataset"]) &&
    isObjectRecord(root["style"]) &&
    typeof root["style"]["setProperty"] === "function" &&
    isObjectRecord(head) &&
    typeof head["appendChild"] === "function" &&
    typeof value["querySelector"] === "function" &&
    typeof value["createElement"] === "function"
  );
}

function defaultStorage(): ThemeStorageLike | null {
  if (!("localStorage" in globalThis)) {
    return null;
  }
  const candidate: unknown = Reflect.get(globalThis, "localStorage");
  return isStorageLike(candidate) ? candidate : null;
}

function defaultDocument(): ThemeDocumentLike | null {
  if (!("document" in globalThis)) {
    return null;
  }
  const candidate: unknown = Reflect.get(globalThis, "document");
  return isDocumentLike(candidate) ? candidate : null;
}

function defaultPrefersDark(): boolean {
  if (!("window" in globalThis)) {
    return true;
  }
  const win: unknown = Reflect.get(globalThis, "window");
  if (!isObjectRecord(win) || typeof win["matchMedia"] !== "function") {
    return true;
  }
  const result: unknown = Reflect.apply(win["matchMedia"], win, ["(prefers-color-scheme: dark)"]);
  return isObjectRecord(result) && result["matches"] === true;
}

const PALETTE_CSS_VARS: readonly (readonly [keyof ThemePaletteTokens, string])[] = [
  ["surface", "--surface"],
  ["surfaceCard", "--surface-card"],
  ["surfaceMuted", "--surface-muted"],
  ["ink", "--ink"],
  ["inkMuted", "--ink-muted"],
  ["inkSubtle", "--ink-subtle"],
  ["border", "--border"],
  ["accent", "--accent"],
  ["accentInk", "--accent-ink"],
  ["accentSoft", "--accent-soft"],
  ["positive", "--positive"],
  ["positiveSoft", "--positive-soft"],
  ["danger", "--danger"],
  ["dangerSoft", "--danger-soft"],
  ["warning", "--warning"],
  ["warningSoft", "--warning-soft"],
  ["warningBorder", "--warning-border"],
];

export function applyThemeDefinition(
  definition: ThemeDefinition,
  targetDocument?: ThemeDocumentLike | null,
): void {
  const doc = targetDocument !== undefined ? targetDocument : defaultDocument();
  if (doc === null) {
    return;
  }
  const root = doc.documentElement;
  root.dataset["themeMode"] = definition.mode;
  root.dataset["fontStyle"] = definition.fontStyle;
  root.dataset["cardStyle"] = definition.cardStyle;
  root.dataset["backdropPattern"] = definition.backdropPattern;

  for (const [tokenKey, cssVar] of PALETTE_CSS_VARS) {
    root.style.setProperty(cssVar, definition.tokens[tokenKey]);
  }

  const themeColor = resolveThemeColorMetaFromDefinition(definition);
  const existingMeta = doc.querySelector('meta[name="theme-color"]');
  if (existingMeta !== null) {
    existingMeta.setAttribute("content", themeColor);
  } else {
    const meta = doc.createElement("meta");
    meta.name = "theme-color";
    meta.content = themeColor;
    doc.head.appendChild(meta);
  }
}

export function createLocalThemeStore(options: LocalThemeStoreOptions = {}): ThemePreferencesPort {
  const storage = options.storage !== undefined ? options.storage : defaultStorage();
  const prefersDark = options.prefersDark ?? defaultPrefersDark;
  const resolveDoc = (): ThemeDocumentLike | null =>
    options.document !== undefined ? options.document : defaultDocument();

  let memoryFallback: ThemePreference = defaultThemePreferenceForSystem(prefersDark());

  return {
    load(): ThemePreference {
      if (storage === null) {
        return memoryFallback;
      }
      try {
        const raw = storage.getItem(THEME_STORAGE_KEY);
        if (raw === null) {
          memoryFallback = defaultThemePreferenceForSystem(prefersDark());
          return memoryFallback;
        }
        const parsed = v.safeParse(storedThemeSchema, JSON.parse(raw));
        if (!parsed.success) {
          memoryFallback = defaultThemePreferenceForSystem(prefersDark());
          return memoryFallback;
        }
        const preset = parseThemePreset(parsed.output.preset);
        const mode = parseThemeMode(parsed.output.mode);
        if (preset === null || mode === null) {
          memoryFallback = defaultThemePreferenceForSystem(prefersDark());
          return memoryFallback;
        }
        memoryFallback = { preset, mode };
        return memoryFallback;
      } catch (_error) {
        return memoryFallback;
      }
    },

    save(preference: ThemePreference): void {
      if (storage === null) {
        memoryFallback = preference;
        return;
      }
      try {
        storage.setItem(THEME_STORAGE_KEY, JSON.stringify(preference));
        memoryFallback = preference;
      } catch (_error) {
        memoryFallback = preference;
      }
    },

    apply(preference: ThemePreference): void {
      const doc = resolveDoc();
      if (doc === null) {
        return;
      }
      doc.documentElement.dataset["themePreset"] = preference.preset;
      applyThemeDefinition(resolveBuiltInThemeDefinition(preference), doc);
    },
  };
}
