import {
  createLocalJWKSet,
  createRemoteJWKSet,
  jwtVerify,
  type JSONWebKeySet,
  type JWTVerifyGetKey,
} from "jose";
import {
  parseMemberSlot,
  type AuthenticatedMember,
} from "../../shared/domain/household/member-slot";
import { normalizeMemberEmail } from "../../shared/domain/jars/jar";
import type { AuthIdentity } from "../use-cases/members";

export interface AuthEnvConfig {
  readonly ADMIN_EMAIL?: string;
  readonly MEMBER_A_EMAIL?: string;
  readonly MEMBER_B_EMAIL?: string;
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

function tryNormalizeOptionalEmail(raw: string | undefined): string | null {
  if (raw === undefined || raw.trim() === "") {
    return null;
  }
  try {
    return normalizeMemberEmail(raw);
  } catch (_error) {
    return null;
  }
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
        try {
          return { kind: "email", email: normalizeMemberEmail(rawEmail), devMode: true };
        } catch (_error) {
          return null;
        }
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
      return {
        kind: "email",
        email: normalizeMemberEmail(email),
        devMode: false,
      };
    } catch (_error) {
      return null;
    }
  }

  public resolveEnvFallbackMember(
    identity: AuthIdentity,
    env: AuthEnvConfig,
  ): AuthenticatedMember | null {
    if (identity.devMode) {
      if (identity.kind === "member_id") {
        const slot = parseMemberSlot(identity.memberId);
        if (slot === null) {
          return null;
        }
        return {
          slot,
          devMode: true,
          memberId: slot,
          email: slot === "member_a" ? "member-a@dev.local" : "member-b@dev.local",
          isAdmin: slot === "member_a",
          canCreateJars: slot === "member_a",
        };
      }
      if (identity.email === "member-a@dev.local") {
        return {
          slot: "member_a",
          devMode: true,
          memberId: "member_a",
          email: "member-a@dev.local",
          isAdmin: true,
          canCreateJars: true,
        };
      }
      if (identity.email === "member-b@dev.local") {
        return {
          slot: "member_b",
          devMode: true,
          memberId: "member_b",
          email: "member-b@dev.local",
          isAdmin: false,
          canCreateJars: false,
        };
      }
      return null;
    }

    if (identity.kind !== "email") {
      return null;
    }

    const adminEmail = tryNormalizeOptionalEmail(env.ADMIN_EMAIL);
    const memberAEmail = tryNormalizeOptionalEmail(env.MEMBER_A_EMAIL);
    const memberBEmail = tryNormalizeOptionalEmail(env.MEMBER_B_EMAIL);

    if (memberAEmail !== null && identity.email === memberAEmail) {
      const hasDistinctAdmin = adminEmail !== null && adminEmail !== memberAEmail;
      return {
        slot: "member_a",
        devMode: false,
        memberId: "member_a",
        email: identity.email,
        isAdmin: !hasDistinctAdmin,
        canCreateJars: true,
      };
    }
    if (memberBEmail !== null && identity.email === memberBEmail) {
      return {
        slot: "member_b",
        devMode: false,
        memberId: "member_b",
        email: identity.email,
        isAdmin: false,
        canCreateJars: false,
      };
    }
    if (adminEmail !== null && identity.email === adminEmail) {
      return {
        slot: "member_a",
        devMode: false,
        memberId: memberAEmail !== null ? "member_admin" : "member_a",
        email: identity.email,
        isAdmin: true,
        canCreateJars: true,
      };
    }
    return null;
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
