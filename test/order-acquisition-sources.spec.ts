import { env } from "cloudflare:workers";
import { expect, it } from "vitest";

import { countedCall } from "../app/domain/order-acquisition-context.server";
import { order } from "./fixtures/ebay-client-fixtures";
import { syntheticBuyerUserId } from "./fixtures/ebay-fixtures";
import {
  acquire,
  acquireModern,
  ebay,
  image,
  setupScenarios,
} from "./fixtures/order-acquisition-scenarios";

// Fonti delle API moderne per i negozi con il nuovo consenso e fine di Trading allo spegnimento.
setupScenarios();

const commitment = (overrides: Record<string, unknown> = {}) => ({
  itemCommitmentId: "10000000001",
  createdAt: "2026-09-01T07:00:00.000Z",
  updatedAt: "2026-09-01T07:30:00.000Z",
  committedMarketplace: "EBAY_IT",
  buyer: { userId: "acquirente-impegno", username: "acquirente-sintetico" },
  lineItem: { quantity: 1, item: { itemId: "110000000001", sku: null }, itemSku: null },
  totals: { committedTotal: { original: { value: "49.90", currency: "EUR" } } },
  state: { __typename: "ItemCommitmentActive" },
  ...overrides,
});

const tradingCalls = (fetcher: ReturnType<typeof ebay>) =>
  fetcher.mock.calls.filter(([, init]) => new Headers(init?.headers).has("x-ebay-api-call-name"));

const operations = (fetcher: ReturnType<typeof ebay>) =>
  fetcher.mock.calls.flatMap(([input, init]) =>
    String(input) === "https://graphqlapi.ebay.com/graphql"
      ? [JSON.parse(String(init?.body)).operationName as string]
      : [],
  );

it("con il nuovo consenso legge gli acquisti dagli impegni e li consolida nell'ordine pagato", async () => {
  const provider = ebay({
    orders: [],
    commitments: [
      commitment(),
      // Concluso: l'ordine pagato arriva da Fulfillment.
      commitment({ itemCommitmentId: "2", state: { __typename: "ItemCommitmentCompleted" } }),
      // Illeggibile: si salta senza fermare gli altri.
      { itemCommitmentId: "3" },
    ],
  });
  expect(await acquireModern(provider)).toBe("complete");
  expect(tradingCalls(provider)).toEqual([]);
  expect(operations(provider)).toEqual(["SellerItemCommitments", "SellerListing"]);
  const commitmentsCall = provider.mock.calls.find(([, init]) =>
    String(init?.body).includes('"operationName":"SellerItemCommitments"'),
  )!;
  const commitmentsInput = JSON.parse(String(commitmentsCall[1]?.body)).variables.first;
  expect(commitmentsInput.filter.dateRange.dateTimeRange.endDateTime).toBe(
    "2026-09-02T00:00:00.000Z",
  );
  expect(
    await env.DB.prepare(
      `SELECT o.ebay_order_id, o.is_provisional, o.payment_status, o.total_minor,
              o.buyer_user_id, i.title, i.stable_key, i.image_url
         FROM orders o JOIN order_items i ON i.order_id = o.id`,
    ).all(),
  ).toMatchObject({
    results: [
      {
        ebay_order_id: "110000000001-10000000001",
        is_provisional: 1,
        payment_status: "PENDING",
        total_minor: 4990,
        buyer_user_id: "acquirente-impegno",
        title: "Inserzione 110000000001",
        stable_key: "110000000001-10000000001",
        image_url: image,
      },
    ],
  });
  expect(
    await env.DB.prepare("SELECT trading_cursor FROM sync_state").first("trading_cursor"),
  ).toBe("2026-09-02T00:00:00.000Z");

  // Pagato, l'ordine Fulfillment con la stessa riga prende il posto dell'acquisto e ne conserva
  // l'identità dell'acquirente: l'inserzione nota non si rilegge e la Order API non serve.
  const paid = ebay({ orders: [order({ lastModifiedDate: "2026-09-02T00:10:00.000Z" })] });
  expect(await acquireModern(paid, "2026-09-02T08:00:00.000Z")).toBe("complete");
  expect(operations(paid)).toEqual(["SellerItemCommitments"]);
  expect(
    (
      await env.DB.prepare(
        "SELECT ebay_order_id, is_provisional, buyer_user_id FROM orders WHERE merged_into IS NULL",
      ).all()
    ).results,
  ).toEqual([
    { ebay_order_id: "12-34567-89012", is_provisional: 0, buyer_user_id: "acquirente-impegno" },
  ]);
  // Un ordine pagato senza acquisto precedente riceve l'identità dalla Order API.
  const direct = ebay({
    orders: [
      order({
        orderId: "12-diretto",
        creationDate: "2026-09-02T09:00:00.000Z",
        lastModifiedDate: "2026-09-02T09:10:00.000Z",
        lineItems: [],
      }),
    ],
  });
  expect(await acquireModern(direct, "2026-09-02T16:00:00.000Z")).toBe("complete");
  expect(operations(direct)).toEqual(["SellerItemCommitments", "OrderBuyers"]);
  expect(
    await env.DB.prepare(
      "SELECT buyer_user_id FROM orders WHERE ebay_order_id = '12-diretto'",
    ).first("buyer_user_id"),
  ).toBe(syntheticBuyerUserId);
  // Le chiamate GraphQL si contano con il nome dell'operazione.
  expect(
    (
      await env.DB.prepare(
        "SELECT call, count FROM ebay_call_counts WHERE call NOT IN ('order') ORDER BY call",
      ).all()
    ).results,
  ).toEqual([
    { call: "OrderBuyers", count: 1 },
    { call: "SellerItemCommitments", count: 3 },
    { call: "SellerListing", count: 1 },
  ]);
});

it("con il nuovo consenso il CF viene soltanto dal dettaglio Fulfillment e le immagini dalla Listing API", async () => {
  const provider = ebay({
    orders: [
      order({
        buyer: {
          username: "acquirente-sintetico",
          taxIdentifier: { taxpayerId: "RSSMRA80A01H501U", taxIdentifierType: "CODICE_FISCALE" },
        },
        lineItems: [
          {
            lineItemId: "10000000001",
            legacyItemId: "110000000001",
            title: "Articolo sintetico",
            quantity: 1,
            lineItemCost: { value: "49.90", currency: "EUR" },
            listingMarketplaceId: "EBAY_DE",
          },
        ],
      }),
    ],
    buyers: { "12-34567-89012": null },
  });
  expect(await acquireModern(provider)).toBe("complete");
  expect(tradingCalls(provider)).toEqual([]);
  // Il dettaglio usa il marketplace dell'ordine anche fuori dall'Italia: nessuna seconda fonte.
  const detail = provider.mock.calls.find(([input]) =>
    String(input).includes("/order/12-34567-89012?"),
  )!;
  expect(String(detail[0])).toContain("fieldGroups=TAX_BREAKDOWN");
  expect(new Headers(detail[1]?.headers).get("x-ebay-c-marketplace-id")).toBe("EBAY_DE");
  expect(
    (
      await env.DB.prepare(
        "SELECT identifier_type, value, source FROM tax_identifiers WHERE removed_at IS NULL",
      ).all()
    ).results,
  ).toEqual([
    { identifier_type: "CODICE_FISCALE", value: "RSSMRA80A01H501U", source: "ebay_fulfillment" },
  ]);
  expect(await env.DB.prepare("SELECT image_url FROM order_items").first("image_url")).toBe(image);
  // eBay non restituisce l'acquirente: l'ordine resta senza identità, il dettaglio è concluso.
  expect(
    await env.DB.prepare("SELECT buyer_user_id FROM orders").first("buyer_user_id"),
  ).toBeNull();
  expect(
    await env.DB.prepare("SELECT detail_for IS NOT NULL AS done FROM order_source_refs").first(
      "done",
    ),
  ).toBe(1);
});

it("senza il nuovo consenso legge da Trading fino allo spegnimento, poi soltanto da Fulfillment", async () => {
  const before = ebay();
  expect(await acquire(before, "2027-06-29T23:00:00.000Z")).toBe("complete");
  expect(tradingCalls(before).length).toBeGreaterThan(0);
  expect(operations(before)).toEqual([]);

  const after = ebay({
    orders: [
      order({
        orderId: "12-dopo",
        creationDate: "2027-06-30T09:00:00.000Z",
        lastModifiedDate: "2027-06-30T10:00:00.000Z",
      }),
    ],
  });
  expect(await acquire(after, "2027-06-30T12:00:00.000Z")).toBe("complete");
  // Né acquisti prima del checkout, né seconda lettura fiscale, né immagini da Trading; nessuna
  // API che richieda il nuovo consenso.
  expect(tradingCalls(after)).toEqual([]);
  expect(operations(after)).toEqual([]);
  expect(
    await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM orders WHERE ebay_order_id = '12-dopo'",
    ).first("total"),
  ).toBe(1);
});

it("conta le chiamate GraphQL con l'operazione dichiarata e ignora corpi estranei", () => {
  const url = "https://graphqlapi.ebay.com/graphql";
  expect(countedCall(url, { body: JSON.stringify({ operationName: "OrderBuyers" }) })).toBe(
    "OrderBuyers",
  );
  expect(
    countedCall(url, { body: JSON.stringify({ operationName: "Nome con spazi" }) }),
  ).toBeNull();
  expect(countedCall(url, { body: "non json" })).toBeNull();
  expect(countedCall(url)).toBeNull();
});
