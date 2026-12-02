import { describe, expect, it } from "vitest";
import {
  applyThemeDefinition,
  createLocalThemeStore,
} from "../../../src/client/adapters/local-theme-store";
import {
  deriveGuidedThemePalette,
  resolveBuiltInThemeDefinition,
  type ThemeDefinition,
} from "../../../src/shared/domain/device/device-preferences";

interface FakeMetaTag {
  name: string;
  content: string;
  setAttribute(qualifiedName: string, value: string): void;
}

function createFakeDocument(initialThemeColor: string | null = null): {
  readonly doc: {
    readonly documentElement: {
      readonly dataset: Record<string, string | undefined>;
      readonly style: { setProperty(property: string, value: string): void };
    };
    readonly head: { appendChild(node: FakeMetaTag): void };
    querySelector(selector: string): Pick<FakeMetaTag, "setAttribute"> | null;
    createElement(tagName: "meta"): FakeMetaTag;
  };
  readonly cssVars: Map<string, string>;
  readonly getThemeColorMeta: () => string | null;
  readonly getAppendedCount: () => number;
} {
  const dataset: Record<string, string | undefined> = {};
  const cssVars = new Map<string, string>();
  let appendedCount = 0;

  let metaTag: FakeMetaTag | null =
    initialThemeColor === null
      ? null
      : {
          name: "theme-color",
          content: initialThemeColor,
          setAttribute(qualifiedName: string, value: string): void {
            if (qualifiedName === "content") {
              this.content = value;
            }
          },
        };

  return {
    doc: {
      documentElement: {
        dataset,
        style: {
          setProperty(property: string, value: string): void {
            cssVars.set(property, value);
          },
        },
      },
      head: {
        appendChild(node: FakeMetaTag): void {
          appendedCount += 1;
          metaTag = node;
        },
      },
      querySelector(selector: string): Pick<FakeMetaTag, "setAttribute"> | null {
        if (selector === 'meta[name="theme-color"]') {
          return metaTag;
        }
        return null;
      },
      createElement(_tagName: "meta"): FakeMetaTag {
        return {
          name: "",
          content: "",
          setAttribute(qualifiedName: string, value: string): void {
            if (qualifiedName === "content") {
              this.content = value;
            }
          },
        };
      },
    },
    cssVars,
    getThemeColorMeta: () => metaTag?.content ?? null,
    getAppendedCount: () => appendedCount,
  };
}

describe("Local theme store and runtime theme applier", () => {
  it("persists and reloads theme preferences including lottie, with system fallback on corrupt data", () => {
    const backing = new Map<string, string>();
    const storage = {
      getItem: (key: string): string | null => backing.get(key) ?? null,
      setItem: (key: string, value: string): void => {
        backing.set(key, value);
      },
    };

    const lightFallbackStore = createLocalThemeStore({
      storage,
      document: null,
      prefersDark: () => false,
    });
    expect(lightFallbackStore.load()).toEqual({ preset: "minimal", mode: "light" });

    lightFallbackStore.save({ preset: "lottie", mode: "light" });
    expect(lightFallbackStore.load()).toEqual({ preset: "lottie", mode: "light" });

    backing.set("starjar:theme-pref", JSON.stringify({ preset: "unknown", mode: "dark" }));
    expect(lightFallbackStore.load()).toEqual({ preset: "minimal", mode: "light" });

    backing.set("starjar:theme-pref", "{not-json");
    expect(lightFallbackStore.load()).toEqual({ preset: "minimal", mode: "light" });
  });

  it("falls back to in-memory state when storage is unavailable or throws", () => {
    const memoryOnlyStore = createLocalThemeStore({
      storage: null,
      document: null,
      prefersDark: () => true,
    });
    expect(memoryOnlyStore.load()).toEqual({ preset: "minimal", mode: "dark" });
    memoryOnlyStore.save({ preset: "lottie", mode: "dark" });
    expect(memoryOnlyStore.load()).toEqual({ preset: "lottie", mode: "dark" });

    const throwingStore = createLocalThemeStore({
      storage: {
        getItem: () => {
          throw new Error("denied");
        },
        setItem: () => {
          throw new Error("quota");
        },
      },
      document: null,
      prefersDark: () => false,
    });
    throwingStore.save({ preset: "warm", mode: "dark" });
    expect(throwingStore.load()).toEqual({ preset: "warm", mode: "dark" });
  });

  it("applies preset attributes, modular style data attributes, CSS custom properties, and theme-color meta", () => {
    const fake = createFakeDocument();
    const store = createLocalThemeStore({
      storage: null,
      document: fake.doc,
      prefersDark: () => false,
    });

    store.apply({ preset: "lottie", mode: "light" });
    const lottieLight = resolveBuiltInThemeDefinition({ preset: "lottie", mode: "light" });

    expect(fake.doc.documentElement.dataset["themePreset"]).toBe("lottie");
    expect(fake.doc.documentElement.dataset["themeMode"]).toBe("light");
    expect(fake.doc.documentElement.dataset["fontStyle"]).toBe("serif");
    expect(fake.doc.documentElement.dataset["cardStyle"]).toBe("porcelain");
    expect(fake.doc.documentElement.dataset["backdropPattern"]).toBe("fawn_spots");
    expect(fake.doc.documentElement.dataset["headerEmblem"]).toBe("antler_star");
    expect(fake.cssVars.get("--surface")).toBe(lottieLight.tokens.surface);
    expect(fake.cssVars.get("--surface-card")).toBe(lottieLight.tokens.surfaceCard);
    expect(fake.cssVars.get("--accent")).toBe(lottieLight.tokens.accent);
    expect(fake.cssVars.get("--warning-border")).toBe(lottieLight.tokens.warningBorder);
    expect(fake.cssVars.size).toBe(17);
    expect(fake.getThemeColorMeta()).toBe("#f5eee6");
    expect(fake.getAppendedCount()).toBe(1);

    store.apply({ preset: "lottie", mode: "dark" });
    expect(fake.doc.documentElement.dataset["themeMode"]).toBe("dark");
    expect(fake.cssVars.get("--surface")).toBe("#18111c");
    expect(fake.getThemeColorMeta()).toBe("#18111c");
    expect(fake.getAppendedCount()).toBe(1);
  });

  it("supports direct applyThemeDefinition for arbitrary guided custom themes", () => {
    const fake = createFakeDocument("#141413");
    const customDefinition: ThemeDefinition = {
      mode: "dark",
      fontStyle: "rounded",
      cardStyle: "soft",
      backdropPattern: "starlight",
      headerEmblem: "leaf",
      tokens: deriveGuidedThemePalette({
        mode: "dark",
        accentHex: "#7c9ef2",
        surfaceMood: "midnight",
      }),
    };

    applyThemeDefinition(customDefinition, fake.doc);

    expect(fake.doc.documentElement.dataset["themeMode"]).toBe("dark");
    expect(fake.doc.documentElement.dataset["fontStyle"]).toBe("rounded");
    expect(fake.doc.documentElement.dataset["cardStyle"]).toBe("soft");
    expect(fake.doc.documentElement.dataset["backdropPattern"]).toBe("starlight");
    expect(fake.cssVars.get("--surface")).toBe(customDefinition.tokens.surface);
    expect(fake.cssVars.get("--accent")).toBe("#7c9ef2");
    expect(fake.cssVars.get("--accent-ink")).toBe(customDefinition.tokens.accentInk);
    expect(fake.getThemeColorMeta()).toBe(customDefinition.tokens.surface);
    expect(fake.getAppendedCount()).toBe(0);
  });

  it("upgrades legacy theme prefs to ActiveThemeSelection, persists local themes, and applies via store.applyDefinition", () => {
    const backing = new Map<string, string>();
    const storage = {
      getItem: (key: string): string | null => backing.get(key) ?? null,
      setItem: (key: string, value: string): void => {
        backing.set(key, value);
      },
    };
    const fake = createFakeDocument();
    const store = createLocalThemeStore({
      storage,
      document: fake.doc,
      prefersDark: () => false,
    });

    backing.set("starjar:theme-pref", JSON.stringify({ preset: "warm", mode: "dark" }));
    expect(store.loadSelection()).toEqual({ kind: "builtin", preset: "warm", mode: "dark" });

    const customDef: ThemeDefinition = {
      mode: "light",
      fontStyle: "serif",
      cardStyle: "porcelain",
      backdropPattern: "fawn_spots",
      headerEmblem: "antler_star",
      tokens: deriveGuidedThemePalette({
        mode: "light",
        accentHex: "#9c5a3c",
        surfaceMood: "parchment",
      }),
    };

    store.saveLocalThemes([
      {
        id: "local-cabin",
        scope: "local",
        payload: { name: "Cozy Cabin", definition: customDef },
        createdBy: null,
        createdAt: 1000,
        updatedAt: 1000,
      },
    ]);
    expect(store.loadLocalThemes()).toHaveLength(1);
    expect(store.loadLocalThemes()[0]?.payload.name).toBe("Cozy Cabin");

    store.saveSelection({ kind: "custom", scope: "local", themeId: "local-cabin" });
    expect(store.loadSelection()).toEqual({
      kind: "custom",
      scope: "local",
      themeId: "local-cabin",
    });
    expect(store.load()).toEqual({ preset: "minimal", mode: "light" });

    store.applyDefinition(customDef);
    expect(fake.cssVars.get("--accent")).toBe("#9c5a3c");
    expect(fake.doc.documentElement.dataset["fontStyle"]).toBe("serif");

    backing.set(
      "starjar:local-themes",
      JSON.stringify([
        { id: "bad-entry", payload: { name: "" }, createdAt: 1, updatedAt: 1 },
        {
          id: "valid-entry",
          scope: "local",
          payload: { name: "Valid Theme", definition: customDef },
          createdBy: null,
          createdAt: 2,
          updatedAt: 2,
        },
      ]),
    );
    const reloaded = store.loadLocalThemes();
    expect(reloaded).toHaveLength(1);
    expect(reloaded[0]?.id).toBe("valid-entry");
  });
});
