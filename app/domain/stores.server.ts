import { grantsStoreScopes } from "../integrations/ebay/store-link.server";
import { dayMilliseconds } from "../time";
import { tradingShutdownAt, type EbayEnvironment, type SellerReputation } from "../view-models";
import { resumeAfterInactivity } from "./admission.server";
import { deleteOrders, requestOrderBudget, storeDataTables } from "./deletion-steps.server";
import { activeEntitlementSql } from "./grants.server";
import { historyStartSql } from "./history-window.server";
import { syncMinutes } from "./order-sync.server";
import { clearedStoreProfileSql, listedOrder, storeNameSql } from "./store-state.server";

/**
 * Collegamento dei negozi: stato derivato da scollegamento, consenso e pause, separato
 * dall'attività di sincronizzazione. Ogni operazione verifica che il negozio appartenga allo spazio
 * dell'utente.
 */

/** Username dell'account eBay del negozio. */
const usernameSql = "COALESCE(s.display_name, s.ebay_account_id, s.ebay_user_id)";

export type StoreConnection = "active" | "paused" | "reconnect_required" | "disconnected";
/**
 * Ragioni di pausa: «abuse» è la pausa dell'assistenza messa dalla sospensione antiabuso del Free,
 * distinta da quella manuale della console («admin»); il venditore le vede uguali.
 */
export type PauseReason = "manual" | "plan" | "inactivity" | "admin" | "abuse";

/** Ragione della pausa `p` come la legge l'app. */
export const pauseReasonSql = "CASE WHEN p.abuse_review = 1 THEN 'abuse' ELSE p.reason END";

export type StoreStatus = {
  id: string;
  ebayEnvironment: EbayEnvironment;
  name: string;
  username: string;
  /** Logo e pagina del negozio eBay, se il venditore ne ha uno. */
  logoUrl: string | null;
  storeUrl: string | null;
  /** Feedback del venditore su eBay; null prima della lettura. */
  /** Reputazione del venditore (D350); null finché nessuna lettura la riporta. */
  feedback: SellerReputation | null;
  connection: StoreConnection;
  pauseReasons: PauseReason[];
  /** Inizio della pausa per inattività del Free, se c'è. */
  inactiveSince: string | null;
  /** Inizio del consenso corrente; null per un negozio scollegato. */
  consentGrantedAt: string | null;
  consentExpiresAt: string | null;
  /** Ultima lettura riuscita degli ordini su eBay. */
  lastSyncAt: string | null;
  /**
   * Un'acquisizione degli ordini tiene il negozio in questo momento, oppure una lettura chiesta a
   * mano su un negozio attivo aspetta di partire. Un blocco rimasto da un'esecuzione interrotta
   * smette di contare alla sua scadenza.
   */
  syncing: boolean;
  /** Cadenza prevista della lettura periodica per il piano dello spazio. */
  targetMinutes: number;
  /** Ultime letture dei recenti, dalla più recente. */
  recent: { at: string; ok: boolean; newOrders: number }[];
  importedOrders: number;
  /** Marketplace pertinente: quello con più ordini del negozio, se gli ordini lo riportano. */
  marketplace: string | null;
  /** Finestra dello storico e completamento della sua importazione; null prima del primo avvio. */
  history: { days: number; done: boolean } | null;
  /**
   * Invito a ricollegare: prima che il consenso scada e, dopo, per al massimo trenta giorni. Mai
   * per i negozi in pausa, che non leggono eBay.
   */
  reminder: { kind: "expiring" | "expired" | "update"; at: string } | null;
  /**
   * Consenso ancora valido che scade entro trenta giorni, anche per un negozio in pausa: il
   * pannello del negozio lo segnala, così alla ripresa non serve subito un ricollegamento.
   */
  consentExpiring: boolean;
  /**
   * Consenso valido senza gli scope che sostituiscono Trading (D349): il negozio va ricollegato
   * prima dello spegnimento, anche se in pausa.
   */
  consentUpdate: boolean;
};

export type StoreActionResult = "done" | "not_found" | "invalid";
/** «more»: l'eliminazione ha raggiunto il tetto della richiesta e, ripetuta, prosegue. */
export type StoreDeletionResult = StoreActionResult | "more";

/**
 * Le letture di un negozio attivo non riescono: le ultime due sono fallite, quindi un errore
 * isolato, che la lettura successiva supera, non basta.
 */
export function readsFailing(store: StoreStatus) {
  const [last, previous] = store.recent;
  return store.connection === "active" && !!previous && !last!.ok && !previous.ok;
}

/**
 * EBay non risponde: le letture di tutti i negozi attivi non riescono. Riporta l'ultima lettura
 * riuscita fra quei negozi, null se nessuno è mai stato letto; null senza indisponibilità.
 */
export function ebayOutage(stores: StoreStatus[]): { lastSyncAt: string | null } | null {
  const active = stores.filter((store) => store.connection === "active");
  if (active.length === 0 || !active.every(readsFailing)) return null;
  const synced = active.flatMap((store) => (store.lastSyncAt ? [store.lastSyncAt] : []));
  return { lastSyncAt: synced.toSorted().at(-1) ?? null };
}

/** Indisponibilità di eBay per ambiente: Production e Sandbox rispondono ciascuno per sé. */
export function ebayOutages(
  stores: StoreStatus[],
): Map<StoreStatus["ebayEnvironment"], { lastSyncAt: string | null }> {
  const outages = new Map<StoreStatus["ebayEnvironment"], { lastSyncAt: string | null }>();
  for (const environment of ["production", "sandbox"] as const) {
    const outage = ebayOutage(stores.filter((store) => store.ebayEnvironment === environment));
    if (outage) outages.set(environment, outage);
  }
  return outages;
}

const expiringNoticeMilliseconds = 30 * dayMilliseconds;
const expiredReminderMilliseconds = 30 * dayMilliseconds;

/**
 * Negozio ?1 nello spazio dell'utente ?2. Ogni scrittura lo ripete nella propria istruzione: un
 * trasferimento assistito che sposta il negozio dopo una lettura non lascia scrivere sul negozio
 * ormai altrui.
 */
const ownedStoreSql = `SELECT s.id FROM ebay_stores s
  JOIN workspace_members wm ON wm.workspace_id = s.workspace_id
  WHERE s.id = ?1 AND wm.user_id = ?2`;

/** Nome del negozio dell'utente, per la conferma dell'eliminazione. */
async function ownedStoreName(db: D1Database, userId: string, storeId: string) {
  const row = await db
    .prepare(
      `SELECT ${storeNameSql("s")} AS name FROM ebay_stores s WHERE s.id IN (${ownedStoreSql})`,
    )
    .bind(storeId, userId)
    .first<{ name: string }>();
  return row?.name ?? null;
}

type StoreRow = {
  id: string;
  ebay_environment: EbayEnvironment;
  name: string;
  username: string;
  store_logo_url: string | null;
  store_url: string | null;
  feedback_positive_percent: number | null;
  feedback_count: number | null;
  seller_level: SellerReputation["level"];
  disconnected_at: string | null;
  credentials: string | null;
  granted_at: string | null;
  refresh_expires_at: string | null;
  scopes: string | null;
  rejected_at: string | null;
  last_success_at: string | null;
  history_from: string | null;
  history_done_at: string | null;
  window_from: string;
  syncing: number | null;
  requested: number | null;
  pauses: string | null;
  inactive_since: string | null;
  premium: number;
  orders: number;
  marketplace: string | null;
};

type RunRow = { store_id: string; started_at: string; ok: number; new_orders: number };

/**
 * Storico di un negozio avviato: i giorni consultabili sono quelli della finestra attuale dello
 * spazio, perché i recenti coprono il tempo dopo il primo avvio. Un'importazione estesa
 * all'attivazione di una copertura conta quindi un anno pieno, e dopo il ritorno al Free valgono i
 * trenta giorni del Free. L'importazione è conclusa soltanto se parte dall'inizio della finestra o
 * prima: una finestra più ampia, come prima della lettura che segue l'attivazione, resta da
 * importare.
 */
function history(row: StoreRow, at: number): NonNullable<StoreStatus["history"]> {
  const windowFrom = Date.parse(row.window_from);
  return {
    days: Math.round((at - windowFrom) / dayMilliseconds),
    done: row.history_done_at !== null && Date.parse(row.history_from!) <= windowFrom,
  };
}

export function listStores(db: D1Database, userId: string, now = new Date()) {
  return readStores(
    db,
    "s.workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = ?1)",
    userId,
    now,
  );
}

/**
 * Negozi dello spazio dell'utente con i soli campi che servono a filtrare e a nominare: stessa
 * appartenenza e stesso ordine di `listStores`, senza conteggi, letture e stato del consenso.
 */
export async function listStoreScopes(
  db: D1Database,
  userId: string,
): Promise<Pick<StoreStatus, "id" | "ebayEnvironment" | "name" | "pauseReasons">[]> {
  const { results } = await db
    .prepare(
      `SELECT s.id, s.ebay_environment, ${storeNameSql("s")} AS name,
              (SELECT group_concat(${pauseReasonSql}) FROM ebay_store_pauses p
                WHERE p.store_id = s.id) AS pauses
         FROM ebay_stores s
        WHERE s.workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = ?1)
          AND s.data_deleted_at IS NULL
        ORDER BY s.linked_at, s.id`,
    )
    .bind(userId)
    .all<Pick<StoreRow, "id" | "ebay_environment" | "name" | "pauses">>();
  return results.map((row) => ({
    id: row.id,
    ebayEnvironment: row.ebay_environment,
    name: row.name,
    pauseReasons: pauseReasonsOf(row.pauses),
  }));
}

/** Ragioni di pausa di un negozio dall'elenco concatenato della sua riga, in ordine alfabetico. */
const pauseReasonsOf = (pauses: string | null) =>
  (pauses?.split(",").toSorted() ?? []) as PauseReason[];

/** Negozi di uno spazio per la console amministrativa, con lo stesso stato mostrato al venditore. */
export function listWorkspaceStores(db: D1Database, workspaceId: string, now = new Date()) {
  return readStores(db, "s.workspace_id = ?1", workspaceId, now);
}

/** Negozi dello spazio scelto dal filtro SQL sull'alias `s`, con ?1 il suo argomento. */
async function readStores(
  db: D1Database,
  scope: string,
  value: string,
  now: Date,
): Promise<StoreStatus[]> {
  const [{ results }, { results: runs }] = await db.batch<StoreRow | RunRow>([
    db
      .prepare(
        `SELECT s.id, s.ebay_environment, ${storeNameSql("s")} AS name, ${usernameSql} AS username,
              s.store_logo_url, s.store_url, s.feedback_positive_percent, s.feedback_count,
              s.seller_level, s.disconnected_at,
              c.store_id AS credentials, c.granted_at, c.refresh_expires_at, c.scopes,
              c.rejected_at, ss.last_success_at, ss.history_from, ss.history_done_at,
              ${historyStartSql("s.workspace_id", "?2")} AS window_from,
              ss.locked_until > ?2 AS syncing, ss.requested_at IS NOT NULL AS requested,
              (SELECT group_concat(${pauseReasonSql}) FROM ebay_store_pauses p
                WHERE p.store_id = s.id) AS pauses,
              (SELECT paused_at FROM ebay_store_pauses p WHERE p.store_id = s.id
                AND p.reason = 'inactivity') AS inactive_since,
              ${activeEntitlementSql("s.workspace_id", "?2")} AS premium,
              (SELECT COUNT(*) FROM orders o WHERE o.store_id = s.id
                AND ${listedOrder("o", "?2")}) AS orders,
              (SELECT o.marketplace_id FROM orders o WHERE o.store_id = s.id
                AND o.marketplace_id IS NOT NULL AND ${listedOrder("o", "?2")}
                GROUP BY o.marketplace_id ORDER BY COUNT(*) DESC, o.marketplace_id LIMIT 1)
                AS marketplace
         FROM ebay_stores s
         LEFT JOIN ebay_store_credentials c ON c.store_id = s.id
         LEFT JOIN sync_state ss ON ss.store_id = s.id
        WHERE ${scope} AND s.data_deleted_at IS NULL
        ORDER BY s.linked_at, s.id`,
      )
      .bind(value, now.toISOString()),
    // Ultime letture dei negozi dello spazio, dalla più recente.
    db
      .prepare(
        `SELECT r.store_id, r.started_at, r.ok, r.new_orders
           FROM ebay_stores s
           JOIN sync_runs r ON r.store_id = s.id
          WHERE ${scope} AND s.data_deleted_at IS NULL
          ORDER BY r.started_at DESC, r.id DESC`,
      )
      .bind(value),
  ]);
  const recent = new Map<string, StoreStatus["recent"]>();
  for (const run of runs as RunRow[])
    recent.set(run.store_id, [
      ...(recent.get(run.store_id) ?? []),
      { at: run.started_at, ok: run.ok === 1, newOrders: run.new_orders },
    ]);
  const at = now.getTime();
  return (results as StoreRow[]).map((row) => {
    const pauseReasons = pauseReasonsOf(row.pauses);
    const expiresAt = row.refresh_expires_at;
    const expired = !row.credentials || row.rejected_at !== null || Date.parse(expiresAt!) <= at;
    // Un negozio escluso dal piano resta in pausa anche con il consenso scaduto: ricollegarlo
    // non lo farebbe leggere finché non diventa il negozio attivo.
    const connection: StoreConnection = row.disconnected_at
      ? "disconnected"
      : pauseReasons.includes("plan")
        ? "paused"
        : expired
          ? "reconnect_required"
          : pauseReasons.length > 0
            ? "paused"
            : "active";

    let reminder: StoreStatus["reminder"] = null;
    if (pauseReasons.length === 0 && connection === "reconnect_required") {
      // Il consenso si è interrotto con il rifiuto di eBay o alla scadenza nota.
      const since = row.rejected_at ?? expiresAt;
      if (since && at < Date.parse(since) + expiredReminderMilliseconds) {
        reminder = { kind: "expired", at: since };
      }
    } else if (
      connection === "active"
      && Date.parse(expiresAt!) - at <= expiringNoticeMilliseconds
    ) {
      reminder = { kind: "expiring", at: expiresAt! };
    }
    const consentUpdate = !row.disconnected_at && !expired && !grantsStoreScopes(row.scopes);
    // Il ricollegamento rinnova anche la scadenza: l'invito per gli scope basta da solo.
    if (connection === "active" && consentUpdate && !reminder)
      reminder = { kind: "update", at: tradingShutdownAt };
    return {
      id: row.id,
      ebayEnvironment: row.ebay_environment,
      name: row.name,
      username: row.username,
      logoUrl: row.store_logo_url,
      storeUrl: row.store_url,
      feedback:
        row.feedback_positive_percent === null
        && row.feedback_count === null
        && row.seller_level === null
          ? null
          : {
              positivePercent: row.feedback_positive_percent,
              ratings: row.feedback_count,
              level: row.seller_level,
            },
      connection,
      pauseReasons,
      inactiveSince: row.inactive_since,
      consentGrantedAt: row.disconnected_at ? null : row.granted_at,
      consentExpiresAt: row.disconnected_at ? null : expiresAt,
      lastSyncAt: row.last_success_at,
      syncing: row.syncing === 1 || (row.requested === 1 && connection === "active"),
      targetMinutes: syncMinutes[row.premium ? "premium" : "free"],
      recent: recent.get(row.id) ?? [],
      importedOrders: row.orders,
      marketplace: row.marketplace,
      history: row.history_from ? history(row, at) : null,
      reminder,
      // Un negozio scollegato non ha credenziali, quindi risulta già scaduto.
      consentExpiring: !expired && Date.parse(expiresAt!) - at <= expiringNoticeMilliseconds,
      consentUpdate,
    };
  });
}

/** Pausa manuale: ferma le nuove letture, i dati restano consultabili. */
export async function pauseStore(
  db: D1Database,
  userId: string,
  storeId: string,
  now = new Date(),
): Promise<StoreActionResult> {
  // Pausa e lettura dello stato nella stessa transazione: un negozio non più proprio resta intatto.
  const [, store] = await db.batch<{ disconnected: number }>([
    db
      .prepare(
        `INSERT OR IGNORE INTO ebay_store_pauses (store_id, reason, paused_at)
         SELECT id, 'manual', ?3 FROM ebay_stores
          WHERE id IN (${ownedStoreSql}) AND disconnected_at IS NULL`,
      )
      .bind(storeId, userId, now.toISOString()),
    db
      .prepare(
        `SELECT disconnected_at IS NOT NULL AS disconnected FROM ebay_stores
          WHERE id IN (${ownedStoreSql})`,
      )
      .bind(storeId, userId),
  ]);
  const [row] = store!.results;
  if (!row) return "not_found";
  return row.disconnected ? "invalid" : "done";
}

/**
 * Toglie la pausa manuale. La ripresa di un negozio in pausa per inattività è la conferma
 * dell'utente e riprende tutti i negozi dello spazio; piano e amministrazione restano.
 */
export async function resumeStore(
  db: D1Database,
  userId: string,
  storeId: string,
  now = new Date(),
): Promise<StoreActionResult> {
  const [owned, , inactive] = await db.batch([
    db.prepare(ownedStoreSql).bind(storeId, userId),
    db
      .prepare(
        `DELETE FROM ebay_store_pauses WHERE store_id IN (${ownedStoreSql}) AND reason = 'manual'`,
      )
      .bind(storeId, userId),
    db
      .prepare(
        `SELECT 1 FROM ebay_store_pauses
          WHERE store_id IN (${ownedStoreSql}) AND reason = 'inactivity'`,
      )
      .bind(storeId, userId),
  ]);
  if (owned!.results.length === 0) return "not_found";
  if (inactive!.results.length > 0) await resumeAfterInactivity(db, userId, now);
  return "done";
}

/**
 * Pausa operativa dell'assistenza (§15): ferma le letture del negozio finché la console non la
 * toglie. Il venditore la vede e non può toglierla; piano, consenso e dati restano. Messa su un
 * negozio già fermo per la sospensione antiabuso diventa manuale e resta anche dopo l'esito «nessun
 * abuso»; toglierla non tocca la sospensione.
 */
export async function setAdminPause(
  db: D1Database,
  storeId: string,
  paused: boolean,
  now = new Date(),
): Promise<StoreActionResult> {
  const result = paused
    ? await db
        .prepare(`INSERT INTO ebay_store_pauses (store_id, reason, paused_at)
          SELECT id, 'admin', ? FROM ebay_stores WHERE id = ? AND data_deleted_at IS NULL
          ON CONFLICT(store_id, reason) DO UPDATE SET abuse_review = 0
            WHERE ebay_store_pauses.abuse_review = 1`)
        .bind(now.toISOString(), storeId)
        .run()
    : await db
        .prepare(`DELETE FROM ebay_store_pauses WHERE store_id = ? AND reason = 'admin'
          AND abuse_review = 0`)
        .bind(storeId)
        .run();
  if (result.meta.changes) return "done";
  const store = await db
    .prepare("SELECT 1 FROM ebay_stores WHERE id = ? AND data_deleted_at IS NULL")
    .bind(storeId)
    .first();
  // Già in pausa dall'amministrazione: l'esito voluto c'è, nulla da cambiare.
  return !store ? "not_found" : paused ? "done" : "invalid";
}

/** Scollegamento del negozio dell'utente; l'ultima istruzione tocca zero righe se non è suo. */
function disconnectStatements(db: D1Database, userId: string, storeId: string, at: string) {
  return [
    // Senza la riga delle credenziali, ogni rinnovo o import partito prima non trova più il
    // consenso che aveva letto e non scrive.
    db
      .prepare(`DELETE FROM ebay_store_credentials WHERE store_id IN (${ownedStoreSql})`)
      .bind(storeId, userId),
    db
      .prepare(
        `DELETE FROM ebay_store_pauses WHERE store_id IN (${ownedStoreSql}) AND reason = 'manual'`,
      )
      .bind(storeId, userId),
    db
      .prepare(
        `UPDATE ebay_stores SET disconnected_at = COALESCE(disconnected_at, ?3)
          WHERE id IN (${ownedStoreSql})`,
      )
      .bind(storeId, userId, at),
  ];
}

/**
 * Scollega: FiscalBay smette di leggere eBay e cancella i token. Ordini, diritti, quota e piano
 * restano; ricollegare lo stesso account eBay ritrova questo negozio.
 */
export async function disconnectStore(
  db: D1Database,
  userId: string,
  storeId: string,
  now = new Date(),
): Promise<StoreActionResult> {
  const results = await db.batch(disconnectStatements(db, userId, storeId, now.toISOString()));
  return results.at(-1)!.meta.changes ? "done" : "not_found";
}

/**
 * Rimuove il negozio dall'elenco ed elimina i dati, senza ripensamento. La conferma riporta il
 * nome. Con gli ordini vanno letture, ricevute webhook, consegne e preferenze Telegram del negozio.
 * Il riferimento allo spazio resta per riconoscere l'identità al nuovo collegamento e preservare
 * quota e diritti commerciali già registrati.
 */
export async function deleteStoreData(
  db: D1Database,
  userId: string,
  storeId: string,
  confirmation: string,
  now = new Date(),
  beforeDelete: () => Promise<void> = async () => {},
  budget = requestOrderBudget,
): Promise<StoreDeletionResult> {
  const name = await ownedStoreName(db, userId, storeId);
  if (name === null) return "not_found";
  if (confirmation.trim() !== name) return "invalid";
  // Confermata l'eliminazione, prima che i token spariscano.
  await beforeDelete();
  const at = now.toISOString();
  const owned = (table: string) =>
    db.prepare(`DELETE FROM ${table} WHERE store_id IN (${ownedStoreSql})`).bind(storeId, userId);
  // Prima l'arresto: senza consenso nessuna lettura aggiunge ordini mentre i lotti li eliminano.
  const stopped = await db.batch(disconnectStatements(db, userId, storeId, at));
  if (!stopped.at(-1)!.meta.changes) return "not_found";
  // Gli ordini a lotti: una sola istruzione su un negozio grande supera i limiti del database.
  // Un'eliminazione interrotta lascia il negozio scollegato e riprende ripetendo il comando.
  const emptied = await deleteOrders(
    db,
    `SELECT id FROM orders WHERE store_id IN (${ownedStoreSql})`,
    [storeId, userId],
    budget,
  );
  if (!emptied) return "more";
  const results = await db.batch([
    ...disconnectStatements(db, userId, storeId, at),
    // Articoli, identificativi fiscali e grant seguono gli ordini: qui restano soltanto quelli
    // arrivati dopo l'ultimo lotto, eliminati insieme al segno dell'eliminazione.
    ...["orders", ...storeDataTables].map(owned),
    db
      .prepare(
        `UPDATE ebay_stores SET data_deleted_at = ?3, ${clearedStoreProfileSql},
          orders_deleted_through = MAX(COALESCE(orders_deleted_through, ?3), ?3)
          WHERE id IN (${ownedStoreSql})`,
      )
      .bind(storeId, userId, at),
  ]);
  return results.at(-1)!.meta.changes ? "done" : "not_found";
}
