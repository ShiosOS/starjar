#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { webcrypto } from "node:crypto";
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { stdin as input, stdout as output } from "node:process";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const localConfigPath = resolve(rootDir, "wrangler.local.jsonc");

function toBase64Url(bytes) {
  return Buffer.from(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

async function generateVapidKeys() {
  const keyPair = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  const rawPublicKey = new Uint8Array(await webcrypto.subtle.exportKey("raw", keyPair.publicKey));
  const jwkPrivateKey = await webcrypto.subtle.exportKey("jwk", keyPair.privateKey);
  if (rawPublicKey.length !== 65 || typeof jwkPrivateKey.d !== "string") {
    throw new Error("Failed to generate P-256 VAPID key pair.");
  }
  return {
    publicKey: toBase64Url(rawPublicKey),
    privateKey: jwkPrivateKey.d,
  };
}

async function promptRequired(rl, label) {
  for (;;) {
    const value = (await rl.question(`${label}: `)).trim();
    if (value.length > 0) {
      return value;
    }
    console.log("  Please enter a value.");
  }
}

function runOrExit(command, args, stdinValue) {
  const result = spawnSync(command, args, {
    cwd: rootDir,
    input: stdinValue,
    stdio: stdinValue === undefined ? "inherit" : ["pipe", "inherit", "inherit"],
    encoding: "utf8",
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function buildLocalWranglerConfig(domain) {
  const config = {
    $schema: "node_modules/wrangler/config-schema.json",
    name: "starjar",
    main: "./src/server/cloudflare/worker.ts",
    compatibility_date: "2026-11-01",
    workers_dev: false,
    routes: [
      {
        pattern: domain,
        custom_domain: true,
      },
    ],
    assets: {
      directory: "./dist/client",
      not_found_handling: "single-page-application",
      run_worker_first: ["/api/*"],
    },
    durable_objects: {
      bindings: [
        {
          name: "HOUSEHOLD_DO",
          class_name: "HouseholdDurableObject",
        },
      ],
    },
    migrations: [
      {
        tag: "v1",
        new_sqlite_classes: ["HouseholdDurableObject"],
      },
    ],
  };
  return `${JSON.stringify(config, null, 2)}\n`;
}

const rl = createInterface({ input, output });

try {
  console.log("");
  console.log("Starjar Self-Hosting Setup");
  console.log("--------------------------");
  console.log(
    "This writes a gitignored wrangler.local.jsonc so future git pulls stay conflict-free.",
  );
  console.log("");

  const domain = await promptRequired(rl, "Custom domain (e.g. starjar.yourdomain.com)");
  const memberAEmail = await promptRequired(rl, "Member A email (Cloudflare Access allowlist)");
  const memberBEmail = await promptRequired(rl, "Member B email (Cloudflare Access allowlist)");
  const accessAud = await promptRequired(rl, "Cloudflare Access Application AUD tag");
  const accessTeamDomain = await promptRequired(
    rl,
    "Cloudflare Access team domain (e.g. yourteam.cloudflareaccess.com)",
  );
  const vapidSubject = await promptRequired(
    rl,
    "Web Push contact URI (e.g. mailto:you@yourdomain.com)",
  );

  writeFileSync(localConfigPath, buildLocalWranglerConfig(domain), "utf8");
  console.log(`\nWrote ${localConfigPath}`);

  console.log("Generating RFC 8292 P-256 VAPID keys...");
  const vapid = await generateVapidKeys();

  console.log("\nBuilding Starjar Worker and client assets...");
  runOrExit("pnpm", ["build"]);

  console.log("\nRunning initial deploy with wrangler.local.jsonc...");
  runOrExit("pnpm", ["wrangler", "deploy", "--config", "wrangler.local.jsonc"]);

  const secrets = [
    ["MEMBER_A_EMAIL", memberAEmail],
    ["MEMBER_B_EMAIL", memberBEmail],
    ["CF_ACCESS_AUD", accessAud],
    ["ACCESS_TEAM_DOMAIN", accessTeamDomain],
    ["VAPID_PUBLIC_KEY", vapid.publicKey],
    ["VAPID_PRIVATE_KEY", vapid.privateKey],
    ["VAPID_SUBJECT", vapidSubject],
  ];

  console.log("\nUploading Cloudflare Worker secrets...");
  for (const [name, value] of secrets) {
    console.log(`  Setting ${name}...`);
    runOrExit(
      "pnpm",
      ["wrangler", "secret", "put", name, "--config", "wrangler.local.jsonc"],
      value,
    );
  }

  console.log("");
  console.log(`Done! Open https://${domain} on both phones, add to Home Screen, and pair.`);
  console.log(
    "For future updates: git pull && pnpm install && pnpm build && pnpm wrangler deploy --config wrangler.local.jsonc",
  );
} finally {
  rl.close();
}
