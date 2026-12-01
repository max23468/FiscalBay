import { z } from "zod";

import {
  orderObservationSchema,
  type MaskedBuyerField,
  type OrderObservation,
} from "../../domain/order-observation.server";
import { parseMinor } from "../../money";
import { dayMilliseconds } from "../../time";
import { upstreamJson, UpstreamError } from "../http.server";
import { ebayApiUrl, type EbayAccess } from "./environment.server";

type Amount = { value: string; currency: string };
type Contact = {
  fullName?: string;
  email?: string;
  primaryPhone?: { phoneNumber?: string };
  contactAddress?: Record<string, unknown> & { addressLine1?: string };
};

/** Campi dell'ordine Fulfillment letti dal modello; li valida lo schema dell'osservazione. */
type FulfillmentOrderDetail = {
  orderId: string;
  creationDate: string;
  lastModifiedDate: string;
  orderPaymentStatus?: string;
  orderFulfillmentStatus?: string;
  cancelStatus?: { cancelState?: string };
  pricingSummary: { total: Amount; deliveryCost?: Amount };
  totalMarketplaceFee?: Amount;
  paymentSummary?: {
    totalDueSeller?: Amount;
    refunds?: Array<{ amount?: Amount; refundStatus?: string }>;
  };
  buyer?: { username?: string; buyerRegistrationAddress?: Contact };
  fulfillmentStartInstructions?: Array<{ shippingStep?: { shipTo?: Contact } }>;
  lineItems?: Array<{
    lineItemId: string;
    legacyItemId?: string;
    title: string;
    sku?: string;
    quantity: number;
    lineItemCost?: Amount;
    listingMarketplaceId?: string;
    ebayCollectAndRemitTaxes?: Array<{ taxType?: string; amount?: Amount }>;
  }>;
};

const money = ({ value, currency }: Amount) => ({ minor: parseMinor(value, currency), currency });

/** Imposte sul valore aggiunto che eBay riscuote e versa al posto del venditore. */
const valueAddedTaxes = new Set(["VAT", "GST"]);

/**
 * Importo nella valuta dell'ordine in unità minori; null se assente, illeggibile o in un'altra
 * valuta. Gli importi economici sono accessori: un valore illeggibile non blocca l'ordine.
 */
function orderMinor(amount: Amount | undefined, currency: string): number | null {
  if (!amount || amount.currency !== currency) return null;
  try {
    return parseMinor(String(amount.value), currency);
  } catch {
    return null;
  }
}

/** Somma degli importi; null se uno manca o non si legge. */
function sum(values: Array<number | null>): number | null {
  return values.every((value) => value !== null)
    ? values.reduce<number>((total, value) => total + value!, 0)
    : null;
}

/**
 * Dati economici dell'ordine letti da Fulfillment con la stessa chiamata (D333): spedizione,
 * commissioni eBay, IVA riscossa da eBay, rimborsi conclusi e importo dovuto al venditore prima
 * delle commissioni.
 */
function orderAmounts(order: FulfillmentOrderDetail, currency: string) {
  // Stryker disable next-line ArrayDeclaration: un elemento inventato non ha imposte, quindi la somma non cambia.
  const taxes = (order.lineItems ?? []).flatMap((item) =>
    // Stryker disable next-line ArrayDeclaration: un'imposta inventata non ha tipo e resta esclusa.
    (item.ebayCollectAndRemitTaxes ?? []).filter((tax) => valueAddedTaxes.has(String(tax.taxType))),
  );
  // Stryker disable next-line ArrayDeclaration: un rimborso inventato non è concluso e resta escluso.
  const refunds = (order.paymentSummary?.refunds ?? []).filter(
    (refund) => refund.refundStatus === "REFUNDED",
  );
  return {
    shippingMinor: orderMinor(order.pricingSummary.deliveryCost, currency),
    marketplaceFeeMinor: orderMinor(order.totalMarketplaceFee, currency),
    ebayTaxMinor: sum(taxes.map((tax) => orderMinor(tax.amount, currency))),
    refundedMinor: sum(refunds.map((refund) => orderMinor(refund.amount, currency))),
    dueSellerMinor: orderMinor(order.paymentSummary?.totalDueSeller, currency),
  };
}

// eBay smette di restituire email dopo 14 giorni e nome, telefono e prima riga dell'indirizzo
// dopo 90: oltre quelle età un campo assente è mascherato, non rimosso.
const emailDays = 14;
const contactDays = 90;

/**
 * Campi dell'acquirente assenti per il mascheramento eBay alla data della lettura. Un campo
 * presente resta un dato fornito, anche oltre il limite.
 */
function maskedFields(
  order: FulfillmentOrderDetail,
  registration: Contact | undefined,
  shipTo: Contact | undefined,
  observedAt: string,
): MaskedBuyerField[] {
  const age = (Date.parse(observedAt) - Date.parse(order.creationDate)) / dayMilliseconds;
  // Un campo annidato conta solo se eBay ha fornito il contenitore che lo racchiude.
  const fields: Array<[MaskedBuyerField, unknown, number, unknown]> = [
    ["email", registration?.email, emailDays, true],
    ["name", registration?.fullName, contactDays, true],
    ["phone", registration?.primaryPhone?.phoneNumber, contactDays, true],
    [
      "billingAddress.addressLine1",
      registration?.contactAddress?.addressLine1,
      contactDays,
      registration?.contactAddress,
    ],
    ["shipTo.name", shipTo?.fullName, contactDays, shipTo],
    ["shipTo.phone", shipTo?.primaryPhone?.phoneNumber, contactDays, shipTo],
    [
      "shipTo.address.addressLine1",
      shipTo?.contactAddress?.addressLine1,
      contactDays,
      shipTo?.contactAddress,
    ],
  ];
  return fields.flatMap(([field, value, days, container]) =>
    age > days && !value && container ? [field] : [],
  );
}

/** Campi senza i quali un ordine non diventa un'osservazione. */
const observableOrderSchema = z.looseObject({
  pricingSummary: z.looseObject({ total: z.looseObject({}) }),
});

/**
 * Lettura Fulfillment come osservazione validata del modello ordini, con importi esatti. I campi
 * non previsti, inclusi i dati fiscali, non entrano nell'osservazione. `observedAt` distingue i
 * campi mascherati per l'età dell'ordine da quelli assenti.
 */
export function fulfillmentObservation(payload: unknown, observedAt: string): OrderObservation {
  if (!observableOrderSchema.safeParse(payload).success)
    throw new UpstreamError("invalid_response");
  const order = payload as FulfillmentOrderDetail;
  const lineItems = order.lineItems ?? [];
  const registration = order.buyer?.buyerRegistrationAddress;
  const shipTo = order.fulfillmentStartInstructions?.[0]?.shippingStep?.shipTo;
  const marketplaces = new Set(lineItems.map((item) => item.listingMarketplaceId));
  return orderObservationSchema.parse({
    source: "fulfillment",
    externalOrderId: order.orderId,
    provisional: false,
    creationTime: order.creationDate,
    lastModifiedTime: order.lastModifiedDate,
    marketplaceId: marketplaces.size === 1 ? [...marketplaces][0] : null,
    total: money(order.pricingSummary.total),
    amounts: orderAmounts(order, order.pricingSummary.total.currency),
    paymentStatus: order.orderPaymentStatus,
    fulfillmentStatus: order.orderFulfillmentStatus,
    cancelStatus: order.cancelStatus?.cancelState,
    buyer: {
      username: order.buyer?.username,
      name: registration?.fullName,
      email: registration?.email,
      phone: registration?.primaryPhone?.phoneNumber,
      billingAddress: registration?.contactAddress,
      shipTo: shipTo && {
        name: shipTo.fullName,
        phone: shipTo.primaryPhone?.phoneNumber,
        address: shipTo.contactAddress,
      },
      masked: maskedFields(order, registration, shipTo, observedAt),
    },
    items: lineItems.map((item) => ({
      lineItemId: item.lineItemId,
      legacyItemId: item.legacyItemId,
      // Stessa forma di `OrderLineItemID` Trading (articolo-transazione), da qualificare
      // sugli ordini combinati: senza coincidenza gli ordini restano distinti.
      stableKey: item.legacyItemId ? `${item.legacyItemId}-${item.lineItemId}` : null,
      title: item.title,
      sku: item.sku,
      quantity: item.quantity,
      total: item.lineItemCost ? money(item.lineItemCost) : null,
    })),
  });
}

const fulfillmentOrderSchema = z.looseObject({ orderId: z.string().min(1) });

/** Osservazione fiscale con tipo originale; un'assenza non è mai una rimozione autorevole. */
export function fulfillmentTaxIdentifiers(payload: unknown) {
  const order = z
    .object({
      buyer: z
        .object({
          taxIdentifier: z
            .object({
              taxpayerId: z.string().trim().min(1),
              taxIdentifierType: z.string().trim().min(1),
              issuingCountry: z
                .string()
                .regex(/^[A-Z]{2}$/u)
                .nullish(),
            })
            .nullish(),
        })
        .nullish(),
    })
    .parse(payload);
  const tax = order.buyer?.taxIdentifier;
  return tax
    ? [
        {
          value: tax.taxpayerId,
          type: tax.taxIdentifierType,
          issuingCountry: tax.issuingCountry ?? null,
          source: "ebay_fulfillment" as const,
        },
      ]
    : [];
}
const fulfillmentPageSchema = z.looseObject({
  orders: z.array(fulfillmentOrderSchema).default([]),
  total: z.number().int().nonnegative(),
  // Validato prima di seguirlo: può essere relativo o puntare altrove.
  next: z.string().optional(),
});

export type FulfillmentPage = z.infer<typeof fulfillmentPageSchema>;

export function buildLastModifiedFilter(start: Date, end: Date): string {
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start > end) {
    throw new RangeError("Intervallo incrementale eBay non valido");
  }
  return `lastmodifieddate:[${start.toISOString()}..${end.toISOString()}]`;
}

/** Ordini creati nell'intervallo, estremi inclusi: date UTC già normalizzate. */
export function buildCreationDateFilter(from: string, until: string): string {
  return `creationdate:[${from}..${until}]`;
}

const ordersPath = "/sell/fulfillment/v1/order";

/** Massimo di ordini di una lettura per ID con `getOrders`. */
export const orderIdsLimit = 50;

/**
 * Una pagina di `getOrders`: la prima con limite e filtro, le successive dal link `next` di eBay,
 * seguito solo sulla stessa origine API dell'ambiente. Con `orderIds` legge fino a 50 ordini
 * indicati, in una sola pagina.
 */
export async function readFulfillmentOrders(
  access: EbayAccess,
  page: { limit: number; filter: string } | { next: string } | { orderIds: readonly string[] },
): Promise<FulfillmentPage> {
  let url: URL;
  if ("next" in page) {
    url = ebayApiUrl(access.configuration, page.next, ordersPath);
  } else if ("orderIds" in page) {
    if (page.orderIds.length === 0 || page.orderIds.length > orderIdsLimit)
      throw new RangeError("Ordini eBay da leggere per ID non validi");
    url = ebayApiUrl(access.configuration, access.configuration.ordersUrl, ordersPath);
    url.searchParams.set("orderIds", page.orderIds.join(","));
  } else {
    url = ebayApiUrl(access.configuration, access.configuration.ordersUrl, ordersPath);
    url.searchParams.set("limit", String(page.limit));
    url.searchParams.set("filter", page.filter);
  }
  return upstreamJson(access.fetcher, url.href, fulfillmentPageSchema, {
    headers: { authorization: `Bearer ${access.accessToken}` },
  });
}

/** Un solo ordine con `getOrder`, per la lettura del dettaglio. */
export async function readFulfillmentOrder(
  access: EbayAccess,
  orderId: string,
  tax?: { marketplaceId?: string },
): Promise<unknown> {
  const url = ebayApiUrl(
    access.configuration,
    `${access.configuration.ordersUrl}/${encodeURIComponent(orderId)}`,
    ordersPath,
  );
  const headers: Record<string, string> = { authorization: `Bearer ${access.accessToken}` };
  if (tax) {
    url.searchParams.set("fieldGroups", "TAX_BREAKDOWN");
    if (tax.marketplaceId !== undefined) {
      headers["X-EBAY-C-MARKETPLACE-ID"] = z
        .string()
        .regex(/^EBAY_[A-Z_]{2,20}$/u)
        .parse(tax.marketplaceId);
    }
  }
  return upstreamJson(access.fetcher, url.href, fulfillmentOrderSchema, { headers });
}
