import { dash } from "@better-auth/infra";
import { passkey } from "@better-auth/passkey";
import {
  betterAuth,
  type Auth,
  type BetterAuthOptions,
  type BetterAuthPlugin,
  type OAuth2Tokens,
} from "better-auth";
import {
  APIError,
  createAuthMiddleware,
  getAuthoritativeSessionFromCtx,
  getOAuthState,
} from "better-auth/api";
import { emailOTP, genericOAuth, lastLoginMethod } from "better-auth/plugins";
import { z } from "zod";

import {
  linkLanguage,
  notifySecurityEvent,
  sendAuthEmail,
  sendExistingAccountEmail,
} from "./account-email.server";
import { accountDeletionPath, authErrorPath, emailCodeConfirmPath } from "./app-links";
import {
  advanceEmailChange,
  clearEmailChange,
  emailVerificationSeconds,
} from "./domain/email-change.server";
import { sessionPolicy } from "./domain/sessions.server";
import { recordSignupSource } from "./domain/signup-sources.server";
import { logFailure } from "./errors";
import { localizedPath, type Language } from "./i18n";
import { upstreamJson } from "./integrations/http.server";
import { maxPasswordLength, minPasswordLength } from "./limits";
import { hashPassword, verifyPassword } from "./password.server";
import { queueResponseCookies } from "./response-cookies.server";
import { waitUntil } from "./service-activity.server";
import { parseSource } from "./signup-source";

// Chiave del progetto dell'ambiente su dash.better-auth.com: senza, il plugin non viene caricato,
// così sviluppo locale e prove restano fuori dalla dashboard.
declare global {
  namespace Cloudflare {
    interface Env {
      BETTER_AUTH_API_KEY?: string;
    }
  }
}

// La dashboard riceve gli eventi da `runInBackground`, che senza `waitUntil` Workers può
// interrompere dopo la risposta.
const durableBackground: BetterAuthPlugin = {
  id: "durable-background",
  init() {
    return {
      context: { runInBackground: (task) => waitUntil(Promise.resolve(task).catch(() => {})) },
    };
  },
};

const hibpTimeoutMs = 3_000;

/**
 * Controlla se la password compare in Have I Been Pwned inviando solo i primi 5 caratteri del suo
 * SHA-1. In caso di timeout, errore di rete o risposta non valida degrada in modo non bloccante
 * (fail-open) per non impedire mai registrazioni o cambi password.
 */
async function isPasswordCompromised(password: string): Promise<boolean> {
  try {
    const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(password));
    const hash = [...new Uint8Array(digest)]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
    const response = await fetch(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, {
      headers: { "Add-Padding": "true", "User-Agent": "FiscalBay Password Checker" },
      signal: AbortSignal.timeout(hibpTimeoutMs),
    });
    if (!response.ok) {
      logFailure({ error: new Error(`hibp_http_${response.status}`), operation: "sign_in" });
      return false;
    }
    const prefix = `${hash.slice(5)}:`;
    for (const line of (await response.text()).split(/\r?\n/u)) {
      if (!line.toUpperCase().startsWith(prefix)) continue;
      const count = Number(line.slice(prefix.length));
      return Number.isSafeInteger(count) && count > 0;
    }
    return false;
  } catch (error) {
    logFailure({ error, operation: "sign_in" });
    return false;
  }
}

function pwnedPasswordPlugin(enabled: boolean): BetterAuthPlugin {
  return {
    id: "have-i-been-pwned",
    hooks: {
      before: [
        {
          matcher: (ctx) =>
            enabled && (ctx.path === "/sign-up/email" || ctx.path === "/reset-password"),
          handler: createAuthMiddleware(async (ctx) => {
            const body = ctx.body as { password?: unknown; newPassword?: unknown } | undefined;
            const candidate = ctx.path === "/sign-up/email" ? body?.password : body?.newPassword;
            if (
              typeof candidate !== "string"
              || candidate.length < minPasswordLength
              || candidate.length > maxPasswordLength
            )
              return;
            if (await isPasswordCompromised(candidate)) {
              throw new APIError("BAD_REQUEST", {
                code: "PASSWORD_COMPROMISED",
                message:
                  "The password you entered has been compromised. Please choose a different password.",
              });
            }
          }),
        },
      ],
    },
  };
}

// Con `commerce.identity.readonly` eBay restituisce l'email soltanto per gli account business.
const ebayIdentitySchema = z.object({
  userId: z.string().min(1),
  username: z.string().min(1),
  businessAccount: z.object({ email: z.email().optional() }).optional(),
});

/** Domini delle email di cui Google è autorevole oltre ai domini Workspace. */
export const gmailDomain = "gmail.com";
const gmailDomains = new Set([gmailDomain, "googlemail.com"]);

// Richieste in cui una passkey ha superato la verifica dell'utente sul dispositivo: la
// sessione creata dalla stessa richiesta lo registra. La richiesta resta in memoria solo
// finché è in corso.
const userVerifiedRequests = new WeakSet<Request>();

function requireRegistrationApproval(env: Env, email: string) {
  if (env.REGISTRATION_MODE === "open") return;
  // Analizza ogni voce singolarmente: un refuso in un indirizzo non annulla l'intero elenco.
  let emails: string[] | undefined;
  try {
    const parsed: unknown = JSON.parse(env.REGISTRATION_ALLOWED_EMAILS);
    if (Array.isArray(parsed)) {
      const emailSchema = z.string().trim().pipe(z.email());
      let invalidCount = 0;
      emails = [];
      for (const entry of parsed) {
        const result = emailSchema.safeParse(entry);
        if (result.success) emails.push(result.data);
        else invalidCount += 1;
      }
      if (invalidCount > 0) {
        logFailure({
          error: new Error(`registration_allowed_emails_invalid_entries:${invalidCount}`),
          operation: "sign_in",
        });
      }
    }
  } catch {
    // Non registrare il contenuto della configurazione privata.
  }
  if (!emails?.some((allowed) => allowed.toLowerCase() === email.toLowerCase())) {
    throw new APIError("FORBIDDEN", {
      code: "registration_approval_required",
      message: "Registration requires approval.",
    });
  }
}

/**
 * Account mai confermato con un metodo eBay o Google: l'email del provider può appartenere a un
 * altro, come quella business che eBay non verifica. Chi ne riceve i link non deve ottenere un
 * account in cui resta il metodo di chi l'ha creato.
 */
async function unconfirmedProviderAccount(
  env: Env,
  user: { id: string; emailVerified?: boolean },
): Promise<boolean> {
  if (user.emailVerified) return false;
  const method = await env.DB.prepare(
    `SELECT 1 FROM "account" WHERE "userId" = ? AND "providerId" IN ('ebay', 'google') LIMIT 1`,
  )
    .bind(user.id)
    .first();
  return method !== null;
}

type LinkUser = { id: string; email: string; emailVerified?: boolean };

/**
 * Link per impostare la password. La password aggiunta dal link aprirebbe all'indirizzo un account
 * che conserva il metodo di chi l'ha creato: prima serve la conferma, dalla sessione dello stesso
 * utente.
 */
async function sendPasswordReset(env: Env, user: LinkUser, url: string) {
  if (await unconfirmedProviderAccount(env, user)) return;
  sendAuthEmail(env, "reset", { to: user.email, url });
}

/**
 * Sessione della richiesta, o null. Quando l'uso la rinnova, il nuovo cookie raggiunge il browser
 * con la risposta: senza, il browser lo scarterebbe alla scadenza del primo accesso.
 */
export async function readSession(
  env: Env,
  request: Request,
  { refresh = true }: { refresh?: boolean } = {},
) {
  const { headers, response } = await createAuth(env).api.getSession({
    headers: request.headers,
    returnHeaders: true,
    // Una lettura che nessuno ha chiesto, come il badge dell'app chiusa, non allunga la sessione.
    ...(refresh ? {} : { query: { disableRefresh: true } }),
  });
  queueResponseCookies(headers);
  return response;
}

/**
 * Un account nato da eBay o Google si conferma soltanto con la sessione dello stesso utente: chi
 * apre il link senza averla non entra in un account con il metodo di un altro.
 */
async function requireConfirmationSession(env: Env, user: LinkUser, request?: Request) {
  if (!(await unconfirmedProviderAccount(env, user))) return;
  const session = request ? await readSession(env, request) : null;
  if (session?.user.id === user.id) return;
  // Stryker disable next-line StringLiteral: Better Auth passa sempre la richiesta del link.
  const language = request ? linkLanguage(request.url) : "it";
  throw new APIError("FOUND", undefined, {
    location: `${localizedPath(language, authErrorPath)}?error=verification_session`,
  });
}

/** Lingua dell'autorizzazione al negozio chiesta insieme all'accesso eBay, dallo state firmato. */
async function storeGrantLanguage(): Promise<Language | null> {
  // Stryker disable next-line ArrowFunction: null e undefined danno lo stesso esito.
  const state = await getOAuthState().catch(() => null);
  const value = (state as { storeGrantLanguage?: unknown } | null)?.storeGrantLanguage;
  return value === "it" || value === "en" ? value : null;
}

/** Collega il negozio autorizzato in registrazione; un guasto non ferma conferma o accesso. */
export async function activateStoreGrant(env: Env, userId: string, request?: Request) {
  const { activateSignupGrant } = await import("./domain/store-link.server");
  return activateSignupGrant({ env, userId, request }).catch((error: unknown) => {
    logFailure({ request, error, operation: "store_link" });
    return null;
  });
}

/**
 * Il consenso al negozio vive nella tabella delle autorizzazioni: la riga dell'accesso eBay non ne
 * conserva i token, che servono soltanto al collegamento.
 */
async function settleStoreGrant(env: Env, account: { id: string; userId: string }) {
  if (!(await storeGrantLanguage())) return;
  await env.DB.prepare(
    `UPDATE "account" SET "accessToken" = NULL, "refreshToken" = NULL, "accessTokenExpiresAt" = NULL,
       "refreshTokenExpiresAt" = NULL WHERE "id" = ?`,
  )
    .bind(account.id)
    .run();
  await activateStoreGrant(env, account.userId);
}

// Ogni sezione delle opzioni è una funzione propria: la mutation divide il modulo fra le
// funzioni, mentre un solo oggetto resterebbe una parte indivisibile.
function databaseHooks(env: Env): BetterAuthOptions["databaseHooks"] {
  return {
    user: {
      create: {
        before: async (user) => {
          // Include i callback OAuth; non modifica accessi e collegamenti esistenti.
          requireRegistrationApproval(env, user.email);
        },
        // Nuovo utente da Google o eBay: la provenienza arriva nello state firmato (D304). La
        // registrazione con password la salva l'azione dell'accesso, che ne ha l'indirizzo.
        after: async (user) => {
          // Stryker disable next-line ArrowFunction: null e undefined indicano entrambi l'assenza dello state.
          const state = await getOAuthState().catch(() => null);
          if (!state) return;
          const value = (state as { signupSource?: unknown }).signupSource;
          await recordSignupSource(env.DB, user.id, parseSource(value), new Date());
        },
      },
    },
    account: {
      create: {
        // Google o eBay aggiunti a un account che aveva già un accesso: il titolare ne riceve
        // avviso. La password impostata con il link ha l'avviso del reset.
        after: async (account) => {
          if (account.providerId !== "google" && account.providerId !== "ebay") return;
          const other = await env.DB.prepare(
            `SELECT 1 FROM "account" WHERE "userId" = ?1 AND "id" <> ?2
           UNION ALL SELECT 1 FROM "passkey" WHERE "userId" = ?1 LIMIT 1`,
          )
            .bind(account.userId, account.id)
            .first();
          if (other) {
            notifySecurityEvent(env, account.userId, {
              kind: "method-linked",
              method: account.providerId,
            });
          }
          await settleStoreGrant(env, account);
        },
      },
      // Accesso di chi ha già un account FiscalBay, partito da «Registrati» con eBay.
      update: { after: (account) => settleStoreGrant(env, account) },
    },
    session: {
      create: {
        before: async (session, context) => {
          // Cancellazione in corso: nessun metodo apre più una sessione, fino all'eliminazione.
          const deleting = await env.DB.prepare("SELECT 1 FROM account_deletions WHERE user_id = ?")
            .bind(session.userId)
            .first();
          if (deleting) {
            throw new APIError("FORBIDDEN", {
              code: "account_deletion_in_progress",
              // Stryker disable next-line StringLiteral: i client leggono il codice, non il testo.
              message: "Account deletion in progress.",
            });
          }
          return {
            data: {
              ...session,
              passkeyVerified: Boolean(
                context?.request && userVerifiedRequests.has(context.request),
              ),
            },
          };
        },
      },
    },
  };
}

function userOptions(env: Env): BetterAuthOptions["user"] {
  return {
    additionalFields: {
      // Si concede solo dal database: `input: false` lo esclude da registrazione e modifiche.
      admin: { type: "boolean", required: true, defaultValue: false, input: false },
    },
    // Cancellazione dell'account (§30): la richiesta dalle Impostazioni manda il link; la
    // conferma registra la richiesta, ferma accesso, letture e notifiche e torna alla pagina
    // dell'esito senza eliminare l'utente, che il lavoro FiscalBay elimina per ultimo. Il
    // token vale una volta sola e soltanto con la sessione dello stesso utente.
    deleteUser: {
      enabled: true,
      deleteTokenExpiresIn: emailVerificationSeconds,
      sendDeleteAccountVerification: async ({ user, url }) => {
        sendAuthEmail(env, "delete-account", { to: user.email, url });
      },
      beforeDelete: async (user, request) => {
        // Better Auth passa sempre la richiesta del link: «it» vale soltanto per i tipi.
        // Stryker disable next-line StringLiteral: nessun percorso chiama la cancellazione senza richiesta.
        const language = request ? linkLanguage(request.url) : "it";
        // Il lavoro porta con sé lo stop dei rinnovi: si carica soltanto alla conferma.
        const { startAccountDeletion } = await import("./domain/account-deletion.server");
        // Una registrazione non riuscita non scrive nulla: l'account resta com'era e la
        // pagina invita a chiedere un nuovo link, perché questo è già consumato.
        await startAccountDeletion(env, user, language).catch((error: unknown) => {
          logFailure({ request, error, operation: "account_deletion" });
          throw new APIError("INTERNAL_SERVER_ERROR");
        });
        throw new APIError("FOUND", undefined, {
          location: localizedPath(language, accountDeletionPath),
        });
      },
    },
    // L'email si cambia con la conferma del vecchio indirizzo, se verificato, e poi del nuovo.
    changeEmail: {
      enabled: true,
      sendChangeEmailConfirmation: async ({ user, newEmail, url }) => {
        sendAuthEmail(env, "change-email", { to: user.email, url, newEmail });
      },
    },
    validateUserInfo: async ({ user, source }, context) => {
      const provider = source.oauth?.providerId;
      // Stryker disable next-line ConditionalExpression: solo eBay può dare un profilo senza email.
      if (provider === "ebay" && !user.email) return { error: "email_not_found" };
      if (source.action !== "link-account") return;
      // Lo state è già validato da Better Auth. Senza linking esplicito il collegamento avviene
      // per email: Better Auth richiede l'utente locale verificato, qui serve anche l'email
      // verificata e autorevole del provider, che eBay non fornisce.
      const state = await getOAuthState();
      // Stryker disable next-line OptionalChaining: nel callback OAuth lo state c'è sempre.
      if (!state?.link) return user.emailVerified ? undefined : { error: "account_not_linked" };
      // Non basta essere autenticati: il linking esplicito vale solo per la stessa sessione,
      // ancora valida e verificata. Così un account creato in anticipo con l'email di un altro
      // non può conservare un metodo proprio quando il vero titolare recupera l'indirizzo.
      const session = await getAuthoritativeSessionFromCtx(context);
      // Better Auth passa qui user.id = state.link.userId: basta il confronto con la sessione.
      if (!session?.user.emailVerified || state.link.userId !== session.user.id) {
        return { error: "unable_to_link_account" };
      }
    },
  };
}

function passwordOptions(env: Env): BetterAuthOptions["emailAndPassword"] {
  return {
    enabled: true,
    minPasswordLength,
    maxPasswordLength,
    password: { hash: hashPassword, verify: verifyPassword },
    revokeSessionsOnPasswordReset: true,
    // Lo stesso tempo dei link di conferma, che l'email dichiara.
    resetPasswordTokenExpiresIn: emailVerificationSeconds,
    // La registrazione non apre la sessione e risponde allo stesso modo per un indirizzo già
    // registrato: la sessione nasce dal link di conferma. Chi accede con la password senza
    // aver confermato l'email esplora, ma non collega negozi.
    requireEmailVerification: false,
    autoSignIn: false,
    onExistingUserSignUp: async ({ user }, request) => {
      await sendExistingAccountEmail(env, user.email, request);
    },
    sendResetPassword: ({ user, url }) => sendPasswordReset(env, user, url),
    onPasswordReset: async ({ user }) => {
      notifySecurityEvent(env, user.id, { kind: "password-reset" });
    },
  };
}

function verificationOptions(env: Env): BetterAuthOptions["emailVerification"] {
  return {
    expiresIn: emailVerificationSeconds,
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      // Il secondo link arriva al nuovo indirizzo; l'accesso resta sul precedente fino alla conferma.
      const changing = await advanceEmailChange(env.DB, user.id, user.email);
      // Il cambio di indirizzo resta con il solo link.
      const code = changing ? undefined : await newEmailCode(env, user.email);
      sendAuthEmail(env, "verify", { to: user.email, url, code });
    },
    beforeEmailVerification: (user, request) => requireConfirmationSession(env, user, request),
    afterEmailVerification: async (user, request) => {
      await env.DB.batch([
        clearEmailChange(env.DB, user.id),
        // Confermato con il link, il codice della stessa email non vale più.
        env.DB.prepare('DELETE FROM "verification" WHERE "identifier" = ?').bind(
          emailCodeIdentifier(user.email),
        ),
      ]);
      // Con il codice collega il negozio l'azione della pagina, che ne mostra l'esito.
      if (request && new URL(request.url).pathname.endsWith(emailCodeConfirmPath)) return;
      await activateStoreGrant(env, user.id, request);
    },
  };
}

/** Riga del codice di conferma, come la scrive il plugin. */
const emailCodeIdentifier = (email: string) => `email-verification-otp-${email.toLowerCase()}`;

/** Nuovo codice di conferma, che sostituisce quello di un invio precedente. */
async function newEmailCode(env: Env, email: string): Promise<string> {
  await env.DB.prepare('DELETE FROM "verification" WHERE "identifier" = ?')
    .bind(emailCodeIdentifier(email))
    .run();
  // `createAuth` espone il tipo generico, senza gli endpoint dei plugin.
  const { api } = createAuth(env) as unknown as {
    api: {
      createVerificationOTP(input: {
        body: { email: string; type: "email-verification" };
      }): Promise<string>;
    };
  };
  return api.createVerificationOTP({ body: { email, type: "email-verification" } });
}

/** Cookie dell'ultimo metodo di accesso, letto dalla pagina di accesso per indicarlo. */
export const lastLoginMethodCookie = "fiscalbay.ultimo_accesso";

/** Conserva il consenso al negozio dato con «Registrati con eBay», in attesa della conferma. */
async function captureStoreGrant(
  env: Env,
  profile: z.infer<typeof ebayIdentitySchema>,
  tokens: OAuth2Tokens,
) {
  const language = await storeGrantLanguage();
  const { accessToken, refreshToken, accessTokenExpiresAt, refreshTokenExpiresAt } = tokens;
  if (!language || !accessToken || !refreshToken || !refreshTokenExpiresAt) return;
  // Stryker disable next-line ConditionalExpression: Better Auth assegna sempre una scadenza.
  if (!accessTokenExpiresAt) return;
  const { saveSignupGrant } = await import("./domain/store-link.server");
  await saveSignupGrant(env, {
    ebayUserId: profile.userId,
    username: profile.username,
    language,
    tokens: {
      accessToken,
      accessExpiresAt: accessTokenExpiresAt.toISOString(),
      refreshToken,
      refreshExpiresAt: refreshTokenExpiresAt.toISOString(),
    },
  }).catch((error: unknown) => logFailure({ error, operation: "store_link" }));
}

function authPlugins(env: Env, appOrigin: URL): BetterAuthPlugin[] {
  return [
    ...(env.BETTER_AUTH_API_KEY
      ? [dash({ apiKey: env.BETTER_AUTH_API_KEY }), durableBackground]
      : []),
    // Soltanto la conferma dell'indirizzo: il codice nasce con l'email del link e gli altri
    // percorsi del plugin sono chiusi nella route di Auth.
    emailOTP({
      otpLength: 6,
      expiresIn: emailVerificationSeconds,
      allowedAttempts: 5,
      storeOTP: "hashed",
      disableSignUp: true,
      sendVerificationOTP: async () => {},
    }),
    // Una nuova password si confronta con Have I Been Pwned (solo i primi 5 caratteri dello
    // SHA-1), in modalità non bloccante se il servizio esterno non risponde. Attivo su HTTPS.
    pwnedPasswordPlugin(appOrigin.protocol === "https:"),
    // Solo nel cookie del browser, senza campo nel database: la pagina di accesso evidenzia il
    // metodo usato l'ultima volta su questo dispositivo.
    lastLoginMethod({ cookieName: lastLoginMethodCookie, storeInDatabase: false }),
    passkey({
      origin: appOrigin.origin,
      rpID: appOrigin.hostname,
      // L'accesso con passkey non chiede l'email: serve una credenziale rilevabile, altrimenti
      // una chiave di sicurezza ne registrerebbe una che non permette di entrare. La verifica
      // dell'utente resta preferita, come nell'accesso.
      authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
      authentication: {
        // Il plugin accetta anche una passkey senza verifica dell'utente: qui vale come
        // un solo fattore, quindi la sessione non è marcata.
        afterVerification: ({ ctx, verification }) => {
          if (verification.authenticationInfo.userVerified && ctx.request) {
            userVerifiedRequests.add(ctx.request);
          }
        },
      },
    }),
    genericOAuth({
      config: [
        {
          providerId: "ebay",
          name: "eBay",
          authorizationUrl: "https://auth.ebay.com/oauth2/authorize",
          tokenUrl: "https://api.ebay.com/identity/v1/oauth2/token",
          clientId: env.EBAY_CLIENT_ID,
          clientSecret: env.EBAY_CLIENT_SECRET,
          redirectURI: env.EBAY_RUNAME,
          authentication: "basic",
          pkce: true,
          allowIdpInitiated: false,
          scopes: [
            "https://api.ebay.com/oauth/api_scope",
            "https://api.ebay.com/oauth/api_scope/commerce.identity.readonly",
          ],
          accountSubject: ({ profile }) => ebayIdentitySchema.shape.userId.parse(profile.userId),
          getUserInfo: async (tokens) => {
            let profile: z.infer<typeof ebayIdentitySchema>;
            try {
              profile = await upstreamJson(
                fetch,
                "https://apiz.ebay.com/commerce/identity/v1/user/",
                ebayIdentitySchema,
                { headers: { Authorization: `Bearer ${tokens.accessToken}` } },
              );
            } catch (error) {
              // Better Auth chiude il login con un errore generico; il log ne conserva il tipo.
              logFailure({ error, operation: "sign_in" });
              return null;
            }
            await captureStoreGrant(env, profile, tokens);
            // Senza email Better Auth rifiuta il login con `email_not_found` e la pagina di
            // errore indirizza agli altri metodi. L'email business non è verificata da eBay:
            // FiscalBay invia la propria conferma e non la collega da sola a un utente esistente.
            return {
              id: profile.userId,
              userId: profile.userId,
              name: profile.username,
              email: profile.businessAccount?.email,
              emailVerified: false,
            };
          },
        },
      ],
    }),
  ];
}

export function createAuthOptions(env: Env): BetterAuthOptions {
  const appOrigin = new URL(env.APP_ORIGIN);

  return {
    appName: "FiscalBay",
    baseURL: appOrigin.origin,
    database: env.DB,
    secret: env.BETTER_AUTH_SECRET,
    advanced: {
      database: {
        joins: true,
        // Lo schema è provato in CI contro le migration, applicate prima del deploy. Il
        // controllo a runtime, con l'istanza riusata, bloccherebbe l'isolate anche dopo la migration.
        validateSchema: false,
      },
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
    // Il limite dei tentativi si applica prima del router, in auth-route.server.ts, anche ai moduli.
    rateLimit: { enabled: false },
    onAPIError: {
      errorURL: authErrorPath,
      // Un errore imprevisto, come il database che non risponde, esce dal router invece di
      // finire intero nel suo console.error: auth-route.server.ts lo registra con il solo codice.
      throw: true,
    },
    logger: { disabled: true },
    hooks: {
      before: createAuthMiddleware(async (context) => {
        // Anche il tentativo su un account esistente riceve lo stesso rifiuto: il filtro
        // non deve rivelare se un indirizzo fuori elenco è già registrato.
        if (context.path === "/sign-up/email" && typeof context.body?.email === "string") {
          requireRegistrationApproval(env, context.body.email);
        }
      }),
    },
    session: {
      ...sessionPolicy,
      // Ogni richiesta rilegge la sessione da D1: logout e revoche valgono subito.
      // Stryker disable next-line ObjectLiteral: anche un oggetto vuoto lascia disattivata la cache, valore predefinito di Better Auth.
      cookieCache: { enabled: false },
      additionalFields: {
        // La creazione della sessione scrive sempre l'esito della verifica della passkey.
        passkeyVerified: { type: "boolean", required: true, input: false },
      },
    },
    databaseHooks: databaseHooks(env),
    account: {
      encryptOAuthTokens: true,
      accountLinking: {
        allowDifferentEmails: true,
        // La fiducia permette il linking esplicito; validateUserInfo limita quello per email.
        trustedProviders: ["ebay", "google"],
      },
    },
    user: userOptions(env),
    emailAndPassword: passwordOptions(env),
    emailVerification: verificationOptions(env),
    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        // Google è autorevole per Gmail (`gmail.com`, `googlemail.com`) e i domini Workspace (`hd`):
        // per gli altri indirizzi chiediamo la nostra conferma e non colleghiamo per email.
        mapProfileToUser: (profile) => {
          const domain = profile.email.toLowerCase().split("@")[1] ?? "";
          return {
            emailVerified:
              profile.email_verified && (gmailDomains.has(domain) || Boolean(profile.hd)),
          };
        },
      },
    },
    plugins: authPlugins(env, appOrigin),
  };
}

// Costruire Better Auth costa più CPU del resto della richiesta: una istanza per ambiente e isolate.
const instances = new WeakMap<Env, Auth>();

export function createAuth(env: Env): Auth {
  let auth = instances.get(env);
  if (!auth) instances.set(env, (auth = betterAuth(createAuthOptions(env))));
  return auth;
}
