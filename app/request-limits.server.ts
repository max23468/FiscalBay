import { requestLimitRules, type RequestLimit } from "./request-limits";

const limiters = {
  attempts: "REQUEST_LIMIT_ATTEMPTS",
  emails: "REQUEST_LIMIT_EMAILS",
  work: "REQUEST_LIMIT_WORK",
  reports: "REQUEST_LIMIT_REPORTS",
  challenges: "REQUEST_LIMIT_CHALLENGES",
} as const satisfies Record<RequestLimit, keyof Env>;

/**
 * Chiave IP normalizzata per il rate limiting: gli indirizzi IPv6 vengono ricondotti alla loro rete
 * /64 in forma canonica; gli IPv4 mappati in IPv6 (`::ffff:a.b.c.d`) usano l'indirizzo IPv4 invece
 * di collassare tutti nello stesso bucket `0:0:0:0::/64`.
 */
export function clientKey(ip: string): string {
  const trimmed = ip.trim().toLowerCase();
  if (!trimmed.includes(":")) return trimmed;
  const v4Mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/u.exec(trimmed);
  if (v4Mapped) return v4Mapped[1]!;
  const halves = trimmed.split("::");
  if (halves.length > 2) return trimmed;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if (missing < 0 || (halves.length === 1 && missing !== 0)) return trimmed;
  const groups = [...left, ...Array<string>(missing).fill("0"), ...right];
  if (!groups.every((group) => /^[0-9a-f]{1,4}$/u.test(group))) return trimmed;
  const prefix = groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/u, ""));
  return `${prefix.join(":")}::/64`;
}

/**
 * Primo filtro per IP e operazione, con il binding Rate Limiting di Workers (§29): precede
 * sessione, Turnstile e contatori D1, e restituisce i secondi di attesa oltre il limite. Il
 * contatore è del data center e approssimato, mai scritto su D1; la chiave non contiene l'account,
 * quindi la risposta non dice se esiste. Attivo sui domini HTTPS, dove Cloudflare fornisce l'IP del
 * client.
 */
export async function requestLimitWait(
  env: Pick<Env, "APP_ORIGIN" | (typeof limiters)[RequestLimit]>,
  request: Request,
  limit: RequestLimit,
  operation: string,
): Promise<number | null> {
  const ip = request.headers.get("cf-connecting-ip");
  if (!env.APP_ORIGIN.startsWith("https:") || !ip) return null;
  const { success } = await env[limiters[limit]].limit({ key: `${operation}|${clientKey(ip)}` });
  return success ? null : requestLimitRules[limit].period;
}

/** Intestazioni di ogni risposta 429: l'attesa e nessuna copia in cache. */
export function limitedHeaders(wait: number) {
  return { "retry-after": String(wait), "cache-control": "no-store" };
}

/**
 * Intestazioni delle pagine con azioni filtrate: nessuna copia in cache e, dopo un rifiuto, la
 * stessa attesa dell'action, che l'export `headers` della route altrimenti non trasmette.
 */
export function pageHeaders({ actionHeaders }: { actionHeaders: Headers }): HeadersInit {
  const wait = actionHeaders.get("retry-after");
  return { "cache-control": "no-store", ...(wait ? { "retry-after": wait } : {}) };
}
