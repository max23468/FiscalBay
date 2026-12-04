import { deviceName } from "../account/device-name";
import type { Language } from "../i18n";
import { elapsedMs } from "../time";

/**
 * Durata delle sessioni in secondi: scadenza, rinnovo con l'uso e accesso recente. Il rinnovo
 * aggiorna anche l'ultima attività mostrata in Sicurezza, quindi avviene al più una volta l'ora.
 */
export const sessionPolicy = { expiresIn: 7 * 86_400, updateAge: 3_600, freshAge: 86_400 } as const;

/** Campi della sessione Better Auth usati qui, compresi quelli aggiunti da FiscalBay. */
export interface AuthSession {
  session: { id: string; createdAt: Date | string; passkeyVerified?: boolean };
  user: { id: string; admin?: boolean };
}

/**
 * Token tecnico della console: l'etichetta esiste soltanto se il token non è revocato né scaduto.
 * Un token senza scadenza non apre la console.
 */
export async function agentTokenLabel(db: D1Database, tokenHash: string, now: Date) {
  const row = await db
    .prepare(`UPDATE admin_agent_tokens SET used_at = ?2
    WHERE token_hash = ?1 AND revoked_at IS NULL AND julianday(expires_at) > julianday(?2)
    RETURNING label`)
    .bind(tokenHash, now.toISOString())
    .first<{ label: string }>();
  return row?.label ?? null;
}

/** Durata massima della sessione admin dopo la conferma con passkey. */
export const adminSessionMaxAge = 12 * 3_600_000;

/** Accesso delle ultime 24 ore, come la soglia `freshAge` delle route sensibili di Better Auth. */
export function recentSignIn(session: AuthSession, now = new Date()): boolean {
  return elapsedMs(session.session.createdAt, now) < sessionPolicy.freshAge * 1000;
}

/**
 * Livello di accesso all'area admin. Il secondo fattore è la sessione aperta da una passkey con
 * verifica dell'utente: password, Google, eBay o un link email non bastano, anche se l'utente ha
 * una passkey registrata.
 */
export function adminAccess(
  session: AuthSession | null,
  now = new Date(),
): "none" | "verify" | "granted" {
  if (!session?.user.admin) return "none";
  if (
    !session.session.passkeyVerified
    || elapsedMs(session.session.createdAt, now) >= adminSessionMaxAge
  ) {
    return "verify";
  }
  return "granted";
}

/**
 * Motivo per cui la sessione non può aggiungere o rimuovere passkey, oppure null. Un admin che ha
 * già almeno una passkey deve prima accedere con passkey; se non ne ha ancora nessuna (o per gli
 * altri utenti) basta un accesso recente qualsiasi, evitando blocchi permanenti.
 */
export function passkeyChangeBlock(
  session: AuthSession,
  now = new Date(),
  { hasPasskeys = true }: { hasPasskeys?: boolean } = {},
): "conferma-passkey" | "nuovo-accesso" | null {
  if (session.user.admin && hasPasskeys && adminAccess(session, now) !== "granted")
    return "conferma-passkey";
  return recentSignIn(session, now) ? null : "nuovo-accesso";
}

export interface ActiveSession {
  id: string;
  device: string;
  lastActiveAt: string;
  createdAt?: string;
  current: boolean;
}

/** Sessioni non scadute: quella in uso, poi le altre per ultima attività. Il token resta al server. */
export async function listActiveSessions(
  db: D1Database,
  userId: string,
  currentId: string,
  language: Language,
  now = new Date(),
): Promise<ActiveSession[]> {
  const { results } = await db
    .prepare(
      `SELECT "id", "userAgent", "updatedAt", "createdAt" FROM "session"
       WHERE "userId" = ?1 AND "expiresAt" > ?2 ORDER BY "id" = ?3 DESC, "updatedAt" DESC`,
    )
    .bind(userId, now.toISOString(), currentId)
    .all<{ id: string; userAgent: string | null; updatedAt: string; createdAt: string }>();
  return results.map((row) => ({
    id: row.id,
    device: deviceName(row.userAgent, language),
    lastActiveAt: new Date(row.updatedAt).toISOString(),
    createdAt: new Date(row.createdAt).toISOString(),
    current: row.id === currentId,
  }));
}

/**
 * Chiude una sessione dell'utente; quella di un altro utente resta invariata. False se la sessione
 * non è sua o non esiste più.
 */
export async function revokeSession(db: D1Database, userId: string, id: string): Promise<boolean> {
  const result = await db
    .prepare('DELETE FROM "session" WHERE "id" = ? AND "userId" = ?')
    .bind(id, userId)
    .run();
  return result.meta.changes > 0;
}

/** Chiude tutte le sessioni dell'utente tranne quella indicata. */
export async function revokeOtherSessions(
  db: D1Database,
  userId: string,
  currentId: string,
): Promise<void> {
  await db
    .prepare('DELETE FROM "session" WHERE "userId" = ? AND "id" <> ?')
    .bind(userId, currentId)
    .run();
}
