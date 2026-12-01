import { env } from "cloudflare:workers";
import { expect, it, vi } from "vitest";

import { acquisitionSources, countedCall } from "../app/domain/order-acquisition-context.server";
import { acquireOrders } from "../app/domain/order-acquisition.server";
import { setSwitch } from "../app/domain/service-settings.server";
import { ebayScope } from "../app/integrations/ebay/environment.server";
import { ebayStoreScopes } from "../app/integrations/ebay/store-link.server";
import { tradingShutdownAt } from "../app/view-models";
import { access, order } from "./fixtures/ebay-client-fixtures";
import { syntheticBuyerUserId } from "./fixtures/ebay-fixtures";
import {
  acquire,
  acquireModern,
  ebay,
  grantedAt,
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

/** Riga dell'impegno per l'inserzione indicata. */
const listingItem = (itemId: string) => ({
  quantity: 1,
  item: { itemId, sku: null },
  itemSku: null,
});

/** Riga Fulfillment di un'inserzione nel marketplace indicato. */
const listingLine = (legacyItemId: string, listingMarketplaceId: string) => ({
  legacyItemId,
  title: `Articolo ${legacyItemId}`,
  quantity: 1,
  lineItemCost: { value: "1.00", currency: "EUR" },
  listingMarketplaceId,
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
        // Inserzione mai vista: nessuna immagine salvata nasconde una lettura.
        lineItems: [{ ...listingLine("220000000002", "EBAY_IT"), lineItemId: "riga-dopo" }],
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

it("legge gli impegni con la cadenza del negozio, a pagine, e prosegue senza le inserzioni non leggibili", async () => {
  const start = "2026-09-02T00:00:00.000Z";
  const hours = (count: number) => new Date(Date.parse(start) + count * 3_600_000).toISOString();
  const first = ebay({
    orders: [],
    commitments: [commitment({ itemCommitmentId: "1", lineItem: listingItem("999") })],
  });
  expect(await acquireModern(first, start)).toBe("complete");
  expect(operations(first)).toEqual(["SellerItemCommitments", "SellerListing"]);

  // Entro la cadenza la passata non riparte; una richiesta manuale la fa ripartire.
  const soon = ebay({ orders: [] });
  expect(await acquireModern(soon, hours(1))).toBe("complete");
  expect(operations(soon)).toEqual([]);
  await env.DB.prepare("UPDATE sync_state SET requested_at = ?").bind(hours(1)).run();
  const requested = ebay({ orders: [] });
  expect(await acquireModern(requested, hours(2))).toBe("complete");
  expect(operations(requested)).toEqual(["SellerItemCommitments"]);

  // Allo scadere della cadenza: due pagine, un'inserzione già nota, una non leggibile, un impegno
  // scartato dalla lettura e uno con un importo illeggibile, segnalati nelle rispettive pagine.
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const later = ebay({
    orders: [],
    commitmentPages: [
      [commitment({ itemCommitmentId: "2", lineItem: listingItem("999") }), { state: null }],
      [
        commitment({ itemCommitmentId: "3", lineItem: listingItem("555") }),
        commitment({
          itemCommitmentId: "4",
          lineItem: listingItem("777"),
          totals: { committedTotal: { original: { value: "uno", currency: "EUR" } } },
        }),
      ],
    ],
    fail: (_, init) =>
      String(init?.body).includes('"listingId":"555"')
        ? new Response(null, { status: 503 })
        : undefined,
  });
  let logged: unknown[] = [];
  try {
    expect(await acquireModern(later, hours(8))).toBe("complete");
    logged = log.mock.calls.map(([line]) => JSON.parse(String(line)));
  } finally {
    log.mockRestore();
  }
  const bodies = later.mock.calls
    .filter(([, init]) => String(init?.body).includes('"operationName":"SellerItemCommitments"'))
    .map(([, init]) => JSON.parse(String(init?.body)).variables);
  // Il primo intervallo parte dal limite con la sovrapposizione, la seconda pagina dal cursore.
  expect(bodies).toEqual([
    {
      first: expect.objectContaining({
        filter: expect.objectContaining({
          dateRange: {
            dateType: "UPDATED",
            dateTimeRange: { startDateTime: "2026-09-02T01:45:00.000Z", endDateTime: hours(8) },
          },
        }),
      }),
    },
    { page: { maxPageSize: 200, pageCursor: "pagina-1" } },
  ]);
  expect(operations(later).filter((name) => name === "SellerListing")).toHaveLength(1);
  expect(
    (
      await env.DB.prepare(
        `SELECT o.ebay_order_id, i.title, i.image_url FROM orders o
           JOIN order_items i ON i.order_id = o.id ORDER BY o.ebay_order_id`,
      ).all()
    ).results,
  ).toEqual([
    { ebay_order_id: "555-3", title: "", image_url: null },
    { ebay_order_id: "999-1", title: "Inserzione 999", image_url: image },
    { ebay_order_id: "999-2", title: "Inserzione 999", image_url: image },
  ]);
  expect(logged).toEqual([
    expect.objectContaining({ operation: "order_acquisition", failure: "invalid_response" }),
    expect.objectContaining({ operation: "order_acquisition", failure: "invalid_response" }),
  ]);
});

it("registra gli impegni entro il budget e completa le inserzioni nei turni successivi", async () => {
  const start = "2026-09-02T00:00:00.000Z";
  // Prima lettura completa: storico concluso e nessun dettaglio in attesa, così l'esito dipende
  // soltanto dagli impegni.
  expect(await acquireModern(ebay({ orders: [] }), start)).toBe("complete");
  const pages = Array.from({ length: 4 }, (_, page) =>
    Array.from({ length: page === 0 ? 13 : 1 }, (_, index) =>
      commitment({
        itemCommitmentId: String(index + 1),
        lineItem: listingItem(String(100 + page * 20 + index)),
      }),
    ),
  );
  const budget = { calls: 12, pages: 3 };
  await env.DB.prepare("UPDATE sync_state SET requested_at = ?").bind(start).run();
  for (const [hour, expected] of [
    [1, "budget"],
    [2, "complete"],
  ] as const) {
    const provider = ebay({ orders: [], commitmentPages: pages });
    expect(await acquireModern(provider, `2026-09-02T0${hour}:00:00.000Z`, { ...budget })).toBe(
      expected,
    );
    expect(operations(provider).filter((name) => name === "SellerItemCommitments")).toHaveLength(2);
  }
  expect(await env.DB.prepare("SELECT COUNT(*) AS total FROM orders").first("total")).toBe(16);
  expect(
    await env.DB.prepare("SELECT COUNT(*) AS total FROM order_items WHERE title <> ''").first(
      "total",
    ),
  ).toBe(16);
  expect(
    await env.DB.prepare("SELECT commitment_next FROM sync_state").first("commitment_next"),
  ).toBeNull();
});

it("sospende gli impegni dopo la pagina in corso e riprende dal cursore senza rileggere la pagina", async () => {
  const at = "2026-09-02T00:00:00.000Z";
  const pages = [
    [commitment({ lineItem: listingItem("888") })],
    [commitment({ lineItem: listingItem("999") })],
  ];
  const provider = ebay({ orders: [], commitmentPages: pages });
  const stopping: typeof fetch = async (input, init) => {
    const response = await provider(input, init);
    if (String(init?.body).includes('"operationName":"SellerItemCommitments"'))
      await setSwitch(env.DB, "ebay_calls", false, new Date(at));
    return response;
  };
  expect(await acquireModern(stopping, at)).toBe("budget");
  expect(operations(provider)).toEqual(["SellerItemCommitments"]);
  expect(await env.DB.prepare("SELECT COUNT(*) AS total FROM orders").first("total")).toBe(1);
  await setSwitch(env.DB, "ebay_calls", true, new Date(at));
  const resumed = ebay({ orders: [], commitmentPages: pages });
  expect(await acquireModern(resumed, "2026-09-02T01:00:00.000Z")).toBe("complete");
  expect(operations(resumed)).toEqual(["SellerItemCommitments", "SellerListing", "SellerListing"]);
  const request = resumed.mock.calls.find(([, init]) =>
    String(init?.body).includes("SellerItemCommitments"),
  );
  expect(JSON.parse(String(request?.[1]?.body)).variables.page.pageCursor).toBe("pagina-1");
  expect(await env.DB.prepare("SELECT COUNT(*) AS total FROM orders").first("total")).toBe(2);
});

it("registra tutti gli impegni della pagina anche quando resta da completare un'inserzione", async () => {
  const start = "2026-09-02T00:00:00.000Z";
  expect(await acquireModern(ebay({ orders: [] }), start)).toBe("complete");
  await env.DB.prepare("UPDATE sync_state SET requested_at = ?").bind(start).run();
  const commitments = ["888", "999"].map((id) => commitment({ lineItem: listingItem(id) }));
  const first = ebay({ orders: [], commitments });
  expect(await acquireModern(first, "2026-09-02T01:00:00.000Z", { calls: 3, pages: 3 })).toBe(
    "budget",
  );
  expect(operations(first)).toEqual(["SellerItemCommitments", "SellerListing"]);
  expect(await env.DB.prepare("SELECT COUNT(*) AS total FROM orders").first("total")).toBe(2);
  expect(
    await env.DB.prepare("SELECT pending_listing_id FROM order_items WHERE title = ''").first(
      "pending_listing_id",
    ),
  ).toBe("999");

  const limited = ebay({
    orders: [],
    fail: (_, init) =>
      String(init?.body).includes("SellerListing")
        ? new Response(null, { status: 429 })
        : undefined,
  });
  await expect(acquireModern(limited, "2026-09-02T02:00:00.000Z")).rejects.toMatchObject({
    failure: "rate_limited",
  });
  expect(operations(limited)).toEqual(["SellerListing"]);
  expect(
    await env.DB.prepare("SELECT pending_listing_id FROM order_items WHERE title = ''").first(
      "pending_listing_id",
    ),
  ).toBe("999");
  expect(
    await env.DB.prepare("SELECT trading_cursor FROM sync_state").first("trading_cursor"),
  ).toBe("2026-09-02T01:00:00.000Z");
});

it("riusa un'inserzione salvata dopo la registrazione di un impegno", async () => {
  const at = "2026-09-02T00:00:00.000Z";
  expect(await acquireModern(ebay({ orders: [] }), at)).toBe("complete");
  await env.DB.prepare("UPDATE sync_state SET requested_at = ?").bind(at).run();
  const first = ebay({
    orders: [],
    commitments: [commitment({ itemCommitmentId: "99", lineItem: listingItem("999") })],
  });
  expect(await acquireModern(first, "2026-09-02T01:00:00.000Z", { calls: 2, pages: 3 })).toBe(
    "budget",
  );
  const paid = order({
    lastModifiedDate: "2026-09-02T01:10:00.000Z",
    lineItems: [{ ...order().lineItems[0]!, legacyItemId: "999", title: "Titolo dalla lettura" }],
  });
  const provider = ebay({ orders: [paid] });
  await acquireModern(provider, "2026-09-02T02:00:00.000Z");
  expect(
    await env.DB.prepare(
      `SELECT i.title, i.pending_listing_id FROM order_items i JOIN orders o ON o.id = i.order_id
      WHERE o.is_provisional = 1 AND o.merged_into IS NULL`,
    ).first(),
  ).toEqual({ title: "Titolo dalla lettura", pending_listing_id: null });
});

it("salva subito titoli già noti e segnala che resta una pagina di impegni", async () => {
  const at = "2026-09-02T00:00:00.000Z";
  const first = ebay({ orders: [], commitments: [commitment({ lineItem: listingItem("999") })] });
  expect(await acquireModern(first, at)).toBe("complete");
  await env.DB.prepare("UPDATE sync_state SET requested_at = ?").bind(at).run();
  const provider = ebay({
    orders: [],
    commitmentPages: [
      [commitment({ itemCommitmentId: "2", lineItem: listingItem("999") })],
      [commitment({ itemCommitmentId: "3", lineItem: listingItem("999") })],
    ],
  });
  expect(await acquireModern(provider, "2026-09-02T01:00:00.000Z", { calls: 2, pages: 2 })).toBe(
    "budget",
  );
  expect(operations(provider)).toEqual(["SellerItemCommitments"]);
  expect(
    await env.DB.prepare(
      "SELECT title, pending_listing_id FROM order_items WHERE stable_key = '999-2'",
    ).first(),
  ).toEqual({ title: "Inserzione 999", pending_listing_id: null });
});

it("un impegno più vecchio lascia intatto l'acquisto anche senza un titolo noto", async () => {
  const at = "2026-09-02T00:00:00.000Z";
  const existing = commitment({ lineItem: listingItem("999") });
  const first = ebay({
    orders: [],
    commitments: [existing],
    fail: (_, init) =>
      String(init?.body).includes("SellerListing")
        ? new Response(null, { status: 503 })
        : undefined,
  });
  expect(await acquireModern(first, at)).toBe("complete");
  await env.DB.prepare("UPDATE sync_state SET requested_at = ?").bind(at).run();
  const older = ebay({
    orders: [],
    commitments: [{ ...existing, updatedAt: "2026-09-01T07:10:00.000Z" }],
  });
  expect(await acquireModern(older, "2026-09-02T01:00:00.000Z")).toBe("complete");
  expect(operations(older)).toEqual(["SellerItemCommitments"]);
  expect(
    await env.DB.prepare("SELECT last_modified_time FROM orders").first("last_modified_time"),
  ).toBe(existing.updatedAt);
});

it("una conferma ordine in corso di consegna rispetta la sospensione eBay", async () => {
  const now = new Date("2026-09-02T00:00:00.000Z");
  await setSwitch(env.DB, "ebay_calls", false, now);
  const provider = ebay({ orders: [order()] });
  expect(
    await acquireOrders({
      db: env.DB,
      storeId: "s-a",
      grantedAt,
      access: { ...access(provider), scopes: new Set(ebayStoreScopes) },
      now,
      budget: { calls: 12, pages: 3 },
      confirmedOrderId: "12-34567-89012",
    }),
  ).toBe("budget");
  expect(provider).not.toHaveBeenCalled();
});

it("l'evento di un ordine confermato legge l'acquirente soltanto se manca", async () => {
  const run = (fetcher: typeof fetch, at: string) => {
    vi.setSystemTime(new Date(at));
    return acquireOrders({
      db: env.DB,
      storeId: "s-a",
      grantedAt,
      access: { ...access(fetcher), scopes: new Set(ebayStoreScopes) },
      now: new Date(at),
      budget: { calls: 100, pages: 10 },
      confirmedOrderId: "12-34567-89012",
    });
  };
  const first = ebay();
  expect(await run(first, "2026-09-02T00:00:00.000Z")).toBe("complete");
  expect(operations(first)).toEqual(["SellerListing", "OrderBuyers"]);
  const changed = ebay({ orders: [order({ lastModifiedDate: "2026-09-02T00:30:00.000Z" })] });
  expect(await run(changed, "2026-09-02T01:00:00.000Z")).toBe("complete");
  expect(operations(changed)).toEqual([]);
});

it("riconosce il nuovo consenso soltanto con tutti gli scope e chiude Trading allo spegnimento", () => {
  const scoped = (names: string[]) => ({
    ...access(fetch),
    scopes: new Set(names.map((name) => ebayScope(name))),
  });
  const before = "2027-06-29T23:59:59.999Z";
  expect(
    acquisitionSources(
      scoped(["sell.order.read", "sell.commitment.read", "sell.listing.read"]),
      before,
    ),
  ).toEqual({ modern: true, trading: false });
  expect(acquisitionSources(scoped(["sell.order.read"]), before)).toEqual({
    modern: false,
    trading: true,
  });
  expect(acquisitionSources(scoped([]), tradingShutdownAt)).toEqual({
    modern: false,
    trading: false,
  });
});

it("senza marketplace non legge il CF e un valore assente non toglie quello già letto", async () => {
  const taxed = (lastModifiedDate: string, taxIdentifier?: unknown) =>
    order({
      lastModifiedDate,
      buyer: { username: "acquirente-sintetico", ...(taxIdentifier ? { taxIdentifier } : {}) },
    });
  const cf = { taxpayerId: "RSSMRA80A01H501U", taxIdentifierType: "CODICE_FISCALE" };
  expect(await acquireModern(ebay({ orders: [taxed("2026-09-01T09:00:00.000Z", cf)] }))).toBe(
    "complete",
  );
  // Una versione successiva senza il valore non lo rimuove: Fulfillment non è una lettura completa.
  expect(
    await acquireModern(
      ebay({ orders: [taxed("2026-09-02T05:00:00.000Z")] }),
      "2026-09-02T06:00:00.000Z",
    ),
  ).toBe("complete");
  expect(
    (await env.DB.prepare("SELECT value, removed_at FROM tax_identifiers").all()).results,
  ).toEqual([{ value: "RSSMRA80A01H501U", removed_at: null }]);

  // Righe di marketplace diversi: l'ordine non ha marketplace e il dettaglio non chiede il CF.
  const mixed = ebay({
    orders: [
      order({
        orderId: "12-misto",
        creationDate: "2026-09-02T07:00:00.000Z",
        lastModifiedDate: "2026-09-02T07:10:00.000Z",
        lineItems: [
          { ...listingLine("100", "EBAY_IT"), lineItemId: "1" },
          { ...listingLine("101", "EBAY_DE"), lineItemId: "2" },
        ],
      }),
    ],
  });
  expect(await acquireModern(mixed, "2026-09-02T12:00:00.000Z")).toBe("complete");
  const detail = mixed.mock.calls.find(([input]) => String(input).includes("/order/12-misto"))!;
  expect(String(detail[0])).not.toContain("fieldGroups");
  expect(
    await env.DB.prepare(
      `SELECT COUNT(*) AS total FROM order_tax_checks tc JOIN orders o ON o.id = tc.order_id
        WHERE o.ebay_order_id = '12-misto'`,
    ).first("total"),
  ).toBe(0);
});

it("le immagini dalla Listing API non aspettano la quota GetItem", async () => {
  await env.DB.prepare(
    `INSERT INTO ebay_quota_usage (api_origin, call, quota_limit, consumed, reset_at, read_at)
     VALUES ('https://api.ebay.com', 'GetItem', 5000, 4900, '2026-09-03T00:00:00.000Z', ?)`,
  )
    .bind("2026-09-02T00:00:00.000Z")
    .run();
  await env.DB.prepare(
    "INSERT INTO ebay_rate_limits (api_origin, until) VALUES ('https://api.ebay.com#GetItem', ?)",
  )
    .bind("2026-09-03T00:00:00.000Z")
    .run();
  // Ordine non corrente: con Trading l'immagine aspetterebbe l'azzeramento della quota.
  const provider = ebay({
    orders: [
      order({
        creationDate: "2026-08-20T08:00:00.000Z",
        lastModifiedDate: "2026-09-01T09:00:00.000Z",
      }),
    ],
  });
  expect(await acquireModern(provider)).toBe("complete");
  expect(operations(provider)).toContain("SellerListing");
  expect(await env.DB.prepare("SELECT image_url FROM order_items").first("image_url")).toBe(image);
});

it("senza il nuovo consenso un ordine che Trading non restituisce resta non incluso", async () => {
  const provider = ebay({
    trading: () =>
      new Response(
        "<GetOrdersResponse><Ack>Success</Ack><OrderArray></OrderArray></GetOrdersResponse>",
      ),
  });
  expect(await acquire(provider)).toBe("complete");
  expect(
    await env.DB.prepare(
      "SELECT availability FROM order_tax_checks WHERE source = 'ebay_trading_get_orders'",
    ).first("availability"),
  ).toBe("not_included");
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
