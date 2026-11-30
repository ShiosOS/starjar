import * as v from "valibot";
import {
  PartnerEmailDirectory,
  parsePartnerSlot,
  type AuthenticatedPartner,
} from "../../domain/household/partner-slot";

export interface AuthEnvConfig {
  readonly PARTNER_A_EMAIL?: string;
  readonly PARTNER_B_EMAIL?: string;
  readonly CF_ACCESS_TEAM_DOMAIN?: string;
  readonly CF_ACCESS_AUD?: string;
  readonly DEV_AUTH_BYPASS?: string;
}

export interface RsaSigningJwk {
  readonly kty: "RSA";
  readonly kid: string;
  readonly n: string;
  readonly e: string;
  readonly alg?: string;
  readonly use?: string;
}

export interface JwksDocument {
  readonly keys: readonly RsaSigningJwk[];
}

export type JwksFetcher = (teamDomain: string) => Promise<JwksDocument>;

export interface AccessAuthenticatorOptions {
  readonly jwksFetcher?: JwksFetcher;
  readonly nowSeconds?: () => number;
  readonly jwksCacheTtlSeconds?: number;
}

const jwtHeaderSchema = v.object({
  alg: v.literal("RS256"),
  kid: v.pipe(v.string(), v.minLength(1)),
});

const jwtPayloadSchema = v.object({
  email: v.pipe(v.string(), v.minLength(3)),
  aud: v.union([v.string(), v.array(v.string())]),
  iss: v.string(),
  exp: v.number(),
  nbf: v.optional(v.number()),
});

const rsaSigningJwkSchema = v.object({
  kty: v.literal("RSA"),
  kid: v.pipe(v.string(), v.minLength(1)),
  n: v.pipe(v.string(), v.minLength(1)),
  e: v.pipe(v.string(), v.minLength(1)),
});

const jwksResponseSchema = v.object({
  keys: v.array(v.unknown()),
});

interface CachedJwks {
  readonly expiresAtSeconds: number;
  readonly keysByKid: ReadonlyMap<string, CryptoKey>;
}

const DEFAULT_JWKS_CACHE_TTL_SECONDS = 300;

function decodeBase64Url(segment: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) {
    return null;
  }
  const padded = segment.replace(/-/g, "+").replace(/_/g, "/");
  const remainder = padded.length % 4;
  if (remainder === 1) {
    return null;
  }
  const normalized = remainder === 0 ? padded : padded + "=".repeat(4 - remainder);
  try {
    const binary = atob(normalized);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function parseJsonSegment(segment: string): unknown {
  const bytes = decodeBase64Url(segment);
  if (bytes === null) {
    return null;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

function normalizeTeamDomain(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/g, "");
}

function matchesAudience(aud: string | readonly string[], expectedAud: string): boolean {
  if (typeof aud === "string") {
    return aud === expectedAud;
  }
  return aud.includes(expectedAud);
}

async function defaultJwksFetcher(teamDomain: string): Promise<JwksDocument> {
  const response = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`, {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch Cloudflare Access JWKS (${response.status}).`);
  }
  const parsed = v.parse(jwksResponseSchema, await response.json());
  const keys: RsaSigningJwk[] = [];
  for (const candidate of parsed.keys) {
    const validKey = v.safeParse(rsaSigningJwkSchema, candidate);
    if (validKey.success) {
      keys.push(validKey.output);
    }
  }
  return { keys };
}

async function importRsaKeys(document: JwksDocument): Promise<Map<string, CryptoKey>> {
  const keysByKid = new Map<string, CryptoKey>();
  for (const rawKey of document.keys) {
    try {
      const cryptoKey = await crypto.subtle.importKey(
        "jwk",
        { kty: rawKey.kty, n: rawKey.n, e: rawKey.e },
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"],
      );
      keysByKid.set(rawKey.kid, cryptoKey);
    } catch {
      continue;
    }
  }
  return keysByKid;
}

export class AccessJwtAuthenticator {
  readonly #jwksFetcher: JwksFetcher;
  readonly #nowSeconds: () => number;
  readonly #cacheTtlSeconds: number;
  readonly #cacheByDomain = new Map<string, CachedJwks>();

  public constructor(options: AccessAuthenticatorOptions = {}) {
    this.#jwksFetcher = options.jwksFetcher ?? defaultJwksFetcher;
    this.#nowSeconds = options.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
    this.#cacheTtlSeconds = options.jwksCacheTtlSeconds ?? DEFAULT_JWKS_CACHE_TTL_SECONDS;
  }

  public async authenticate(
    request: Request,
    env: AuthEnvConfig,
  ): Promise<AuthenticatedPartner | null> {
    if (env.DEV_AUTH_BYPASS === "true") {
      const rawHeader = request.headers.get("X-Dev-Partner");
      if (rawHeader === null || rawHeader.trim() === "") {
        return { slot: "partner_a", devMode: true };
      }
      const parsedSlot = parsePartnerSlot(rawHeader.trim());
      if (parsedSlot === null) {
        return null;
      }
      return { slot: parsedSlot, devMode: true };
    }

    const token = request.headers.get("Cf-Access-Jwt-Assertion");
    if (token === null || token.trim() === "") {
      return null;
    }

    const partnerA = env.PARTNER_A_EMAIL;
    const partnerB = env.PARTNER_B_EMAIL;
    const rawDomain = env.CF_ACCESS_TEAM_DOMAIN;
    const expectedAud = env.CF_ACCESS_AUD;
    if (
      partnerA === undefined ||
      partnerB === undefined ||
      rawDomain === undefined ||
      expectedAud === undefined
    ) {
      return null;
    }

    const teamDomain = normalizeTeamDomain(rawDomain);
    if (teamDomain.length === 0 || expectedAud.trim().length === 0) {
      return null;
    }

    let directory: PartnerEmailDirectory;
    try {
      directory = PartnerEmailDirectory.create(partnerA, partnerB);
    } catch {
      return null;
    }

    const segments = token.trim().split(".");
    if (segments.length !== 3) {
      return null;
    }
    const [headerSeg, payloadSeg, signatureSeg] = segments;
    if (headerSeg === undefined || payloadSeg === undefined || signatureSeg === undefined) {
      return null;
    }

    const headerResult = v.safeParse(jwtHeaderSchema, parseJsonSegment(headerSeg));
    if (!headerResult.success) {
      return null;
    }

    const payloadResult = v.safeParse(jwtPayloadSchema, parseJsonSegment(payloadSeg));
    if (!payloadResult.success) {
      return null;
    }

    const payload = payloadResult.output;
    const now = this.#nowSeconds();
    if (payload.exp <= now) {
      return null;
    }
    if (payload.nbf !== undefined && payload.nbf > now) {
      return null;
    }
    if (payload.iss !== `https://${teamDomain}`) {
      return null;
    }
    if (!matchesAudience(payload.aud, expectedAud)) {
      return null;
    }

    const slot = directory.resolveSlot(payload.email);
    if (slot === null) {
      return null;
    }

    const signatureBytes = decodeBase64Url(signatureSeg);
    if (signatureBytes === null) {
      return null;
    }

    const verifyKey = await this.#resolveSigningKey(teamDomain, headerResult.output.kid, now);
    if (verifyKey === null) {
      return null;
    }

    const signingInput = new TextEncoder().encode(`${headerSeg}.${payloadSeg}`);
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      verifyKey,
      signatureBytes,
      signingInput,
    );
    if (!valid) {
      return null;
    }

    return { slot, devMode: false };
  }

  async #resolveSigningKey(
    teamDomain: string,
    kid: string,
    nowSeconds: number,
  ): Promise<CryptoKey | null> {
    const cached = this.#cacheByDomain.get(teamDomain);
    if (cached !== undefined && cached.expiresAtSeconds > nowSeconds) {
      const hit = cached.keysByKid.get(kid);
      if (hit !== undefined) {
        return hit;
      }
    }

    try {
      const document = await this.#jwksFetcher(teamDomain);
      const keysByKid = await importRsaKeys(document);
      this.#cacheByDomain.set(teamDomain, {
        expiresAtSeconds: nowSeconds + this.#cacheTtlSeconds,
        keysByKid,
      });
      return keysByKid.get(kid) ?? null;
    } catch {
      return null;
    }
  }
}
