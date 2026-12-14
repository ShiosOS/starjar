import * as v from "valibot";
import {
  defaultActiveThemeSelectionForSystem,
  defaultThemePreferenceForSystem,
  parseCustomThemePayload,
  parseCustomThemeScope,
  parseThemeMode,
  parseThemePreset,
  resolveBuiltInThemeDefinition,
  resolveThemeColorMetaFromDefinition,
  type ActiveThemeSelection,
  type SavedCustomTheme,
  type ThemeDefinition,
  type ThemePaletteTokens,
  type ThemePreference,
} from "../../shared/domain/device/device-preferences";
import type { ThemePreferencesPort } from "../application/ports";

const THEME_STORAGE_KEY = "starjar:theme-pref";
const LOCAL_THEMES_STORAGE_KEY = "starjar:local-themes";

const legacyStoredThemeSchema = v.object({
  preset: v.string(),
  mode: v.string(),
});

const storedSelectionSchema = v.variant("kind", [
  v.object({
    kind: v.literal("builtin"),
    preset: v.string(),
    mode: v.string(),
  }),
  v.object({
    kind: v.literal("custom"),
    themeId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
    scope: v.string(),
  }),
]);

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
  root.dataset["headerEmblem"] = definition.headerEmblem;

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

function parseStoredSelection(raw: unknown): ActiveThemeSelection | null {
  const structured = v.safeParse(storedSelectionSchema, raw);
  if (structured.success) {
    if (structured.output.kind === "builtin") {
      const preset = parseThemePreset(structured.output.preset);
      const mode = parseThemeMode(structured.output.mode);
      if (preset !== null && mode !== null) {
        return { kind: "builtin", preset, mode };
      }
      return null;
    }
    const scope = parseCustomThemeScope(structured.output.scope);
    if (scope !== null) {
      return { kind: "custom", themeId: structured.output.themeId, scope };
    }
    return null;
  }

  const legacy = v.safeParse(legacyStoredThemeSchema, raw);
  if (legacy.success) {
    const preset = parseThemePreset(legacy.output.preset);
    const mode = parseThemeMode(legacy.output.mode);
    if (preset !== null && mode !== null) {
      return { kind: "builtin", preset, mode };
    }
  }
  return null;
}

function parseStoredLocalThemes(raw: unknown): readonly SavedCustomTheme[] | null {
  if (!Array.isArray(raw)) {
    return null;
  }
  const themes: SavedCustomTheme[] = [];
  for (const entry of raw) {
    if (!isObjectRecord(entry)) {
      continue;
    }
    const id = entry["id"];
    const createdAt = entry["createdAt"];
    const updatedAt = entry["updatedAt"];
    if (
      typeof id !== "string" ||
      id.trim().length === 0 ||
      typeof createdAt !== "number" ||
      typeof updatedAt !== "number"
    ) {
      continue;
    }
    const payload = parseCustomThemePayload(entry["payload"]);
    if (payload === null) {
      continue;
    }
    themes.push({
      id: id.trim(),
      scope: "local",
      payload,
      createdBy: null,
      createdAt,
      updatedAt,
    });
  }
  return themes;
}

export function createLocalThemeStore(options: LocalThemeStoreOptions = {}): ThemePreferencesPort {
  const storage = options.storage !== undefined ? options.storage : defaultStorage();
  const prefersDark = options.prefersDark ?? defaultPrefersDark;
  const resolveDoc = (): ThemeDocumentLike | null =>
    options.document !== undefined ? options.document : defaultDocument();

  let memorySelection: ActiveThemeSelection = defaultActiveThemeSelectionForSystem(prefersDark());
  let memoryLocalThemes: readonly SavedCustomTheme[] = [];

  function loadSelection(): ActiveThemeSelection {
    if (storage === null) {
      return memorySelection;
    }
    try {
      const raw = storage.getItem(THEME_STORAGE_KEY);
      if (raw === null) {
        memorySelection = defaultActiveThemeSelectionForSystem(prefersDark());
        return memorySelection;
      }
      const parsed = parseStoredSelection(JSON.parse(raw));
      if (parsed === null) {
        memorySelection = defaultActiveThemeSelectionForSystem(prefersDark());
        return memorySelection;
      }
      memorySelection = parsed;
      return memorySelection;
    } catch (_error) {
      return memorySelection;
    }
  }

  function saveSelection(selection: ActiveThemeSelection): void {
    if (storage === null) {
      memorySelection = selection;
      return;
    }
    try {
      storage.setItem(THEME_STORAGE_KEY, JSON.stringify(selection));
      memorySelection = selection;
    } catch (_error) {
      memorySelection = selection;
    }
  }

  function loadLocalThemes(): readonly SavedCustomTheme[] {
    if (storage === null) {
      return memoryLocalThemes;
    }
    try {
      const raw = storage.getItem(LOCAL_THEMES_STORAGE_KEY);
      if (raw === null) {
        memoryLocalThemes = [];
        return memoryLocalThemes;
      }
      const parsed = parseStoredLocalThemes(JSON.parse(raw));
      if (parsed === null) {
        memoryLocalThemes = [];
        return memoryLocalThemes;
      }
      memoryLocalThemes = parsed;
      return memoryLocalThemes;
    } catch (_error) {
      return memoryLocalThemes;
    }
  }

  function saveLocalThemes(themes: readonly SavedCustomTheme[]): void {
    const normalized: readonly SavedCustomTheme[] = themes.map((item) => ({
      ...item,
      scope: "local",
      createdBy: null,
    }));
    if (storage === null) {
      memoryLocalThemes = normalized;
      return;
    }
    try {
      storage.setItem(LOCAL_THEMES_STORAGE_KEY, JSON.stringify(normalized));
      memoryLocalThemes = normalized;
    } catch (_error) {
      memoryLocalThemes = normalized;
    }
  }

  return {
    load(): ThemePreference {
      const selection = loadSelection();
      if (selection.kind === "builtin") {
        return { preset: selection.preset, mode: selection.mode };
      }
      if (selection.scope === "local") {
        const localMatch = loadLocalThemes().find((item) => item.id === selection.themeId);
        if (localMatch !== undefined) {
          return { preset: "minimal", mode: localMatch.payload.definition.mode };
        }
      }
      return defaultThemePreferenceForSystem(prefersDark());
    },

    save(preference: ThemePreference): void {
      saveSelection({ kind: "builtin", preset: preference.preset, mode: preference.mode });
    },

    apply(preference: ThemePreference): void {
      const doc = resolveDoc();
      if (doc === null) {
        return;
      }
      doc.documentElement.dataset["themePreset"] = preference.preset;
      applyThemeDefinition(resolveBuiltInThemeDefinition(preference), doc);
    },

    loadSelection,
    saveSelection,
    loadLocalThemes,
    saveLocalThemes,

    applyDefinition(definition: ThemeDefinition): void {
      applyThemeDefinition(definition, resolveDoc());
    },
  };
}
