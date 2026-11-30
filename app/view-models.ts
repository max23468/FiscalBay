import type { AreaPath } from "./area-sections";
import { dayMilliseconds } from "./time";

/**
 * Dati che le schermate dell'app ricevono dal server. Un Codice Fiscale da sbloccare non arriva mai
 * al browser: la vista conosce soltanto quanti identificativi attendono lo sblocco.
 */

/**
 * Semantica degli stati: il colore accompagna sempre icona e testo. `neutral` indica un dato
 * assente per natura, da non confondere con `danger`.
 */
export type StatusTone =
  | "success"
  | "info"
  | "warning"
  | "danger"
  | "premium"
  | "locked"
  | "neutral";

/** Esito di un'azione inviata al server; l'avviso, se presente, è già nella lingua dell'utente. */
export interface ActionResult {
  ok: boolean;
  notice?: string;
  /** File creato dall'azione, da scaricare dal suo percorso autenticato. */
  download?: string;
}

export type OrdersNotice =
  /**
   * `at`: ultimo aggiornamento riuscito, null se gli ordini non sono mai stati letti.
   * `maintenance`: le chiamate a eBay sono sospese da FiscalBay, non è eBay a non rispondere.
   */
  | { kind: "ebay-down"; at: string | null; maintenance?: boolean }
  /** Letture di un solo negozio non riuscite: i suoi ordini sono fermi all'istante `at`. */
  | { kind: "store-read-failed"; storeId: string; storeName: string; at: string }
  | { kind: "quota"; until: string }
  /** In lista d'attesa per il Free; `purchase` se prova e Premium sono già disponibili. */
  | { kind: "waitlist"; purchase: boolean }
  | { kind: "store-issue"; storeId: string; storeName: string }
  | {
      /** `consent-update`: consenso valido senza gli scope che sostituiscono Trading. */
      kind: "consent-expiring" | "consent-update";
      storeId: string;
      storeName: string;
      at: string;
      ebayEnvironment: EbayEnvironment;
    }
  | { kind: "importing"; count: number };

/**
 * Reputazione del venditore (D350): percentuale positiva e valutazioni ricevute negli ultimi dodici
 * mesi, livello nel programma standard di eBay. Ogni dato manca finché eBay non lo restituisce.
 */
export type SellerReputation = {
  positivePercent: number | null;
  ratings: number | null;
  level: "top_rated" | "above_standard" | "below_standard" | null;
};

/**
 * Dati economici dell'ordine da Fulfillment, in unità minori della valuta del totale (D333). Il
 * netto è quanto resta al venditore: dovuto prima delle commissioni, meno commissioni eBay e
 * rimborsi conclusi; manca se manca uno dei tre.
 */
export type OrderAmounts = {
  shippingMinor: number | null;
  marketplaceFeeMinor: number | null;
  ebayTaxMinor: number | null;
  refundedMinor: number | null;
  netMinor: number | null;
};

/** Importi salvati come dati economici; null se eBay non ne ha fornito nessuno. */
export function orderAmounts(stored: {
  shippingMinor: number | null;
  marketplaceFeeMinor: number | null;
  ebayTaxMinor: number | null;
  refundedMinor: number | null;
  dueSellerMinor: number | null;
}): OrderAmounts | null {
  const { dueSellerMinor, ...shown } = stored;
  if (dueSellerMinor === null && Object.values(shown).every((value) => value === null)) return null;
  const netMinor =
    dueSellerMinor !== null && shown.marketplaceFeeMinor !== null && shown.refundedMinor !== null
      ? dueSellerMinor - shown.marketplaceFeeMinor - shown.refundedMinor
      : null;
  return { ...shown, netMinor };
}

/** Spegnimento delle API Trading annunciato da eBay, senza proroghe (D348). */
export const tradingShutdownAt = "2027-06-30T00:00:00.000Z";

/** Ambiente eBay di un negozio, condiviso da server e interfaccia. */
export type EbayEnvironment = "production" | "sandbox";

export type Plan = "free" | "premium";

export type TaxIdentifierType = "CF" | "PIVA" | "OTHER";

/** Esito della verifica formale: un'indicazione, mai un blocco del dato. */
export type TaxQuality = "valid" | "format" | "checksum" | "name" | "unverifiable" | "unchecked";

export interface TaxIdentifierView {
  type: TaxIdentifierType;
  /** Nome del tipo estero come riportato da eBay, per `OTHER`. */
  typeLabel?: string;
  value: string;
  quality: TaxQuality;
  /** EBay ha modificato il valore dopo la prima lettura. */
  updated?: boolean;
}

/**
 * Condizione dell'ultima lettura quando resta mostrato un valore letto prima: lettura non riuscita,
 * in corso, senza il dato o con il dato nascosto da eBay.
 */
export type FiscalNotice = "lastKnown" | "checking" | "notReturned" | "masked";

export type FiscalView =
  | { state: "available"; identifiers: TaxIdentifierView[]; notice?: FiscalNotice }
  /**
   * Prima dello sblocco arriva solo il nome del dato: Codice Fiscale, oppure Partita IVA quando
   * l'ordine riporta soltanto quella.
   */
  | {
      state: "locked";
      shownAs: "CF" | "PIVA";
      /**
       * Sblocco sospeso mentre è in corso una nuova verifica eBay, oppure finché l'acquisto non è
       * pagato (D174).
       */
      hold?: "checking" | "unpaid";
    }
  /**
   * Senza motivo eBay non riporta il dato. Altrimenti lo nasconde o lo ha rimosso, oppure
   * l'acquirente ha la fatturazione in un altro Paese.
   */
  | { state: "missing"; reason?: "masked" | "removed" }
  | { state: "missing"; reason: "foreign"; country: string }
  | { state: "checking" }
  | { state: "error" };

export type FiscalState = FiscalView["state"];

/**
 * Situazione fiscale dei filtri: lo stato, con l'acquirente dalla fatturazione estera distinto dal
 * dato non riportato da eBay.
 */
export type FiscalSituation = FiscalState | "foreign";

export const fiscalSituations: FiscalSituation[] = [
  "available",
  "locked",
  "missing",
  "foreign",
  "checking",
  "error",
];

export function fiscalSituation(fiscal: FiscalView): FiscalSituation {
  return fiscal.state === "missing" && fiscal.reason === "foreign" ? "foreign" : fiscal.state;
}

/**
 * Vocabolario normalizzato unico per area reale, anteprima e filtri. Uno stato eBay non previsto
 * non ha una forma normalizzata: si mostra con il codice originale e resta fuori dai filtri.
 */
export type PaymentStatus = "paid" | "unpaid" | "partially_refunded" | "refunded";

export const paymentStatuses: PaymentStatus[] = [
  "paid",
  "unpaid",
  "partially_refunded",
  "refunded",
];

/**
 * Periodi del filtro Ordini, dal più breve: giorni, oppure mesi di calendario con il suffisso `m`.
 * Oltre i 30 giorni del Free sono soltanto Premium.
 */
export const orderPeriods = ["7", "30", "90", "6m", "12m"] as const;
export type OrderPeriod = (typeof orderPeriods)[number];
export const premiumOrderPeriods: ReadonlySet<OrderPeriod> = new Set(["90", "6m", "12m"]);

/**
 * Inizio del periodo che termina all'istante indicato. Un mese di calendario senza il giorno di
 * partenza si ferma al suo ultimo giorno: dal 31 agosto, sei mesi prima è il 28 o il 29 febbraio,
 * mai i primi di marzo.
 */
export function orderPeriodStart(period: OrderPeriod, now: Date): Date {
  const start = new Date(now);
  if (!period.endsWith("m")) {
    start.setTime(now.getTime() - Number(period) * dayMilliseconds);
    return start;
  }
  const day = start.getUTCDate();
  start.setUTCDate(1);
  start.setUTCMonth(start.getUTCMonth() - Number(period.slice(0, -1)));
  const lastDay = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0),
  ).getUTCDate();
  start.setUTCDate(Math.min(day, lastDay));
  return start;
}

/** Stato di evasione; `in_progress` indica una parte degli articoli spedita. */
export type ShippingStatus = "to_ship" | "in_progress" | "shipped" | "cancelled";

export const shippingStatuses: ShippingStatus[] = [
  "to_ship",
  "in_progress",
  "shipped",
  "cancelled",
];

/** Stato normalizzato, oppure codice originale eBay; entrambi null se la fonte non lo riporta. */
export type SourceStatus<Status extends string> =
  | { status: Status; code?: undefined }
  | { status: null; code: string | null };

export interface AddressView {
  line: string;
  postalCode: string;
  city: string;
  province: string | null;
  countryCode: string;
}

/** Contatti dell'acquirente nella forma mostrata; null dove la forma non è riconosciuta. */
export interface ContactsView {
  phone: { display: string; international: string } | null;
  email: { address: string; relay: boolean } | null;
  billingAddress: AddressView | null;
}

export interface OrderItemView {
  id: string;
  title: string;
  sku: string | null;
  quantity: number;
  /** Importo della riga come fornito da eBay; null se la fonte non lo riporta. */
  totalMinor: number | null;
  currency: string;
  /** Inserzione eBay dell'articolo, quando nota. */
  listingId?: string | null;
}

/**
 * Prezzo da mostrare per una riga: unitario quando l'importo diviso per la quantità è esatto
 * nell'esponente della valuta, altrimenti l'importo della riga. Mai centesimi arrotondati.
 */
export function itemPrice(item: OrderItemView): { minor: number; unit: boolean } | null {
  if (item.totalMinor === null) return null;
  return item.totalMinor % item.quantity === 0
    ? { minor: item.totalMinor / item.quantity, unit: true }
    : { minor: item.totalMinor, unit: false };
}

export interface SuggestionView {
  value: string;
  sourceOrder: string;
  sourceDate: string;
  /** Precedenti con codici diversi: si propone il più recente con un avviso. */
  conflict: boolean;
  /** I codici discordanti sono in parte CF e in parte P. IVA. */
  mixedConflict?: true;
  identifier?: TaxIdentifierView;
  issuingCountry?: string | null;
  sourceStore?: string;
  source?: string;
}

export interface OrderView {
  id: string;
  ebayOrderId: string;
  createdAt: string;
  storeId: string;
  storeName: string;
  /** Marketplace dell'ordine, quando la fonte lo riporta. */
  marketplace: string | null;
  buyerName: string | null;
  buyerUsername: string | null;
  shipTo: { name: string | null; locality: string | null; country: string | null } | null;
  items: OrderItemView[];
  totalMinor: number;
  /** Dati economici di Fulfillment; assenti finché eBay non li fornisce. */
  amounts?: OrderAmounts | null;
  currency: string;
  payment: SourceStatus<PaymentStatus>;
  shipping: SourceStatus<ShippingStatus>;
  /** Indirizzo di fatturazione dell'acquirente; non è un dato fiscale da sbloccare. */
  billingAddress: AddressView | null;
  phone: string | null;
  email: string | null;
  /** Assenze dichiarate mascherate dalla fonte, senza deduzioni dal testo. */
  maskedContacts?: ("name" | "phone" | "email" | "billingAddress" | "recipient")[];
  /** Telefono, email e indirizzo nella forma mostrata; gli originali restano qui sopra. */
  contacts: ContactsView;
  fiscal: FiscalView;
  /** Suggerimenti Premium da ordini precedenti, uno per identificativo. */
  suggestions: SuggestionView[];
  /** Perché nessun suggerimento è proposto, quando il motivo è noto. */
  suggestionStatus?: "identity_missing" | "none" | "ambiguous";
  /** Articoli non collegati con certezza agli altri acquisti eBay dello stesso ordine. */
  reconciliationIssue?: boolean;
  thumbnail?: string;
  /** Ultima lettura dei dati fiscali da eBay; null se non ancora avvenuta. */
  lastSyncedAt: string | null;
  /** Ultima modifica dell'ordine su eBay, secondo la fonte. */
  updatedAt: string;
}

export type ConnectionState = "active" | "paused" | "reconnect_required" | "error" | "disconnected";

export interface StoreSyncView {
  at: string;
  ok: boolean;
  newOrders: number;
}

export interface StoreView {
  id: string;
  name: string;
  username: string;
  /** Logo e pagina del negozio eBay, se il venditore ne ha uno. */
  logoUrl?: string | null;
  storeUrl?: string | null;
  /** Feedback del venditore su eBay, quando letto. */
  feedback?: SellerReputation | null;
  /** Marketplace prevalente, quando noto. */
  marketplace: string | null;
  /** Negozio dell'ambiente Sandbox di eBay, disponibile solo sul test. */
  sandbox?: boolean;
  connection: ConnectionState;
  /**
   * Pausa manuale, per piano, per inattività del Free o dell'assistenza: soltanto quella per piano
   * non lascia consultare i dati, soltanto l'assistenza toglie la propria.
   */
  pauseReason?: "manual" | "plan" | "inactivity" | "admin";
  issue?: "reconnect" | "permissions" | "unverifiable";
  syncing: boolean;
  lastSyncAt: string | null;
  notifications: boolean | null;
  importedOrders: number;
  /** Finestra dello storico; null prima del primo avvio dell'importazione. */
  historyDays: number | null;
  importing: boolean;
  /** Inizio e scadenza del consenso corrente; null per un negozio scollegato. */
  connectedAt: string | null;
  consentExpiresAt: string | null;
  /** Consenso valido che scade entro trenta giorni: il pannello invita a ricollegare. */
  consentExpiring?: boolean;
  /** Consenso valido senza la nuova autorizzazione: il pannello invita a ricollegare. */
  consentUpdate?: boolean;
  /** Frequenza prevista della lettura periodica. */
  targetMinutes: number;
  recent: StoreSyncView[];
}

/** Notifiche Telegram dello spazio: chat collegata, preferenze e scelta dei negozi. */
export interface TelegramView {
  /**
   * Chat collegata, con il nome mostrato da Telegram se ne ha uno; null se non collegata.
   * `failure`: consegne ferme perché il bot è bloccato, o non riuscite dopo i tentativi.
   */
  chat: { label: string | null; linkedAt: string; failure?: "blocked" | "unreachable" } | null;
  /** Chat con il bot, per sbloccarlo quando le consegne sono ferme. */
  botUrl: string;
  enabled: boolean;
  filter: "fiscal" | "all";
  mode: "each" | "digest";
  digestTime: string;
  /** Fuso del riepilogo giornaliero. */
  timeZone: string;
  /** `paused`: negozio escluso dal piano, senza ordini da notificare. */
  stores: Array<{ id: string; name: string; enabled: boolean; paused: boolean }>;
}

/** Identificativi letti al massimo in una sola richiesta della campanella. */
export const maxReadNotifications = 50;

/** Origine della notifica, che ne sceglie l'icona; il tono ne sceglie il colore. */
export type NotificationKind =
  | "store-expired"
  | "store-expiring"
  | "store-update"
  | "ebay-down"
  | "store-read-failed"
  | "inactivity"
  | "export-ready"
  | "export-failed"
  | "service"
  | "whats-new"
  | "terms";

export interface NotificationView {
  id: string;
  kind: NotificationKind;
  tone: StatusTone;
  title: string;
  body: string;
  at: string;
  read: boolean;
  /** Pagina dell'area che apre il contesto. */
  href?: AreaPath;
}

export interface AccountView {
  name: string;
  profile: {
    firstName: string;
    lastName: string;
    accountType: "private" | "business";
    companyName: string | null;
  };
  email: string;
  plan: Plan;
  /** La prova Premium si può attivare: mai usata, nessuna copertura in corso, negozio letto. */
  trialAvailable: boolean;
  /** In lista d'attesa per il Free: nessuna lettura periodica né sblocco del Free. */
  waitlisted?: boolean;
  /**
   * Beneficio Free sospeso dalla revisione antiabuso, senza copertura: nessuno sblocco del Free,
   * anche sugli ordini già importati; gli sblocchi già fatti restano visibili.
   */
  freeSuspended?: boolean;
  /** Prova Premium in corso, senza un'altra copertura: finisce all'istante `endsAt`. */
  trial?: { endsAt: string };
  /**
   * Sblocchi del ciclo Free in corso; senza ciclo avviato nessuno sblocco è disponibile.
   * `nextLimit` compare quando il ciclo seguente avrà una quota diversa, per una promozione che
   * inizia o finisce.
   */
  quota?: { used: number; limit: number; cycleEndsAt: string | null; nextLimit?: number };
  /**
   * `endsAt` compare dopo la disdetta: la copertura pagata finisce senza rinnovo. `nextPeriod` è la
   * periodicità di un cambio programmato, che vale dal rinnovo. `granted` segna un lifetime in
   * omaggio, senza acquisto né documenti su Stripe.
   */
  premium?: {
    period: "monthly" | "annual" | "lifetime";
    renewsAt: string | null;
    endsAt?: string | null;
    nextPeriod?: "monthly" | "annual";
    granted?: true;
  };
  /** Premium concesso senza abbonamento: finisce all'istante `endsAt`. */
  grant?: { endsAt: string };
  /**
   * Pagamento senza copertura in corso: in attesa della conferma di Stripe, anche per il lifetime
   * (`lifetime`), abbonamento scelto durante la prova con il primo addebito alla sua fine
   * (`chargeAt`), che dopo la disdetta (`cancelled`) non arriva più, rinnovo non riuscito con il
   * prezzo protetto fino a `protectedUntil`, oppure pagamento rimborsato del lifetime o del periodo
   * in corso, con il rinnovo se l'abbonamento continua.
   */
  payment?:
    | { state: "pending"; lifetime?: true }
    | { state: "refunded"; lifetime?: true; renewsAt?: string }
    | { state: "scheduled"; period: "monthly" | "annual"; chargeAt: string; cancelled?: true }
    | { state: "renewal-failed"; protectedUntil: string };
}

export interface DiagnosticsView {
  version: string;
  storeRef: string | null;
  syncPhase: string;
  errorCode: string | null;
  rights: string;
  correlationId: string;
}

const marketplaces: Record<string, string> = {
  EBAY_IT: "eBay.it",
  EBAY_DE: "eBay.de",
  EBAY_FR: "eBay.fr",
  EBAY_ES: "eBay.es",
  EBAY_GB: "eBay.co.uk",
};

export function marketplaceLabel(id: string) {
  return marketplaces[id] ?? id;
}

/** Negli ultimi tre giorni la fine della prova si mostra in evidenza. */
const trialEndingMilliseconds = 3 * dayMilliseconds;

/**
 * Giorni interi di prova rimasti, come li conta il Checkout di Stripe: zero nell'ultimo giorno, che
 * i testi indicano come «meno di un giorno».
 */
export function trialDaysLeft(endsAt: string, now: string) {
  return Math.max(Math.floor((Date.parse(endsAt) - Date.parse(now)) / dayMilliseconds), 0);
}

export function trialEnding(endsAt: string, now: string) {
  return Date.parse(endsAt) - Date.parse(now) <= trialEndingMilliseconds;
}
