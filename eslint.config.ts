import eslintComments from "@eslint-community/eslint-plugin-eslint-comments";
import js from "@eslint/js";
import type { Rule } from "eslint";
import { defineConfig } from "eslint/config";
import boundaries from "eslint-plugin-boundaries";
import pluginVue from "eslint-plugin-vue";
import globals from "globals";
import tseslint from "typescript-eslint";
import vueParser from "vue-eslint-parser";

const HARDCODED_TAILWIND_COLOR_PATTERN =
  /\b(?:bg|text|border|ring|from|to|via|fill|stroke|outline|decoration|accent|caret|divide|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b|\[#[0-9a-fA-F]{3,8}\]/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

interface VueParserServices {
  defineTemplateBodyVisitor(
    templateVisitor: Record<string, (node: unknown) => void>,
    scriptVisitor: Rule.RuleListener,
  ): Rule.RuleListener;
}

function hasVueTemplateVisitor(value: unknown): value is VueParserServices {
  return (
    isRecord(value) &&
    "defineTemplateBodyVisitor" in value &&
    typeof value["defineTemplateBodyVisitor"] === "function"
  );
}

const noHardcodedTailwindColorsRule: Rule.RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Enforce Tailwind @theme semantic design tokens instead of hardcoded palette colors or arbitrary hex values in Vue UI files.",
    },
    schema: [],
  },
  create(context): Rule.RuleListener {
    function inspectText(node: Rule.Node, raw: string): void {
      const match = HARDCODED_TAILWIND_COLOR_PATTERN.exec(raw);
      if (match !== null) {
        context.report({
          node,
          message: `Hardcoded color '${match[0]}' is forbidden in Vue UI files. Use semantic @theme tokens (e.g. bg-surface, text-ink, text-accent, border-border).`,
        });
      }
    }

    const scriptVisitor: Rule.RuleListener = {
      Literal(node) {
        if (typeof node.value === "string") {
          inspectText(node, node.value);
        }
      },
      TemplateElement(node) {
        inspectText(node, node.value.raw);
      },
    };

    const services: unknown = context.sourceCode.parserServices;
    if (hasVueTemplateVisitor(services)) {
      const templateVisitor: Record<string, (node: unknown) => void> = {
        VLiteral(node: unknown) {
          if (isRecord(node) && typeof node["value"] === "string") {
            const match = HARDCODED_TAILWIND_COLOR_PATTERN.exec(node["value"]);
            if (match !== null) {
              const loc = isRecord(node["loc"]) ? node["loc"] : null;
              const start = loc !== null && isRecord(loc["start"]) ? loc["start"] : null;
              const line = start !== null && typeof start["line"] === "number" ? start["line"] : 1;
              const column =
                start !== null && typeof start["column"] === "number" ? start["column"] : 0;
              context.report({
                loc: { line, column },
                message: `Hardcoded color '${match[0]}' is forbidden in Vue templates. Use semantic @theme tokens (e.g. bg-surface, text-ink, text-accent, border-border).`,
              });
            }
          }
        },
      };
      return services.defineTemplateBodyVisitor(templateVisitor, scriptVisitor);
    }

    return scriptVisitor;
  },
};

const ourPointsPlugin = {
  rules: {
    "no-hardcoded-tailwind-colors": noHardcodedTailwindColorsRule,
  },
};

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
        { type: "shared-domain", pattern: "src/shared/domain" },
        { type: "shared-contracts", pattern: "src/shared/contracts" },
        { type: "server", pattern: "src/server" },
        { type: "client-application", pattern: "src/client/application" },
        { type: "client-adapters", pattern: "src/client/adapters" },
        { type: "client-bootstrap", pattern: "src/client/ui/bootstrap" },
        {
          type: "client-ui",
          pattern: [
            "src/client/ui/shell",
            "src/client/ui/components",
            "src/client/ui/pages",
            "src/client/ui/stores",
          ],
        },
      ],
    },
    rules: {
      "@eslint-community/eslint-comments/no-use": ["error", { allow: [] }],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", caughtErrors: "all", caughtErrorsIgnorePattern: "^_" },
      ],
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
      "no-empty": ["error", { allowEmptyCatch: false }],
      "no-warning-comments": [
        "error",
        {
          terms: [
            "todo",
            "fixme",
            "hack",
            "xxx",
            "workaround",
            "quick fix",
            "temporary",
            "for now",
          ],
          location: "anywhere",
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "CatchClause[param=null]",
          message:
            "Bare `catch {}` hides failures. Bind the error parameter and handle or surface it explicitly.",
        },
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
              from: { element: { type: "shared-domain" } },
              allow: { to: { element: { type: "shared-domain" } } },
              message:
                "Boundary violation: src/shared/domain may only import from src/shared/domain.",
            },
            {
              from: { element: { type: "shared-contracts" } },
              allow: { to: { element: { types: ["shared-domain", "shared-contracts"] } } },
              message:
                "Boundary violation: src/shared/contracts may only import from shared domain or contracts.",
            },
            {
              from: { element: { type: "server" } },
              allow: {
                to: { element: { types: ["shared-domain", "shared-contracts", "server"] } },
              },
              message: "Runtime boundary violation: src/server may not import from src/client.",
            },
            {
              from: { element: { type: "client-application" } },
              allow: {
                to: {
                  element: { types: ["shared-domain", "shared-contracts", "client-application"] },
                },
              },
              message:
                "Boundary violation: src/client/application may only import from shared domain/contracts or client/application (no server, adapters, or UI).",
            },
            {
              from: { element: { type: "client-adapters" } },
              allow: {
                to: {
                  element: {
                    types: [
                      "shared-domain",
                      "shared-contracts",
                      "client-application",
                      "client-adapters",
                    ],
                  },
                },
              },
              message:
                "Boundary violation: src/client/adapters may not import from src/server or src/client/ui.",
            },
            {
              from: { element: { type: "client-bootstrap" } },
              allow: {
                to: {
                  element: {
                    types: [
                      "shared-domain",
                      "shared-contracts",
                      "client-application",
                      "client-adapters",
                      "client-bootstrap",
                      "client-ui",
                    ],
                  },
                },
              },
              message:
                "Runtime boundary violation: src/client/ui/bootstrap may not import from src/server.",
            },
            {
              from: { element: { type: "client-ui" } },
              allow: {
                to: {
                  element: {
                    types: ["shared-domain", "shared-contracts", "client-application", "client-ui"],
                  },
                },
              },
              message:
                "Boundary violation: client UI may not import src/client/adapters or src/server directly. Wire adapters in src/client/ui/bootstrap/.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/**/*.{ts,vue}"],
    ignores: ["src/client/adapters/live-sync*.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CatchClause[param=null]",
          message:
            "Bare `catch {}` hides failures. Bind the error parameter and handle or surface it explicitly.",
        },
        {
          selector:
            "CallExpression[callee.name=/^(setTimeout|setInterval|queueMicrotask)$/], CallExpression[callee.property.name=/^(setTimeout|setInterval|queueMicrotask)$/]",
          message:
            "Imperative timers (setTimeout/setInterval/queueMicrotask) are forbidden outside src/client/adapters/live-sync*.",
        },
      ],
    },
  },
  {
    files: ["src/**/*.{ts,vue}"],
    ignores: ["src/client/adapters/**", "src/client/ui/components/QrScannerPanel.vue"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CatchClause[param=null]",
          message:
            "Bare `catch {}` hides failures. Bind the error parameter and handle or surface it explicitly.",
        },
        {
          selector:
            "CallExpression[callee.name=/^(setTimeout|setInterval|queueMicrotask|requestAnimationFrame)$/], CallExpression[callee.property.name=/^(setTimeout|setInterval|queueMicrotask|requestAnimationFrame)$/]",
          message:
            "Imperative timers/animation loops are forbidden outside dedicated adapters (live-sync / camera scanner).",
        },
      ],
    },
  },
  {
    files: ["src/shared/domain/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^(?![./])",
              message:
                "Shared domain layer must stay 100% pure TypeScript with zero external runtime imports.",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "CatchClause[param=null]",
          message:
            "Bare `catch {}` hides failures. Bind the error parameter and handle or surface it explicitly.",
        },
        {
          selector:
            "CallExpression[callee.name=/^(setTimeout|setInterval|queueMicrotask|requestAnimationFrame)$/], CallExpression[callee.property.name=/^(setTimeout|setInterval|queueMicrotask|requestAnimationFrame)$/]",
          message: "Domain layer must stay pure and synchronous (no timers).",
        },
        {
          selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
          message:
            "Domain layer must not read the ambient clock (Date.now). Pass explicit timestamps as parameters.",
        },
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message:
            "Domain layer must not read the ambient clock (new Date()). Pass explicit timestamps as parameters.",
        },
        {
          selector: "CallExpression[callee.name='Date']",
          message:
            "Domain layer must not read the ambient clock (Date()). Pass explicit timestamps as parameters.",
        },
        {
          selector: "CallExpression[callee.object.name='Math'][callee.property.name='random']",
          message:
            "Domain layer must stay deterministic (no Math.random). Inject IDs or randomness at the boundary.",
        },
        {
          selector: "Identifier[name='crypto']",
          message:
            "Domain layer must not call ambient WebCrypto/crypto globals. Use ports at the application boundary.",
        },
      ],
    },
  },
  {
    files: ["src/client/application/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "vue",
              message:
                "src/client/application/ must remain plain framework-free TypeScript (zero Vue imports) so workflows run headlessly in Node.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/**/*.{ts,vue}"],
    ignores: ["src/client/adapters/**", "src/server/cloudflare/**"],
    rules: {
      "no-restricted-globals": [
        "error",
        {
          name: "fetch",
          message:
            "Raw fetch() is only allowed inside src/client/adapters/ or src/server/cloudflare/.",
        },
        {
          name: "WebSocket",
          message:
            "Raw WebSocket is only allowed inside src/client/adapters/ or src/server/cloudflare/.",
        },
        {
          name: "localStorage",
          message: "Raw localStorage is only allowed inside src/client/adapters/.",
        },
        {
          name: "sessionStorage",
          message: "Raw sessionStorage is only allowed inside src/client/adapters/.",
        },
        {
          name: "indexedDB",
          message: "Raw indexedDB is only allowed inside src/client/adapters/.",
        },
      ],
    },
  },
  {
    files: [
      "src/client/ui/shell/**/*.{ts,vue}",
      "src/client/ui/components/**/*.{ts,vue}",
      "src/client/ui/pages/**/*.{ts,vue}",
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
                "Do not use watch/watchEffect in UI components or pages. Use computed() for derived state, explicit event handlers for actions, or place external subscriptions in src/client/adapters/.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/client/ui/**/*.vue"],
    plugins: {
      "our-points": ourPointsPlugin,
    },
    rules: {
      "our-points/no-hardcoded-tailwind-colors": "error",
    },
  },
);
