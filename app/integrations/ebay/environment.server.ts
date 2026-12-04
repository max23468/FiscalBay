import { z } from "zod";

import { isProduction } from "../../app-links";
import type { EbayEnvironment } from "../../view-models";
import { upstreamJson, UpstreamError, type UpstreamOptions } from "../http.server";

/** Segreti eBay facoltativi: senza valore Sandbox e verifica delle notifiche restano spente. */
type OptionalEbaySecrets = {
  EBAY_SANDBOX_CLIENT_ID?: string;
  EBAY_SANDBOX_CLIENT_SECRET?: string;
  EBAY_SANDBOX_RUNAME?: string;
  EBAY_NOTIFICATION_VERIFICATION_TOKEN?: string;
};

// Tipizzati su `Env` come opzionali: `bindings.secret()` in `cloudflare.config.ts` li renderebbe
// obbligatori in ogni ambiente.
declare global {
  namespace Cloudflare {
    interface Env extends OptionalEbaySecrets {}
  }
}

type EbayBindings = OptionalEbaySecrets & {
  APP_ORIGIN: string;
  EBAY_CLIENT_ID: string;
  EBAY_CLIENT_SECRET: string;
  EBAY_RUNAME: string;
  EBAY_SANDBOX_ENABLED?: string;
};

export function sandboxAvailable(env: EbayBindings): boolean {
  return (
    !isProduction(env)
    && env.EBAY_SANDBOX_ENABLED === "true"
    && Boolean(
      env.EBAY_SANDBOX_CLIENT_ID && env.EBAY_SANDBOX_CLIENT_SECRET && env.EBAY_SANDBOX_RUNAME,
    )
  );
}

/** Ambiente configurato: Production sempre, la Sandbox soltanto dove è disponibile. */
export function ebayEnvironmentAvailable(env: EbayBindings, environment: EbayEnvironment) {
  return environment !== "sandbox" || sandboxAvailable(env);
}

export function ebayConfiguration(env: EbayBindings, environment: EbayEnvironment) {
  if (!ebayEnvironmentAvailable(env, environment)) throw new Error("ebay_sandbox_unavailable");
  const sandbox = environment === "sandbox";
  const api = sandbox ? "https://api.sandbox.ebay.com" : "https://api.ebay.com";
  return {
    clientId: sandbox ? env.EBAY_SANDBOX_CLIENT_ID! : env.EBAY_CLIENT_ID,
    clientSecret: sandbox ? env.EBAY_SANDBOX_CLIENT_SECRET! : env.EBAY_CLIENT_SECRET,
    runame: sandbox ? env.EBAY_SANDBOX_RUNAME! : env.EBAY_RUNAME,
    authorizationUrl: sandbox
      ? "https://auth.sandbox.ebay.com/oauth2/authorize"
      : "https://auth.ebay.com/oauth2/authorize",
    tokenUrl: `${api}/identity/v1/oauth2/token`,
    identityUrl: sandbox
      ? "https://apiz.sandbox.ebay.com/commerce/identity/v1/user/"
      : "https://apiz.ebay.com/commerce/identity/v1/user/",
    /** Origine delle API seller: solo qui il client invia il token e segue i link del provider. */
    apiOrigin: api,
    ordersUrl: `${api}/sell/fulfillment/v1/order`,
    tradingUrl: `${api}/ws/api.dll`,
    /** Unico endpoint delle API GraphQL di eBay (ordini, impegni d'acquisto, inserzioni, quote). */
    graphqlUrl: sandbox
      ? "https://graphqlapi.sandbox.ebay.com/graphql"
      : "https://graphqlapi.ebay.com/graphql",
  };
}

export type EbayConfiguration = ReturnType<typeof ebayConfiguration>;

/**
 * Richiesta al token endpoint OAuth di eBay con le credenziali dell'applicazione: `grant` porta il
 * tipo di concessione e i suoi campi.
 */
export function requestToken<Schema extends z.ZodType>(
  configuration: EbayConfiguration,
  fetcher: typeof fetch,
  schema: Schema,
  grant: Record<string, string>,
  options: UpstreamOptions = {},
) {
  return upstreamJson(
    fetcher,
    configuration.tokenUrl,
    schema,
    {
      method: "POST",
      headers: {
        authorization: `Basic ${btoa(`${configuration.clientId}:${configuration.clientSecret}`)}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(grant),
    },
    options,
  );
}

// Cache in memoria per fetcher: in Production `fetch` è stabile nell'isolate e il token resta
// valido fino a 60 secondi prima della scadenza; nelle prove ogni mock fetcher resta isolato.
const appTokens = new WeakMap<typeof fetch, Map<string, { value: string; until: number }>>();

/**
 * Token dell'applicazione (`client_credentials`) per le API che non agiscono per un negozio, come
 * quote e chiavi delle notifiche.
 */
export async function applicationToken(
  configuration: EbayConfiguration,
  fetcher: typeof fetch,
  options: Pick<UpstreamOptions, "timeoutMs"> = {},
  scope = "https://api.ebay.com/oauth/api_scope",
  now = Date.now(),
): Promise<string> {
  const key = `${configuration.clientId}:${configuration.apiOrigin}:${scope}`;
  let bucket = appTokens.get(fetcher);
  const cached = bucket?.get(key);
  if (cached && cached.until > now) return cached.value;
  const token = await requestToken(
    configuration,
    fetcher,
    z.object({
      access_token: z.string().min(1).max(8192),
      expires_in: z.number().int().positive().optional(),
    }),
    { grant_type: "client_credentials", scope },
    { ...options, maxBytes: 16_384 },
  );
  const ttlSeconds = Math.max(0, (token.expires_in ?? 7200) - 60);
  if (ttlSeconds > 0) {
    if (!bucket) {
      bucket = new Map();
      appTokens.set(fetcher, bucket);
    }
    bucket.set(key, { value: token.access_token, until: now + ttlSeconds * 1000 });
  }
  return token.access_token;
}

/** Scope OAuth di eBay dal suo nome breve, come `sell.order.read`. */
export const ebayScope = (name: string) => `https://api.ebay.com/oauth/api_scope/${name}`;

/**
 * Scope dei consensi dati prima che FiscalBay li registrasse: login, identità, Fulfillment e
 * sottoscrizione delle notifiche.
 */
export const earlierStoreScopes: readonly string[] = [
  "https://api.ebay.com/oauth/api_scope",
  ebayScope("commerce.identity.readonly"),
  ebayScope("sell.fulfillment.readonly"),
  ebayScope("commerce.notification.subscription"),
];

/** Scope registrati di un consenso; null vale per gli scope dei consensi precedenti. */
export function grantedScopes(value: string | null): ReadonlySet<string> {
  return new Set(value === null ? earlierStoreScopes : value.split(" "));
}

/** Ciò che serve a una chiamata seller: il token viaggia solo verso `configuration.apiOrigin`. */
export type EbayAccess = {
  fetcher: typeof fetch;
  configuration: EbayConfiguration;
  accessToken: string;
  /** Scope concessi dal negozio; assenti, valgono quelli dei consensi precedenti. */
  scopes?: ReadonlySet<string>;
};

/** Il consenso del negozio comprende lo scope indicato con il nome breve. */
export function grants(access: EbayAccess, name: string): boolean {
  return (access.scopes ?? grantedScopes(null)).has(ebayScope(name));
}

/**
 * URL restituito da eBay (per esempio il link `next`) accettato solo se HTTPS, sulla stessa origine
 * API dell'ambiente, senza credenziali e sotto il percorso atteso. Altrimenti la lettura fallisce
 * chiusa prima di inviare il token.
 */
export function ebayApiUrl(configuration: EbayConfiguration, value: string, path: string): URL {
  let url: URL;
  try {
    url = new URL(value, configuration.apiOrigin);
  } catch {
    throw new UpstreamError("invalid_response");
  }
  // Stryker disable next-line ConditionalExpression: l'origine include lo schema, quindi ogni URL non HTTPS è già rifiutato dal confronto con `apiOrigin`.
  if (url.protocol !== "https:") throw new UpstreamError("invalid_response");
  if (
    url.origin !== configuration.apiOrigin
    || url.username
    || url.password
    || (url.pathname !== path && !url.pathname.startsWith(`${path}/`))
  ) {
    throw new UpstreamError("invalid_response");
  }
  return url;
}
