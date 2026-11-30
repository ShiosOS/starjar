import {
  createLocalJWKSet,
  createRemoteJWKSet,
  jwtVerify,
  type JSONWebKeySet,
  type JWTVerifyGetKey,
} from "jose";
import {
  PartnerEmailDirectory,
  parsePartnerSlot,
  type AuthenticatedPartner,
} from "../../shared/domain/household/partner-slot";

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

  public async authenticate(
    request: Request,
    env: AuthEnvConfig,
  ): Promise<AuthenticatedPartner | null> {
    if (env.DEV_AUTH_BYPASS === "true") {
      const urlPartner = new URL(request.url).searchParams.get("devPartner");
      const rawValue = request.headers.get("X-Dev-Partner") ?? urlPartner;
      if (rawValue === null || rawValue.trim() === "") {
        return { slot: "partner_a", devMode: true };
      }
      const parsedSlot = parsePartnerSlot(rawValue.trim());
      return parsedSlot === null ? null : { slot: parsedSlot, devMode: true };
    }

    const token = request.headers.get("Cf-Access-Jwt-Assertion")?.trim();
    if (token === undefined || token.length === 0) {
      return null;
    }

    const { PARTNER_A_EMAIL, PARTNER_B_EMAIL, CF_ACCESS_TEAM_DOMAIN, CF_ACCESS_AUD } = env;
    if (
      PARTNER_A_EMAIL === undefined ||
      PARTNER_B_EMAIL === undefined ||
      CF_ACCESS_TEAM_DOMAIN === undefined ||
      CF_ACCESS_AUD === undefined
    ) {
      return null;
    }

    const teamDomain = normalizeTeamDomain(CF_ACCESS_TEAM_DOMAIN);
    if (teamDomain.length === 0 || CF_ACCESS_AUD.trim().length === 0) {
      return null;
    }

    let directory: PartnerEmailDirectory;
    try {
      directory = PartnerEmailDirectory.create(PARTNER_A_EMAIL, PARTNER_B_EMAIL);
    } catch (_error) {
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
      const slot = directory.resolveSlot(email);
      return slot === null ? null : { slot, devMode: false };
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
