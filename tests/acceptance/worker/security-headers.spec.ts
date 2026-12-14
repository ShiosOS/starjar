import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createWorkerApp, type WorkerEnv } from "../../../src/server/cloudflare/worker";
import { SECURITY_HEADERS } from "../../../src/server/cloudflare/worker-helpers";

describe("Worker HTTP security headers and CSP hardening", () => {
  function createDevEnv(): WorkerEnv {
    return {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };
  }

  it("attaches strict CSP and security headers to API success, auth 404, and JSON responses", async () => {
    const app = createWorkerApp();

    const healthRes = await app.request("http://example.com/api/health", undefined, createDevEnv());
    expect(healthRes.status).toBe(200);
    for (const [header, expected] of Object.entries(SECURITY_HEADERS)) {
      expect(healthRes.headers.get(header)).toBe(expected);
    }

    // Fail-closed 404 (no dev bypass, no Cloudflare Access JWT) still carries security headers
    const failClosedRes = await app.request("http://example.com/api/me", undefined, {
      HOUSEHOLD_DO: env.HOUSEHOLD_DO,
    });
    expect(failClosedRes.status).toBe(404);
    for (const [header, expected] of Object.entries(SECURITY_HEADERS)) {
      expect(failClosedRes.headers.get(header)).toBe(expected);
    }

    // CSP forbids inline scripts and framing while allowing QR data URLs and WebSocket live sync
    const csp = healthRes.headers.get("Content-Security-Policy") ?? "";
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("img-src 'self' data: blob:");
    expect(csp).toContain("connect-src 'self' ws: wss:");
  });
});
