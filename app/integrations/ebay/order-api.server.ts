import { z } from "zod";

import {
  orderObservationSchema,
  type OrderObservation,
} from "../../domain/order-observation.server";
import { parseMinor } from "../../money";
import { UpstreamError } from "../http.server";
import type { EbayAccess } from "./environment.server";
import { graphqlRequest } from "./graphql.server";
import { qualifiedImageUrl } from "./trading.server";

/**
 * Letture dalle API GraphQL che sostituiscono Trading per i negozi con il nuovo consenso (D349):
 * identità immutabile dell'acquirente dalla Order API, acquisti prima del checkout dalla Item
 * Commitment API, titolo e immagine dell'inserzione dalla Listing API. Il CF resta su Fulfillment
 * `getOrder`: la Order API non lo espone.
 */

/** Ordini per richiesta `ordersByIds`, il massimo accettato da eBay. */
export const orderBuyersBatch = 100;

const buyerSchema = z.object({
  userId: z.string().min(1).max(256).nullish(),
  username: z.string().min(1).max(256).nullish(),
});

const ordersQuery = `query OrderBuyers($orderIds: [ID!]!) {
  ordersByIds(input: { orderIds: $orderIds }) {
    __typename
    ... on OrdersByIdsSuccess { orders { orderId buyer { userId username } } }
    ... on OrdersByIdsPartialFailure { orders { orderId buyer { userId username } } }
  }
}`;

const ordersSchema = z.object({
  ordersByIds: z.object({
    __typename: z.string(),
    orders: z
      .array(z.object({ orderId: z.string().min(1).nullish(), buyer: buyerSchema.nullish() }))
      .optional(),
  }),
});

export type OrderBuyer = { userId: string; username: string | null };

/**
 * Identità immutabile dell'acquirente degli ordini indicati, fino a `orderBuyersBatch`. Un ordine
 * assente dalla risposta, o senza identità, non compare nella mappa: eBay esclude gli ordini non
 * trovati senza segnalarli.
 */
export async function readOrderBuyers(
  access: EbayAccess,
  orderIds: readonly string[],
): Promise<Map<string, OrderBuyer>> {
  if (orderIds.length === 0 || orderIds.length > orderBuyersBatch)
    throw new UpstreamError("invalid_response");
  const data = await graphqlRequest(access, "OrderBuyers", ordersQuery, { orderIds }, ordersSchema);
  if (data.ordersByIds.__typename === "OrdersByIdsCompleteFailure") return new Map();
  const requested = new Set(orderIds);
  const buyers = new Map<string, OrderBuyer>();
  for (const order of data.ordersByIds.orders ?? []) {
    const userId = order.buyer?.userId;
    if (!order.orderId || !userId || !requested.has(order.orderId)) continue;
    if (buyers.has(order.orderId)) throw new UpstreamError("invalid_response");
    buyers.set(order.orderId, { userId, username: order.buyer?.username ?? null });
  }
  return buyers;
}

/** Impegni d'acquisto per pagina, il massimo accettato da eBay. */
export const commitmentPageSize = 200;

const commitmentsQuery = `query SellerItemCommitments(
  $first: ItemCommitmentsFirstPageInput
  $page: PageInfoInput
) {
  itemCommitments {
    sellerItemCommitments(input: { itemCommitmentsFirstPage: $first, itemCommitmentsPage: $page }) {
      itemCommitments {
        itemCommitmentId
        createdAt
        updatedAt
        committedMarketplace
        buyer { userId username }
        lineItem { quantity item { itemId sku } itemSku { sellerSku } }
        totals { committedTotal { original { value currency } } }
        state { __typename }
      }
      pagination { nextCursor }
    }
  }
}`;

const amountSchema = z.object({
  value: z.union([z.string(), z.number()]).transform(String),
  currency: z.string().regex(/^[A-Z]{3}$/u),
});

const commitmentSchema = z.object({
  itemCommitmentId: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  committedMarketplace: z.string().nullish(),
  buyer: buyerSchema.nullish(),
  lineItem: z.object({
    quantity: z.number().int().positive(),
    item: z.object({ itemId: z.string().min(1), sku: z.string().nullish() }),
    itemSku: z.object({ sellerSku: z.string().nullish() }).nullish(),
  }),
  totals: z.object({ committedTotal: z.object({ original: amountSchema }) }),
  state: z.object({ __typename: z.string() }),
});

const commitmentsSchema = z.object({
  itemCommitments: z.object({
    sellerItemCommitments: z.object({
      itemCommitments: z.array(z.unknown()),
      pagination: z.object({ nextCursor: z.string().min(1).nullish() }),
    }),
  }),
});

/** Stato concluso: l'ordine pagato arriva da Fulfillment, l'impegno non aggiunge nulla. */
const completedState = "ItemCommitmentCompleted";
/** Stati di un acquisto che non verrà pagato. */
const closedStates = new Set(["ItemCommitmentCancelled", "ItemCommitmentAbandoned"]);

/**
 * Impegno come acquisto prima del checkout. L'identità della riga, `<inserzione>-<impegno>`, è la
 * stessa della riga Fulfillment dell'ordine pagato (`<legacyItemId>-<lineItemId>`): la Order API
 * legge le righe d'ordine con gli ID degli impegni. Il titolo arriva dall'inserzione, a parte.
 */
export function commitmentObservation(
  commitment: z.infer<typeof commitmentSchema>,
  title: string,
): OrderObservation {
  const { itemCommitmentId, lineItem } = commitment;
  const { value, currency } = commitment.totals.committedTotal.original;
  const key = `${lineItem.item.itemId}-${itemCommitmentId}`;
  const closed = closedStates.has(commitment.state.__typename);
  return orderObservationSchema.parse({
    source: "trading",
    buyerUserId: commitment.buyer?.userId ?? undefined,
    externalOrderId: key,
    provisional: true,
    creationTime: commitment.createdAt,
    lastModifiedTime: commitment.updatedAt,
    marketplaceId: commitment.committedMarketplace ?? null,
    total: { minor: parseMinor(value, currency), currency },
    paymentStatus: "PENDING",
    fulfillmentStatus: null,
    cancelStatus: closed ? "CANCELED" : null,
    buyer: { username: commitment.buyer?.username ?? null },
    items: [
      {
        lineItemId: key,
        stableKey: key,
        legacyItemId: lineItem.item.itemId,
        title,
        sku: lineItem.itemSku?.sellerSku ?? lineItem.item.sku ?? null,
        quantity: lineItem.quantity,
        total: { minor: parseMinor(value, currency), currency },
      },
    ],
  });
}

export type CommitmentPage = {
  commitments: Array<z.infer<typeof commitmentSchema>>;
  next: string | null;
  /** Impegni illeggibili saltati: gli altri della pagina restano acquisibili. */
  skipped: number;
};

/**
 * Una pagina degli impegni d'acquisto del venditore modificati nell'intervallo, dal più vecchio:
 * attivi, bloccati nel checkout, annullati e abbandonati. Gli impegni conclusi restano fuori:
 * l'ordine pagato si legge da Fulfillment.
 */
export async function readItemCommitments(
  access: EbayAccess,
  input: { from: string; until: string } | { next: string },
): Promise<CommitmentPage> {
  const variables =
    "next" in input
      ? { page: { maxPageSize: commitmentPageSize, pageCursor: input.next } }
      : {
          first: {
            maxPageSize: commitmentPageSize,
            filter: {
              dateRange: {
                dateType: "UPDATED",
                dateTimeRange: { startDateTime: input.from, endDateTime: input.until },
              },
              filter: {
                includeActive: true,
                includeLocked: true,
                includeCancelled: true,
                includeAbandoned: true,
                includeCompleted: false,
              },
              sort: { sortField: "UPDATED_AT", sortOrder: "ASC" },
            },
          },
        };
  const data = await graphqlRequest(
    access,
    "SellerItemCommitments",
    commitmentsQuery,
    variables,
    commitmentsSchema,
  );
  const page = data.itemCommitments.sellerItemCommitments;
  let skipped = 0;
  const commitments = page.itemCommitments.flatMap((value) => {
    const parsed = commitmentSchema.safeParse(value);
    if (!parsed.success || parsed.data.state.__typename === completedState) {
      if (!parsed.success) skipped += 1;
      return [];
    }
    return [parsed.data];
  });
  return { commitments, next: page.pagination.nextCursor ?? null, skipped };
}

const listingQuery = `query SellerListing($listingId: ID!) {
  sellerListings(input: { listings: [{ listingId: $listingId }] }) {
    __typename
    ... on ListingsSuccess {
      listings {
        ... on ListingSuccess { listing { sellerProduct { title images { ebayImageUrl order } } } }
        ... on ListingPartialSuccess {
          listing { sellerProduct { title images { ebayImageUrl order } } }
        }
      }
    }
  }
}`;

const listingSchema = z.object({
  sellerListings: z.object({
    __typename: z.string(),
    listings: z
      .array(
        z.object({
          listing: z
            .object({
              sellerProduct: z
                .object({
                  title: z.string().nullish(),
                  images: z
                    .array(
                      z.object({ ebayImageUrl: z.string().nullish(), order: z.number().nullish() }),
                    )
                    .nullish(),
                })
                .nullish(),
            })
            .nullish(),
        }),
      )
      .optional(),
  }),
});

export type ListingSummary = { title: string | null; imageUrl: string | null };

/**
 * Titolo e prima immagine qualificata di un'inserzione del venditore, anche conclusa; null se eBay
 * non la restituisce.
 */
export async function readListing(
  access: EbayAccess,
  listingId: string,
): Promise<ListingSummary | null> {
  const data = await graphqlRequest(
    access,
    "SellerListing",
    listingQuery,
    { listingId },
    listingSchema,
  );
  const product = data.sellerListings.listings?.[0]?.listing?.sellerProduct;
  if (!product) return null;
  const images = (product.images ?? []).toSorted(
    (a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER),
  );
  const imageUrl =
    images
      .map((image) => (image.ebayImageUrl ? qualifiedImageUrl(image.ebayImageUrl) : null))
      .find((url) => url !== null) ?? null;
  const title = product.title?.trim() ? product.title.trim().slice(0, 500) : null;
  return { title, imageUrl };
}
