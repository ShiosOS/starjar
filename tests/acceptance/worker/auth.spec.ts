import { env as workerEnv } from "cloudflare:workers";
import * as v from "valibot";
import { beforeAll, describe, expect, it } from "vitest";
import type { JwksFetcher, RsaSigningJwk } from "../../../src/server/cloudflare/access-auth";
import { createWorkerApp, type WorkerEnv } from "../../../src/server/cloudflare/worker";

const meSchema = v.object({
  slot: v.picklist(["member_a", "member_b"]),
  devMode: v.boolean(),
});

interface SigningFixture {
  readonly kid: string;
  readonly privateKey: CryptoKey;
  readonly publicJwk: RsaSigningJwk;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function createSigningFixture(kid: string): Promise<SigningFixture> {
  const generated = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  if (!("privateKey" in generated)) {
    throw new Error("Expected asymmetric CryptoKeyPair.");
  }
  const jwk = await crypto.subtle.exportKey("jwk", generated.publicKey);
  if (
    jwk instanceof ArrayBuffer ||
    jwk.kty !== "RSA" ||
    jwk.n === undefined ||
    jwk.e === undefined
  ) {
    throw new Error("Expected RSA JsonWebKey.");
  }
  return {
    kid,
    privateKey: generated.privateKey,
    publicJwk: { kty: "RSA", n: jwk.n, e: jwk.e, kid, alg: "RS256", use: "sig" },
  };
}

async function signAccessJwt(
  fixture: SigningFixture,
  payload: Record<string, unknown>,
): Promise<string> {
  const encoder = new TextEncoder();
  const headerSegment = toBase64Url(
    encoder.encode(JSON.stringify({ alg: "RS256", typ: "JWT", kid: fixture.kid })),
  );
  const payloadSegment = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const signingInput = `${headerSegment}.${payloadSegment}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    fixture.privateKey,
    encoder.encode(signingInput),
  );
  return `${signingInput}.${toBase64Url(new Uint8Array(signature))}`;
}

describe("Edge Auth & Local Two-Member Dev Mode", () => {
  const TEAM_DOMAIN = "couple.cloudflareaccess.com";
  const AUD = "test-aud-tag-123";
  const NOW_SECONDS = 1_800_000_000;

  let primaryKey: SigningFixture;
  let rotatedKey: SigningFixture;
  let rogueKey: SigningFixture;

  beforeAll(async () => {
    primaryKey = await createSigningFixture("kid-1");
    rotatedKey = await createSigningFixture("kid-2");
    rogueKey = await createSigningFixture("kid-1");
  });

  function createProdEnv(overrides: Partial<WorkerEnv> = {}): WorkerEnv {
    return {
      HOUSEHOLD_DO: workerEnv.HOUSEHOLD_DO,
      ADMIN_EMAIL: "alice@example.com",
      CF_ACCESS_TEAM_DOMAIN: TEAM_DOMAIN,
      CF_ACCESS_AUD: AUD,
      ...overrides,
    };
  }

  function createJwksFetcher(keys: readonly RsaSigningJwk[]): {
    fetcher: JwksFetcher;
    getCallCount: () => number;
  } {
    let calls = 0;
    return {
      fetcher: (teamDomain: string) => {
        expect(teamDomain).toBe(TEAM_DOMAIN);
        calls += 1;
        return Promise.resolve({ keys: [...keys] });
      },
      getCallCount: () => calls,
    };
  }

  async function ensureBobInvited(
    app: ReturnType<typeof createWorkerApp>,
    env: WorkerEnv,
    adminToken: string,
  ): Promise<void> {
    const inviteRes = await app.request(
      "http://example.com/api/members",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Cf-Access-Jwt-Assertion": adminToken,
        },
        body: JSON.stringify({ email: "bob@example.com" }),
      },
      env,
    );
    expect([201, 409]).toContain(inviteRes.status);
  }

  it("returns neutral 404 Not Found in production when JWT is missing or dev header is spoofed", async () => {
    const jwks = createJwksFetcher([primaryKey.publicJwk]);
    const app = createWorkerApp({
      jwksFetcher: jwks.fetcher,
      nowSeconds: () => NOW_SECONDS,
    });
    const env = createProdEnv();

    const missingRes = await app.request("http://example.com/api/me", {}, env);
    expect(missingRes.status).toBe(404);
    expect(await missingRes.text()).toBe("Not Found");

    const spoofedRes = await app.request(
      "http://example.com/api/me",
      { headers: { "X-Dev-Member": "member_a" } },
      env,
    );
    expect(spoofedRes.status).toBe(404);
  });

  it("verifies RS256 Cf-Access-Jwt-Assertion and identifies admin and invited members", async () => {
    const jwks = createJwksFetcher([primaryKey.publicJwk]);
    const app = createWorkerApp({
      jwksFetcher: jwks.fetcher,
      nowSeconds: () => NOW_SECONDS,
    });
    const env = createProdEnv();

    const tokenA = await signAccessJwt(primaryKey, {
      email: "alice@example.com",
      aud: [AUD],
      iss: `https://${TEAM_DOMAIN}`,
      exp: NOW_SECONDS + 300,
    });
    const resA = await app.request(
      "http://example.com/api/me",
      { headers: { "Cf-Access-Jwt-Assertion": tokenA } },
      env,
    );
    expect(resA.status).toBe(200);
    expect(v.parse(meSchema, await resA.json())).toEqual({
      slot: "member_a",
      devMode: false,
    });

    await ensureBobInvited(app, env, tokenA);

    const tokenB = await signAccessJwt(primaryKey, {
      email: "BOB@EXAMPLE.COM",
      aud: AUD,
      iss: `https://${TEAM_DOMAIN}`,
      exp: NOW_SECONDS + 300,
    });
    const resB = await app.request(
      "http://example.com/api/me",
      { headers: { "Cf-Access-Jwt-Assertion": tokenB } },
      env,
    );
    expect(resB.status).toBe(200);
    expect(v.parse(meSchema, await resB.json())).toEqual({
      slot: "member_b",
      devMode: false,
    });
    expect(jwks.getCallCount()).toBe(1);
  });

  it("returns neutral 404 for unknown email, wrong aud, expired token, wrong iss, or rogue signature", async () => {
    const jwks = createJwksFetcher([primaryKey.publicJwk]);
    const app = createWorkerApp({
      jwksFetcher: jwks.fetcher,
      nowSeconds: () => NOW_SECONDS,
    });
    const env = createProdEnv();

    const badTokens = await Promise.all([
      signAccessJwt(primaryKey, {
        email: "outsider@example.com",
        aud: [AUD],
        iss: `https://${TEAM_DOMAIN}`,
        exp: NOW_SECONDS + 300,
      }),
      signAccessJwt(primaryKey, {
        email: "alice@example.com",
        aud: ["wrong-aud"],
        iss: `https://${TEAM_DOMAIN}`,
        exp: NOW_SECONDS + 300,
      }),
      signAccessJwt(primaryKey, {
        email: "alice@example.com",
        aud: [AUD],
        iss: `https://${TEAM_DOMAIN}`,
        exp: NOW_SECONDS - 1,
      }),
      signAccessJwt(primaryKey, {
        email: "alice@example.com",
        aud: [AUD],
        iss: "https://evil.cloudflareaccess.com",
        exp: NOW_SECONDS + 300,
      }),
      signAccessJwt(rogueKey, {
        email: "alice@example.com",
        aud: [AUD],
        iss: `https://${TEAM_DOMAIN}`,
        exp: NOW_SECONDS + 300,
      }),
    ]);

    for (const token of badTokens) {
      const res = await app.request(
        "http://example.com/api/me",
        { headers: { "Cf-Access-Jwt-Assertion": token } },
        env,
      );
      expect(res.status).toBe(404);
    }
  });

  it("refreshes JWKS automatically on key rotation when an unseen kid arrives", async () => {
    let fetchStep = 0;
    const rotatingFetcher: JwksFetcher = () => {
      fetchStep += 1;
      if (fetchStep === 1) {
        return Promise.resolve({ keys: [primaryKey.publicJwk] });
      }
      return Promise.resolve({ keys: [primaryKey.publicJwk, rotatedKey.publicJwk] });
    };

    const app = createWorkerApp({
      jwksFetcher: rotatingFetcher,
      nowSeconds: () => NOW_SECONDS,
    });
    const env = createProdEnv();

    const token1 = await signAccessJwt(primaryKey, {
      email: "alice@example.com",
      aud: [AUD],
      iss: `https://${TEAM_DOMAIN}`,
      exp: NOW_SECONDS + 300,
    });
    expect(
      (
        await app.request(
          "http://example.com/api/me",
          { headers: { "Cf-Access-Jwt-Assertion": token1 } },
          env,
        )
      ).status,
    ).toBe(200);

    await ensureBobInvited(app, env, token1);

    const token2 = await signAccessJwt(rotatedKey, {
      email: "bob@example.com",
      aud: [AUD],
      iss: `https://${TEAM_DOMAIN}`,
      exp: NOW_SECONDS + 300,
    });
    const res2 = await app.request(
      "http://example.com/api/me",
      { headers: { "Cf-Access-Jwt-Assertion": token2 } },
      env,
    );
    expect(res2.status).toBe(200);
    expect(v.parse(meSchema, await res2.json())).toEqual({
      slot: "member_b",
      devMode: false,
    });
    expect(fetchStep).toBe(2);
  });

  it("supports Member A / Member B switching when DEV_AUTH_BYPASS=true", async () => {
    const app = createWorkerApp();
    const devEnv: WorkerEnv = {
      HOUSEHOLD_DO: workerEnv.HOUSEHOLD_DO,
      DEV_AUTH_BYPASS: "true",
    };

    const defaultRes = await app.request("http://example.com/api/me", {}, devEnv);
    expect(defaultRes.status).toBe(200);
    expect(v.parse(meSchema, await defaultRes.json())).toEqual({
      slot: "member_a",
      devMode: true,
    });

    const memberBRes = await app.request(
      "http://example.com/api/me",
      { headers: { "X-Dev-Member": "member_b" } },
      devEnv,
    );
    expect(memberBRes.status).toBe(200);
    expect(v.parse(meSchema, await memberBRes.json())).toEqual({
      slot: "member_b",
      devMode: true,
    });

    const invalidDevRes = await app.request(
      "http://example.com/api/me",
      { headers: { "X-Dev-Member": "hacker" } },
      devEnv,
    );
    expect(invalidDevRes.status).toBe(404);
  });
});
