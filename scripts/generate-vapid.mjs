#!/usr/bin/env node
import { webcrypto } from "node:crypto";

function toBase64Url(bytes) {
  return Buffer.from(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

const keyPair = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
  "sign",
  "verify",
]);

const rawPublicKey = new Uint8Array(await webcrypto.subtle.exportKey("raw", keyPair.publicKey));
const jwkPrivateKey = await webcrypto.subtle.exportKey("jwk", keyPair.privateKey);

if (rawPublicKey.length !== 65 || typeof jwkPrivateKey.d !== "string") {
  throw new Error("Failed to export P-256 VAPID key pair.");
}

const publicKey = toBase64Url(rawPublicKey);
const privateKey = jwkPrivateKey.d;

console.log("# RFC 8292 VAPID Key Pair (ECDSA P-256)");
console.log(`VAPID_PUBLIC_KEY=${publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${privateKey}`);
console.log("");
console.log("# Store in Cloudflare Workers secrets:");
console.log("pnpm wrangler secret put VAPID_PUBLIC_KEY");
console.log("pnpm wrangler secret put VAPID_PRIVATE_KEY");
console.log("pnpm wrangler secret put VAPID_SUBJECT   # e.g. mailto:you@yourdomain.com");
