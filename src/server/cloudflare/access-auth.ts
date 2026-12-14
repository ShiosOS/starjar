import {
  createLocalJWKSet,
  createRemoteJWKSet,
  jwtVerify,
  type JSONWebKeySet,
  type JWTVerifyGetKey,
} from "jose";
import { parseMemberSlot } from "../../shared/domain/household/member-slot";
import { parseMemberEmail } from "../../shared/domain/jars/jar";
import type { AuthIdentity } from "../use-cases/members";

export interface AuthEnvConfig {
  readonly ADMIN_EMAIL?: string;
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

interface JwksDocument {
  readonly keys: readonly RsaSigningJwk[];
}

export type JwksFetcher = (teamDomain: string) => Promise<JwksDocument>;

export interface AccessAuthenticatorOptions {
  readonly jwksFetcher?: JwksFetcher;
  readonly nowSeconds?: () => number;
}

function normalizeTeamDomain(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/g, "");
}

function toJoseJwks(document: JwksDocument): JSONWebKeySet {
  return {
    keys: document.keys.map((key) => ({
      kty: key.kty,
      kid: key.kid,
      n: key.n,
      e: key.e,
      ...(key.alg !== undefined ? { alg: key.alg } : {}),
      ...(key.use !== undefined ? { use: key.use } : {}),
    })),
  };
}

function createCustomJwksResolver(teamDomain: string, fetcher: JwksFetcher): JWTVerifyGetKey {
  let cached: JWTVerifyGetKey | null = null;

  return async (protectedHeader, token) => {
    if (cached !== null) {
      try {
        return await cached(protectedHeader, token);
      } catch (_error) {
        cached = null;
      }
    }
    const document = await fetcher(teamDomain);
    const resolver = createLocalJWKSet(toJoseJwks(document));
    cached = resolver;
    return resolver(protectedHeader, token);
  };
}

export class AccessJwtAuthenticator {
  readonly #jwksFetcher: JwksFetcher | undefined;
  readonly #nowSeconds: () => number;
  readonly #resolversByDomain = new Map<string, JWTVerifyGetKey>();

  public constructor(options: AccessAuthenticatorOptions = {}) {
    this.#jwksFetcher = options.jwksFetcher;
    this.#nowSeconds = options.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
  }

  public async resolveIdentity(request: Request, env: AuthEnvConfig): Promise<AuthIdentity | null> {
    if (env.DEV_AUTH_BYPASS === "true") {
      const url = new URL(request.url);
      const rawEmail =
        request.headers.get("X-Dev-Member-Email") ?? url.searchParams.get("devMemberEmail");
      if (rawEmail !== null && rawEmail.trim() !== "") {
        const parsed = parseMemberEmail(rawEmail);
        return parsed !== null ? { kind: "email", email: parsed, devMode: true } : null;
      }

      const rawMemberId =
        request.headers.get("X-Dev-Member-Id") ?? url.searchParams.get("devMemberId");
      if (rawMemberId !== null && rawMemberId.trim() !== "") {
        return { kind: "member_id", memberId: rawMemberId.trim(), devMode: true };
      }

      const rawSlot = request.headers.get("X-Dev-Member") ?? url.searchParams.get("devMember");
      if (rawSlot === null || rawSlot.trim() === "") {
        return { kind: "member_id", memberId: "member_a", devMode: true };
      }
      const parsedSlot = parseMemberSlot(rawSlot.trim());
      return parsedSlot === null
        ? null
        : { kind: "member_id", memberId: parsedSlot, devMode: true };
    }

    const token = request.headers.get("Cf-Access-Jwt-Assertion")?.trim();
    if (token === undefined || token.length === 0) {
      return null;
    }

    const { CF_ACCESS_TEAM_DOMAIN, CF_ACCESS_AUD } = env;
    if (CF_ACCESS_TEAM_DOMAIN === undefined || CF_ACCESS_AUD === undefined) {
      return null;
    }

    const teamDomain = normalizeTeamDomain(CF_ACCESS_TEAM_DOMAIN);
    if (teamDomain.length === 0 || CF_ACCESS_AUD.trim().length === 0) {
      return null;
    }

    try {
      const { payload } = await jwtVerify(token, this.#getResolver(teamDomain), {
        algorithms: ["RS256"],
        issuer: `https://${teamDomain}`,
        audience: CF_ACCESS_AUD,
        currentDate: new Date(this.#nowSeconds() * 1000),
      });
      const email = payload["email"];
      if (typeof email !== "string") {
        return null;
      }
      const parsedEmail = parseMemberEmail(email);
      if (parsedEmail === null) {
        return null;
      }
      return {
        kind: "email",
        email: parsedEmail,
        devMode: false,
      };
    } catch (_error) {
      return null;
    }
  }

  #getResolver(teamDomain: string): JWTVerifyGetKey {
    const existing = this.#resolversByDomain.get(teamDomain);
    if (existing !== undefined) {
      return existing;
    }
    const resolver =
      this.#jwksFetcher !== undefined
        ? createCustomJwksResolver(teamDomain, this.#jwksFetcher)
        : createRemoteJWKSet(new URL(`https://${teamDomain}/cdn-cgi/access/certs`));
    this.#resolversByDomain.set(teamDomain, resolver);
    return resolver;
  }
}
