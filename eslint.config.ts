import eslintComments from "@eslint-community/eslint-plugin-eslint-comments";
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import boundaries from "eslint-plugin-boundaries";
import pluginVue from "eslint-plugin-vue";
import globals from "globals";
import tseslint from "typescript-eslint";
import vueParser from "vue-eslint-parser";

export default defineConfig(
  {
    ignores: [
      "dist/**",
      ".wrangler/**",
      "node_modules/**",
      "coverage/**",
      "worker-configuration.d.ts",
      "scripts/**",
      "public/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  ...pluginVue.configs["flat/recommended"],
  {
    languageOptions: {
      parserOptions: {
        project: ["./tsconfig.app.json", "./tsconfig.worker.json", "./tsconfig.node.json"],
        tsconfigRootDir: import.meta.dirname,
        extraFileExtensions: [".vue"],
      },
    },
  },
  {
    files: ["**/*.vue"],
    languageOptions: {
      parser: vueParser,
      parserOptions: {
        parser: tseslint.parser,
        project: ["./tsconfig.app.json"],
        tsconfigRootDir: import.meta.dirname,
        extraFileExtensions: [".vue"],
        sourceType: "module",
      },
      globals: {
        ...globals.browser,
      },
    },
  },
  {
    files: ["**/*.ts", "**/*.vue"],
    plugins: {
      "@eslint-community/eslint-comments": eslintComments,
      boundaries,
    },
    settings: {
      "import/resolver": {
        typescript: {
          alwaysTryTypes: true,
          noWarnOnMultipleProjects: true,
          project: ["./tsconfig.app.json", "./tsconfig.worker.json", "./tsconfig.node.json"],
        },
      },
      "boundaries/include": ["src/**/*"],
      "boundaries/elements": [
        { type: "domain", pattern: "src/domain" },
        { type: "contracts", pattern: "src/shared/contracts" },
        { type: "application", pattern: "src/application" },
        { type: "infrastructure", pattern: "src/infrastructure" },
        { type: "presentation-bootstrap", pattern: "src/presentation/bootstrap" },
        {
          type: "presentation-ui",
          pattern: [
            "src/presentation/shell",
            "src/presentation/components",
            "src/presentation/pages",
            "src/presentation/stores",
          ],
        },
      ],
    },
    rules: {
      "@eslint-community/eslint-comments/no-use": ["error", { allow: [] }],
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/ban-ts-comment": [
        "error",
        {
          "ts-ignore": true,
          "ts-expect-error": true,
          "ts-nocheck": true,
          "ts-check": true,
        },
      ],
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "@typescript-eslint/consistent-type-assertions": ["error", { assertionStyle: "never" }],
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { considerDefaultExhaustiveForUnions: false },
      ],
      "@typescript-eslint/explicit-module-boundary-types": "error",
      "@typescript-eslint/prefer-readonly": "error",
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/return-await": ["error", "in-try-catch"],
      "@typescript-eslint/restrict-template-expressions": [
        "error",
        { allowNumber: true, allowBoolean: true },
      ],
      "no-console": "error",
      "no-warning-comments": [
        "error",
        { terms: ["todo", "fixme", "hack", "xxx"], location: "anywhere" },
      ],
      eqeqeq: ["error", "always"],
      "vue/no-v-html": "error",
      "vue/multi-word-component-names": "off",
      "vue/max-attributes-per-line": "off",
      "vue/singleline-html-element-content-newline": "off",
      "vue/html-self-closing": "off",
      "boundaries/dependencies": [
        "error",
        {
          default: "disallow",
          policies: [
            {
              from: { element: { type: "domain" } },
              allow: { to: { element: { type: "domain" } } },
              message: "DDD boundary violation: src/domain may only import from src/domain.",
            },
            {
              from: { element: { type: "contracts" } },
              allow: { to: { element: { types: ["domain", "contracts"] } } },
              message:
                "Boundary violation: src/shared/contracts may only import from domain or contracts.",
            },
            {
              from: { element: { type: "application" } },
              allow: { to: { element: { types: ["domain", "contracts", "application"] } } },
              message:
                "DDD boundary violation: src/application may only import from domain, contracts, or application.",
            },
            {
              from: { element: { type: "infrastructure" } },
              allow: {
                to: {
                  element: { types: ["domain", "contracts", "application", "infrastructure"] },
                },
              },
              message:
                "DDD boundary violation: src/infrastructure may not import from src/presentation.",
            },
            {
              from: { element: { type: "presentation-bootstrap" } },
              allow: {
                to: {
                  element: {
                    types: [
                      "domain",
                      "contracts",
                      "application",
                      "infrastructure",
                      "presentation-bootstrap",
                      "presentation-ui",
                    ],
                  },
                },
              },
            },
            {
              from: { element: { type: "presentation-ui" } },
              allow: {
                to: {
                  element: { types: ["domain", "contracts", "application", "presentation-ui"] },
                },
              },
              message:
                "DDD boundary violation: presentation UI may not import infrastructure directly. Wire adapters in src/presentation/bootstrap/.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/domain/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^(?![./])",
              message:
                "Domain layer must stay 100% pure TypeScript with zero external runtime imports.",
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      "src/presentation/shell/**/*.{ts,vue}",
      "src/presentation/components/**/*.{ts,vue}",
      "src/presentation/pages/**/*.{ts,vue}",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "vue",
              importNames: ["watch", "watchEffect", "watchPostEffect", "watchSyncEffect"],
              message:
                "Do not use watch/watchEffect in presentation components or pages. Use computed() for derived state, explicit event handlers for actions, or place external subscriptions in src/infrastructure/sync/.",
            },
          ],
        },
      ],
    },
  },
);
