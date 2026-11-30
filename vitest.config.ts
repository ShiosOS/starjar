import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      include: ["src/shared/domain/**/*.ts", "src/client/application/**/*.ts"],
      exclude: ["**/*.vue", "**/ports.ts"],
      reporter: ["text", "text-summary"],
      thresholds: {
        lines: 80,
        functions: 80,
        statements: 80,
        branches: 70,
      },
    },
    projects: [
      {
        test: {
          name: "unit",
          environment: "node",
          include: [
            "tests/unit/**/*.spec.ts",
            "tests/guardrails/**/*.spec.ts",
            "tests/acceptance/pwa-assets.spec.ts",
          ],
        },
      },
      {
        plugins: [
          cloudflareTest({
            wrangler: { configPath: "./wrangler.jsonc" },
          }),
        ],
        test: {
          name: "workers",
          include: ["tests/acceptance/worker/**/*.spec.ts"],
        },
      },
    ],
  },
});
