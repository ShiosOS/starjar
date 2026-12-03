import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const UI_ROOT = resolve(import.meta.dirname, "../../src/client/ui");

const BANNED_UI_JARGON: readonly { readonly label: string; readonly pattern: RegExp }[] = [
  { label: "E2EE", pattern: /\bE2EE\b/ },
  { label: "Base32", pattern: /\bBase32\b/i },
  { label: "CRC-16", pattern: /\bCRC-16\b/i },
  { label: "PWA", pattern: /\bPWA\b/ },
  { label: "VAPID", pattern: /\bVAPID\b/ },
  { label: "RFC 8291", pattern: /RFC\s*8291/i },
  { label: "PBKDF2", pattern: /\bPBKDF2\b/i },
  { label: "AES-256", pattern: /\bAES-256\b/i },
  { label: "Service Worker", pattern: /\bService Worker\b/i },
  { label: "Wrangler", pattern: /\bWrangler\b/ },
  { label: "(optional", pattern: /\(optional/i },
  { label: "em or en dash", pattern: /[—–]|&[mn]dash;|&#821[12];/ },
  { label: "curly quote", pattern: /[“”‘’]|&[lr][sd]quo;/ },
  { label: "Encrypting", pattern: /\bEncrypting\b/ },
];

function collectUiFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectUiFiles(fullPath));
    } else if (entry.name.endsWith(".vue") || entry.name.endsWith(".ts")) {
      files.push(fullPath);
    }
  }
  return files;
}

describe("UI copy warmth & anti-jargon guardrails", () => {
  it("forbids technical jargon and parenthetical clutter in src/client/ui/**", () => {
    const violations: string[] = [];

    for (const file of collectUiFiles(UI_ROOT)) {
      const content = readFileSync(file, "utf8");
      const rel = relative(UI_ROOT, file);
      for (const rule of BANNED_UI_JARGON) {
        if (rule.pattern.test(content)) {
          violations.push(`${rel}: matched banned UI copy "${rule.label}"`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
