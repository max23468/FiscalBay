import { redirect } from "react-router";
import { z } from "zod";

import { linkLanguage, notifySecurityEvent } from "./account-email.server";
import {
  appBase,
  authErrorPath,
  closedEmailCodePaths,
  emailCodeConfirmPath,
  environmentParam,
  storeNoticeParam,
  ordersPath,
} from "./app-links";
import { createAuth, readSession } from "./auth.server";
import {
  authAttemptWait,
  countAuthAttempt,
  longestAttemptWindow,
} from "./domain/auth-attempts.server";
import { recordEmailChange } from "./domain/email-change.server";
import { passkeyUserHandle, withPasskeyUser } from "./domain/passkey-user.server";
import { registrationComplete, registrationStatus } from "./domain/registration.server";
import { passkeyChangeBlock, recentSignIn } from "./domain/sessions.server";
import { hasUserPasskeys } from "./domain/sign-in-methods.server";
import { completeStoreLink } from "./domain/store-link.server";
import { logFailure, tracePhase } from "./errors";
import { localizedPath } from "./i18n";
import {
  claimStoreLinkSession,
  recordStoreLinkOutcome,
  type StoreLinkOutcome,
} from "./integrations/ebay/store-link.server";
import { maxPasskeyName } from "./limits";
import type { RequestLimit } from "./request-limits";
import { clientKey, limitedHeaders, requestLimitWait } from "./request-limits.server";
import { sha256Hex } from "./sealed.server";

// I token OAuth restano al codice server; metodi e passkey si rimuovono dalle azioni dell'app,
// che conservano sempre un accesso valido. L'elenco delle sessioni restituirebbe i token delle
// altre sessioni: l'app le mostra e le chiude dal server senza esporli. La cancellazione
// dell'account parte soltanto dalle Impostazioni, che chiedono riautenticazione e conferma.
// La verifica della password con la sessione non serve all'app e non ha limiti per indirizzo:
// aperta, chi ha una sessione proverebbe password senza soglia. Lo stesso vale per il cambio
// con la password corrente: l'app la cambia soltanto dal link di reset.
const closedAuthPaths = new Set([
  "/api/auth/delete-user",
  "/api/auth/verify-password",
  "/api/auth/change-password",
  "/api/auth/get-access-token",
  "/api/auth/refresh-token",
  "/api/auth/passkey/delete-passkey",
  "/api/auth/unlink-account",
  "/api/auth/list-sessions",
  "/api/auth/update-session",
  ...closedEmailCodePaths.map((path) => `/api/auth${path}`),
]);
// Registrazione con password, recupero della password e nuovo link di conferma passano soltanto
// dai moduli dell'app, che convalidano profilo, Termini e limiti prima di inoltrare ad Auth.
const formOnlyPaths = new Set([
  "/api/auth/sign-up/email",
  "/api/auth/request-password-reset",
  "/api/auth/send-verification-email",
  `/api/auth${emailCodeConfirmPath}`,
]);
const passkeyEnrollmentPaths = new Set([
  "/api/auth/passkey/generate-register-options",
  "/api/auth/passkey/verify-registration",
  "/api/auth/passkey/update-passkey",
]);
const passkeyRegistrationPath = "/api/auth/passkey/verify-registration";
const linkSocialPath = "/api/auth/link-social";
const changeEmailPath = "/api/auth/change-email";
const ebayCallbackPath = "/api/auth/callback/ebay";
const deletionCallbackPath = "/api/auth/delete-user/callback";

function validEbayCallback(request: Request): boolean {
  if (request.method !== "GET") return false;

  const search = new URL(request.url).searchParams;
  const states = search.getAll("state");
  const codes = search.getAll("code");
  const errors = search.getAll("error");
  if (states.length !== 1 || !states[0] || states[0].length > 4096) return false;
  if ((codes.length === 1) === (errors.length === 1)) return false;
  if (codes.length === 1) return Boolean(codes[0]) && codes[0]!.length <= 1024;
  return Boolean(errors[0]) && errors[0]!.length <= 256;
}

function noStore(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("cache-control", "no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/** Opzioni di registrazione della passkey con l'utente WebAuthn di FiscalBay. */
async function passkeyOptionsResponse(
  response: Response,
  user: Parameters<typeof withPasskeyUser>[1],
): Promise<Response> {
  const options = await response.json<Record<string, unknown>>();
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  return new Response(JSON.stringify(withPasskeyUser(options, user)), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

// Soglie per IP e percorso sui soli invii sensibili, come le regole predefinite di Better Auth:
// il binding Rate Limiting le applica prima di qualunque lettura o scrittura (§29). La
// preparazione della passkey è un GET, ma scrive in D1 una sfida a ogni chiamata; quella
// dell'accesso parte a ogni apertura della pagina di accesso, per il suggerimento nel campo
// email, e ha una soglia propria più ampia. L'elenco si compone a ogni richiesta, così la
// mutation prova ogni regola con i test che la usano.
const attemptLimits = (): Array<{ paths: RegExp; limit: RequestLimit; anyMethod?: true }> => [
  { paths: /^\/(sign-in|sign-up|change-email)(\/|$)/u, limit: "attempts" },
  { paths: /^\/passkey\/verify-(authentication|registration)(\/|$)/u, limit: "attempts" },
  { paths: /^\/email-otp\/verify-email$/u, limit: "attempts" },
  { paths: /^\/passkey\/generate-register-options(\/|$)/u, limit: "attempts", anyMethod: true },
  {
    paths: /^\/passkey\/generate-authenticate-options(\/|$)/u,
    limit: "challenges",
    anyMethod: true,
  },
  {
    paths: /^\/(send-verification-email|request-password-reset|delete-user)(\/|$)/u,
    limit: "emails",
  },
];

/** Percorso Auth senza prefisso, barre ripetute o finali e maiuscole. */
function authPath(request: Request): string {
  return new URL(request.url).pathname
    .toLowerCase()
    .replace(/\/{2,}/gu, "/")
    .replace(/\/$/u, "")
    .replace(/^\/api\/auth/u, "");
}

/**
 * Secondi di attesa del filtro per IP sui percorsi Auth sensibili. I moduli dell'app lo chiamano
 * prima di Turnstile e poi inoltrano la richiesta già ammessa.
 */
export function authLimitWait(env: Env, request: Request, path = authPath(request)) {
  const rule = attemptLimits().find(({ paths }) => paths.test(path));
  return rule && (rule.anyMethod || request.method === "POST")
    ? requestLimitWait(env, request, rule.limit, `auth${path}`)
    : Promise.resolve(null);
}

/** Risposta JSON di Auth oltre un limite, uguale per account esistenti e no. */
export function tooManyAuthRequests(wait: number): Response {
  return Response.json(
    { code: "TOO_MANY_REQUESTS", message: "Too many requests. Try again later." },
    { status: 429, headers: limitedHeaders(wait) },
  );
}

/**
 * Soglie per indirizzo email, indipendenti dall'IP: chi cambia rete non prova più password sullo
 * stesso account né riempie di email la casella di un altro. Il limite del login vale solo per
 * l'accesso con password: Google, eBay e passkey restano disponibili al titolare. Come per i
 * tentativi, l'elenco si compone a ogni richiesta per la mutation.
 */
const addressLimits = () => [
  { paths: /^\/sign-in\/email$/u, window: 900, max: 10 },
  { paths: /^\/email-otp\/verify-email$/u, window: 900, max: 10 },
  {
    paths: /^\/(sign-up\/email|send-verification-email|request-password-reset)$/u,
    window: longestAttemptWindow,
    max: 5,
  },
];

/**
 * Esito della validazione del corpo JSON, letto da una copia che lascia l'originale ad Auth. Un
 * corpo assente o non JSON vale undefined.
 */
async function jsonBody<Schema extends z.ZodType>(request: Request, schema: Schema) {
  const body: unknown = await request
    .clone()
    .json()
    .catch(() => undefined);
  return schema.safeParse(body);
}

const addressBody = z.object({ email: z.string().min(1).max(254) });

/** Collegamento di un metodo: il ramo `idToken` resta chiuso. */
const linkSocialBody = z.looseObject({ idToken: z.never().optional() });

const changeEmailBody = z.object({ newEmail: z.string() });

/**
 * Nome facoltativo della passkey in un corpo oggetto: non vuoto e al più 80 caratteri. Un corpo di
 * altra forma, o assente come nelle opzioni di registrazione, resta da validare ad Auth.
 */
const passkeyBody = z.union([
  z.object({
    name: z
      .string()
      .refine((name) => name.trim() !== "" && name.length <= maxPasskeyName)
      .optional(),
  }),
  z.unknown().refine((body) => !z.looseObject({}).safeParse(body).success),
]);

/** Indirizzo del corpo JSON come impronta: la tabella dei limiti non conserva email in chiaro. */
async function addressKey(request: Request): Promise<string | null> {
  const body = await jsonBody(request, addressBody);
  if (!body.success) return null;
  return `email:${await sha256Hex(body.data.email.trim().toLowerCase())}`;
}

/**
 * Corpo di un modulo urlencoded o multipart: Better Auth ne legge le credenziali, ma l'impronta
 * dell'indirizzo legge soltanto il JSON. Sui percorsi limitati per indirizzo non passa.
 */
function formBody(request: Request): boolean {
  return /application\/x-www-form-urlencoded|multipart\/form-data/iu.test(
    String(request.headers.get("content-type")),
  );
}

/**
 * Applica i limiti per indirizzo, coerenti fra data center; restituisce i secondi di attesa oltre
 * il limite. Attivo sui domini HTTPS come il filtro per IP; il limite interno di Better Auth resta
 * spento (vedi auth.server.ts).
 */
async function addressWait(request: Request, env: Env): Promise<number | "unsupported" | null> {
  if (request.method !== "POST" || !env.APP_ORIGIN.startsWith("https:")) return null;
  const path = authPath(request);
  const rule = addressLimits().find(({ paths }) => paths.test(path));
  if (!rule) return null;
  if (formBody(request)) return "unsupported";
  const address = await addressKey(request);
  if (!address) return null;
  return countAuthAttempt(env.DB, `${address}|${path}`, rule, Date.now());
}

async function authResponse(request: Request, env: Env, admitted = false): Promise<Response> {
  // Il filtro per IP precede sessione, corpo e database; un modulo dell'app l'ha già applicato.
  const limited = admitted ? null : await authLimitWait(env, request);
  if (limited !== null) return tooManyAuthRequests(limited);
  const pathname = new URL(request.url).pathname;
  let emailChange: { userId: string; email: string; newEmail: string } | null = null;
  if (pathname === linkSocialPath) {
    // Un nuovo metodo si collega solo da una sessione verificata e sempre con il consenso del
    // provider: il ramo `idToken` di Better Auth creerebbe l'account senza validateUserInfo.
    const session = await readSession(env, request);
    if (!session) return new Response(null, { status: 401 });
    // Come le altre modifiche critiche, anche chiamata direttamente: serve un accesso recente.
    if (!session.user.emailVerified || !recentSignIn(session)) {
      return new Response(null, { status: 403 });
    }
    if (!(await jsonBody(request, linkSocialBody)).success) {
      return new Response(null, { status: 400 });
    }
  }
  if (pathname === changeEmailPath) {
    const session = await readSession(env, request);
    if (session && !recentSignIn(session)) {
      return new Response(null, { status: 403 });
    }
    const body = await jsonBody(request, changeEmailBody);
    if (session && body.success) {
      emailChange = {
        userId: session.user.id,
        email: session.user.email,
        newEmail: body.data.newEmail,
      };
    }
  }
  // Utente che registra una passkey, per avvisarlo quando la registrazione riesce.
  let enrollingUser: { id: string; email: string; name: string } | null = null;
  if (passkeyEnrollmentPaths.has(pathname)) {
    const session = await readSession(env, request);
    if (!session) return new Response(null, { status: 401 });
    const status = await registrationStatus(env.DB, session.user.id);
    if (!session.user.emailVerified || !registrationComplete(status)) {
      return new Response(null, { status: 403 });
    }
    // Una nuova passkey richiede un accesso recente. Per un admin che ha già almeno una passkey
    // serve una sessione confermata da passkey; se non ne ha ancora nessuna può registrare la
    // prima con un accesso recente, evitando il blocco permanente dell'account admin.
    const isAdmin = Boolean((session.user as { admin?: boolean | null }).admin);
    const hasPasskeys =
      !isAdmin
      || pathname === "/api/auth/passkey/update-passkey"
      || (await hasUserPasskeys(env.DB, session.user.id));
    if (passkeyChangeBlock(session, new Date(), { hasPasskeys }))
      return new Response(null, { status: 403 });
    if (!(await jsonBody(request, passkeyBody)).success) return new Response(null, { status: 400 });
    enrollingUser = session.user;
  }
  const wait = await addressWait(request, env);
  if (wait === "unsupported") return new Response(null, { status: 415 });
  if (wait !== null) return tooManyAuthRequests(wait);
  let response: Response;
  try {
    response = await createAuth(env).handler(request);
  } catch (error) {
    // Auth o il database non rispondono: 503 da riprovare, senza il contenuto dell'errore.
    logFailure({ request, code: "UPSTREAM_UNAVAILABLE", error, operation: "route" });
    return new Response(null, {
      status: 503,
      headers: { "cache-control": "no-store", "retry-after": "60" },
    });
  }
  if (response.ok && emailChange) {
    await recordEmailChange(env.DB, emailChange.userId, emailChange.email, emailChange.newEmail);
  }
  if (response.status >= 500) logFailure({ request, code: "INTERNAL_ERROR", operation: "route" });
  if (pathname === passkeyRegistrationPath && response.ok && enrollingUser) {
    notifySecurityEvent(env, enrollingUser.id, { kind: "passkey-added" });
  }
  if (
    // Il percorso sta qui e non in una costante del modulo: così la mutation lo prova.
    pathname === "/api/auth/passkey/generate-register-options"
    && response.ok
    && response.headers.get("content-type")?.startsWith("application/json")
    && enrollingUser
  ) {
    return passkeyOptionsResponse(response, {
      handle: await passkeyUserHandle(env.DB, enrollingUser.id),
      email: enrollingUser.email,
      name: enrollingUser.name,
    });
  }
  return response;
}

async function handleEbayCallback(
  request: Request,
  env: Env,
  fetcher: typeof fetch,
): Promise<Response> {
  if (!validEbayCallback(request)) {
    return noStore(Response.redirect(new URL(authErrorPath, env.APP_ORIGIN), 303));
  }
  // Il RuName ha un solo callback: lo state distingue il collegamento negozio dal login eBay.
  const search = new URL(request.url).searchParams;
  const state = search.get("state")!;
  const link = await claimStoreLinkSession(env.DB, state);
  if (!link) return noStore(await authResponse(request, env));

  const session = await readSession(env, request);
  const sessionUserId = session?.user.id ?? null;
  let outcome: StoreLinkOutcome | null;
  if (link.kind === "duplicate") {
    // Stesso esito del primo callback, solo a chi ha avviato il collegamento; mentre il primo
    // è ancora in corso si torna agli ordini senza un esito anticipato.
    outcome = sessionUserId === link.userId ? link.outcome : "errore";
  } else {
    outcome = await completeStoreLink({ env, link, sessionUserId, search, fetcher, request }).catch(
      (error: unknown) => {
        logFailure({ request, error, operation: "store_link" });
        return "errore" as const;
      },
    );
    await recordStoreLinkOutcome(env.DB, state, outcome);
  }
  // Lo state comincia con la lingua e, se il collegamento parte da Negozi, con «-negozi».
  const [language, place] = state.split("_", 1)[0]!.split("-");
  const target = place === "negozi" ? `${appBase}/negozi` : ordersPath;
  const home = localizedPath(language === "en" ? language : "it", target);
  const query = new URLSearchParams();
  if (outcome) query.set(storeNoticeParam, outcome);
  // Negozi elenca tutti gli ambienti; gli Ordini mostrano quello del negozio collegato.
  if (link.ebayEnvironment === "sandbox" && place !== "negozi")
    query.set(environmentParam, "sandbox");
  const destination = query.size > 0 ? `${home}?${query}` : home;
  return noStore(Response.redirect(new URL(destination, env.APP_ORIGIN), 303));
}

/**
 * Il link di cancellazione appartiene all'utente della sessione e vale ancora. Better Auth consuma
 * il token prima del confronto con l'utente: verificarlo qui evita che lo bruci una sessione
 * diversa, un accesso mancante o un metodo diverso da GET, e il titolare lo conserva.
 */
async function deletionLinkOwned(request: Request, env: Env): Promise<boolean> {
  const token = new URL(request.url).searchParams.get("token");
  if (request.method !== "GET" || !token) return false;
  const session = await readSession(env, request);
  if (!session) return false;
  const { internalAdapter } = await createAuth(env).$context;
  const verification = await internalAdapter.findVerificationValue(`delete-account-${token}`);
  return (
    verification?.value === session.user.id
    && new Date(verification.expiresAt).getTime() > Date.now()
  );
}

/**
 * Link di conferma della cancellazione: riuscito porta all'esito senza la sessione, che il lavoro
 * ha già chiuso; scaduto, già usato o aperto senza la sessione dello stesso utente porta alla
 * pagina di errore, nella lingua della richiesta, invece della risposta JSON di Auth. Se la
 * richiesta non si registra la pagina invita a riprovare con un nuovo link.
 */
async function handleDeletionCallback(request: Request, env: Env): Promise<Response> {
  const language = linkLanguage(request.url);
  const failure = (error: "delete_link" | "delete_failed") =>
    noStore(
      Response.redirect(
        new URL(`${localizedPath(language, authErrorPath)}?error=${error}`, env.APP_ORIGIN),
        303,
      ),
    );
  if (!(await deletionLinkOwned(request, env))) return failure("delete_link");
  const response = await authResponse(request, env);
  if (response.status >= 500) return failure("delete_failed");
  if (response.status !== 302) return failure("delete_link");
  const headers = new Headers(response.headers);
  const { authCookies } = await createAuth(env).$context;
  // I cookie della sessione chiusa si eliminano con gli stessi attributi con cui sono nati.
  for (const { name, attributes } of [
    authCookies.sessionToken,
    authCookies.sessionData,
    authCookies.dontRememberToken,
  ])
    headers.append(
      "set-cookie",
      `${name}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${attributes.secure ? "; Secure" : ""}`,
    );
  headers.set("cache-control", "no-store");
  return new Response(null, { status: 302, headers });
}

/**
 * Accessi con password non riusciti dallo stesso IP prima che il modulo chieda Turnstile: chi
 * sbaglia una volta non lo vede, chi prova molte password sì.
 */
export const signInFailures = { window: 900, max: 3 };

export const signInFailureKey = (request: Request) => {
  const ip = request.headers.get("cf-connecting-ip");
  return ip ? `sign-in-failures|${clientKey(ip)}` : null;
};

/** Secondi per cui l'accesso con password dell'IP richiede Turnstile, o null. */
export async function signInChallengeWait(env: Env, request: Request): Promise<number | null> {
  const key = signInFailureKey(request);
  return key ? authAttemptWait(env.DB, key, signInFailures, Date.now()) : null;
}

const signInPath = "/api/auth/sign-in/email";

/**
 * Accesso con password chiamato direttamente: conta gli errori come il modulo e, quando il modulo
 * chiederebbe Turnstile, si rifiuta, perché qui la sfida non si può presentare.
 */
async function directSignIn(request: Request, env: Env): Promise<Response> {
  const limited = await authLimitWait(env, request);
  if (limited !== null) return tooManyAuthRequests(limited);
  const challenge = await signInChallengeWait(env, request);
  if (challenge !== null) return tooManyAuthRequests(challenge);
  const response = await authResponse(request, env, true);
  const key = signInFailureKey(request);
  if (response.status === 401 && key)
    await countAuthAttempt(env.DB, key, signInFailures, Date.now());
  return response;
}

export function handleAuthRequest(
  request: Request,
  env: Env,
  fetcher: typeof fetch = fetch,
): Promise<Response> | Response {
  // Barre ripetute o finali e maiuscole non aggirano i controlli sui percorsi.
  const pathname = `/api/auth${authPath(request)}`;
  if (closedAuthPaths.has(pathname) || formOnlyPaths.has(pathname))
    return new Response(null, { status: 404 });
  if (pathname === signInPath && request.method === "POST") return directSignIn(request, env);
  if (pathname === deletionCallbackPath) return handleDeletionCallback(request, env);
  if (pathname !== ebayCallbackPath) return authResponse(request, env);
  return handleEbayCallback(request, env, fetcher);
}

const forwardedHeaders = ["cookie", "origin", "user-agent", "accept-language", "cf-connecting-ip"];

/**
 * Invia al router di Better Auth un'azione dei moduli dell'app, con gli stessi limiti dei tentativi
 * delle chiamate dirette alle route Auth. `admitted` indica che il modulo ha già applicato il
 * filtro per IP di `authLimitWait`, che non conta due volte lo stesso invio.
 */
export async function forwardToAuth(
  env: Env,
  request: Request,
  path: string,
  body: Record<string, unknown> = {},
  admitted = false,
): Promise<Response> {
  const headers = new Headers({ "content-type": "application/json" });
  for (const name of forwardedHeaders) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  tracePhase(request, "auth-forward");
  const response = await authResponse(
    new Request(new URL(`/api/auth${path}`, env.APP_ORIGIN), {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
    env,
    admitted,
  );
  tracePhase(request, "auth-response");
  return response;
}

/** Redirect dopo un'azione inoltrata ad Auth, con i cookie di sessione che ha impostato. */
export function redirectWithCookies(location: string, response: Response): Response {
  const headers = new Headers({ "cache-control": "no-store" });
  for (const cookie of response.headers.getSetCookie()) headers.append("set-cookie", cookie);
  return redirect(location, { status: 303, headers });
}

/**
 * Redirect dopo l'uscita: oltre ai cookie chiusi da Auth, il browser svuota la memoria del sito
 * (`sessionStorage`, `localStorage`, IndexedDB), così chi usa lo stesso dispositivo non ritrova lo
 * stato della sessione precedente. I cookie restano ad Auth, che chiude soltanto i suoi.
 */
export function signedOutRedirect(location: string, response: Response): Response {
  const signedOut = redirectWithCookies(location, response);
  signedOut.headers.set("clear-site-data", '"storage"');
  return signedOut;
}
