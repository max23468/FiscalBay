/**
 * Verifica anti-automazione Turnstile non bloccante per il recupero password, il reinvio del codice
 * non autenticato e l'accesso con password dopo diversi tentativi falliti. L'azione distingue il
 * modulo: Siteverify la restituisce e il server la confronta.
 */
export const turnstileActions = {
  signIn: "sign-in",
  passwordReset: "password-reset",
  emailLink: "email-link",
} as const;

export type TurnstileAction = (typeof turnstileActions)[keyof typeof turnstileActions];

/** Campo del modulo in cui il widget scrive il token. */
export const turnstileField = "cf-turnstile-response";

/** Script del widget, con il rendering esplicito dei soli moduli che lo usano. */
export const turnstileScript =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
