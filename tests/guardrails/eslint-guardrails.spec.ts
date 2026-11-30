import { resolve } from "node:path";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const rootDir = resolve(import.meta.dirname, "../..");

async function lintSnippet(relativeFilePath: string, code: string) {
  const eslint = new ESLint({ cwd: rootDir });
  const results = await eslint.lintText(code, {
    filePath: resolve(rootDir, relativeFilePath),
  });
  return results[0]?.messages ?? [];
}

describe("Story 1.1: Deterministic DDD & No-Slop Guardrails", () => {
  it("rejects external package imports inside src/domain", async () => {
    const messages = await lintSnippet(
      "src/domain/shared/illegal-external.ts",
      'import { ref } from "vue";\nexport const count = ref(0);\n',
    );
    expect(messages.some((m) => m.ruleId === "no-restricted-imports")).toBe(true);
  });

  it("rejects src/domain importing from src/infrastructure", async () => {
    const messages = await lintSnippet(
      "src/domain/shared/illegal-layer.ts",
      'import type { HealthStatus } from "../../infrastructure/cloudflare/worker";\nexport type Bad = HealthStatus;\n',
    );
    expect(messages.some((m) => m.ruleId === "boundaries/dependencies")).toBe(true);
  });

  it("rejects presentation UI importing directly from src/infrastructure", async () => {
    const messages = await lintSnippet(
      "src/presentation/pages/BadInfraPage.vue",
      '<script setup lang="ts">\nimport { createHttpHealthClient } from "../../infrastructure/sync/health-client";\nexport const client = createHttpHealthClient();\n</script>\n<template><div /></template>\n',
    );
    expect(messages.some((m) => m.ruleId === "boundaries/dependencies")).toBe(true);
  });

  it("rejects src/presentation UI importing watch or watchEffect from vue", async () => {
    const messages = await lintSnippet(
      "src/presentation/pages/BadPage.vue",
      '<script setup lang="ts">\nimport { ref, watch } from "vue";\nconst x = ref(0);\nwatch(x, () => {});\n</script>\n<template><div>{{ x }}</div></template>\n',
    );
    expect(messages.some((m) => m.ruleId === "no-restricted-imports")).toBe(true);
  });

  it("rejects v-html in Vue presentation components", async () => {
    const messages = await lintSnippet(
      "src/presentation/components/BadCard.vue",
      '<script setup lang="ts">\nconst content = "<b>hi</b>";\n</script>\n<template><div v-html="content" /></template>\n',
    );
    expect(messages.some((m) => m.ruleId === "vue/no-v-html")).toBe(true);
  });

  it("rejects any, @ts-ignore, eslint-disable, console.log, and TODO slop", async () => {
    const anyMessages = await lintSnippet(
      "src/domain/shared/bad-any.ts",
      "export function bad(x: any): unknown { return x; }\n",
    );
    expect(anyMessages.some((m) => m.ruleId === "@typescript-eslint/no-explicit-any")).toBe(true);

    const tsIgnoreMessages = await lintSnippet(
      "src/domain/shared/bad-ts.ts",
      "// @ts-ignore\nexport const value = 1;\n",
    );
    expect(tsIgnoreMessages.some((m) => m.ruleId === "@typescript-eslint/ban-ts-comment")).toBe(
      true,
    );

    const disableMessages = await lintSnippet(
      "src/domain/shared/bad-disable.ts",
      "// eslint-disable-next-line no-console\nexport const value = 1;\n",
    );
    expect(
      disableMessages.some((m) => m.ruleId === "@eslint-community/eslint-comments/no-use"),
    ).toBe(true);

    const consoleMessages = await lintSnippet(
      "src/domain/shared/bad-console.ts",
      'export function log(): void { console.log("hi"); }\n',
    );
    expect(consoleMessages.some((m) => m.ruleId === "no-console")).toBe(true);

    const todoMessages = await lintSnippet(
      "src/domain/shared/bad-todo.ts",
      "// TODO: fix later\nexport const x = 1;\n",
    );
    expect(todoMessages.some((m) => m.ruleId === "no-warning-comments")).toBe(true);
  });
});
