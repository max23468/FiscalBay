import { vi } from "vitest";

export const syntheticOrderId = "12-00000-00001";
export const emptyTradingOrders =
  "<GetOrdersResponse><Ack>Success</Ack><PaginationResult><TotalNumberOfEntries>0</TotalNumberOfEntries></PaginationResult><HasMoreOrders>false</HasMoreOrders><OrderArray></OrderArray></GetOrdersResponse>";
export const syntheticTradingXml = `<?xml version="1.0" encoding="UTF-8"?>
<GetOrdersResponse xmlns="urn:ebay:apis:eBLBaseComponents">
  <Ack>Success</Ack>
  <OrderArray>
    <Order>
      <OrderID>${syntheticOrderId}</OrderID>
      <BuyerTaxIdentifier><Type>CODICE_FISCALE</Type><ID>SYNTHETIC&amp;ID</ID></BuyerTaxIdentifier>
    </Order>
    <Order>
      <OrderID>12-00000-00002</OrderID>
      <BuyerTaxIdentifier><Type>VAT_ID</Type><ID>ALTRO-ORDINE</ID></BuyerTaxIdentifier>
    </Order>
  </OrderArray>
</GetOrdersResponse>`;

export const syntheticStoreLogo = "https://i.ebayimg.com/00/s/MTAwWDEwMA==/z/logo/$_1.png";
export const syntheticItemImage = "https://i.ebayimg.com/images/g/sintetica/s-l500.jpg";
export const syntheticStoreUrl = "https://api.ebay.com/str/bottegaricambi";
export const syntheticStoreXml = `<?xml version="1.0" encoding="UTF-8"?>
<GetStoreResponse xmlns="urn:ebay:apis:eBLBaseComponents"><Ack>Success</Ack><Store>
<Name>Bottega &amp; Ricambi</Name><Description>Ricambi d'epoca</Description>
<URL>${syntheticStoreUrl}</URL>
<Logo><URL>${syntheticStoreLogo}</URL></Logo>
<CustomCategories><CustomCategory><CategoryID>1</CategoryID><Name>Altro</Name></CustomCategory></CustomCategories>
</Store></GetStoreResponse>`;
export const syntheticUserXml = `<?xml version="1.0" encoding="UTF-8"?>
<GetUserResponse xmlns="urn:ebay:apis:eBLBaseComponents"><Ack>Success</Ack><User>
<FeedbackScore>42</FeedbackScore><PositiveFeedbackPercent>100.0</PositiveFeedbackPercent>
<SellerInfo><StoreOwner>false</StoreOwner></SellerInfo></User></GetUserResponse>`;

// Venditore senza negozio eBay: `GetStore` risponde con un rifiuto.
const noStoreXml = `<?xml version="1.0" encoding="UTF-8"?>
<GetStoreResponse xmlns="urn:ebay:apis:eBLBaseComponents"><Ack>Failure</Ack><Errors>
<ErrorCode>13003</ErrorCode><SeverityCode>Error</SeverityCode>
<ErrorClassification>RequestError</ErrorClassification></Errors></GetStoreResponse>`;

/** Profilo degli standard con il livello indicato nel ciclo corrente del programma predefinito. */
export const syntheticStandards = (level: string) => ({
  standardsProfiles: [
    {
      program: "PROGRAM_GLOBAL",
      defaultProgram: false,
      cycle: { cycleType: "CURRENT" },
      standardsLevel: "BELOW_STANDARD",
    },
    {
      program: "PROGRAM_DE",
      defaultProgram: true,
      cycle: { cycleType: "PROJECTED" },
      standardsLevel: "BELOW_STANDARD",
    },
    {
      program: "PROGRAM_DE",
      defaultProgram: true,
      cycle: { cycleType: "CURRENT" },
      standardsLevel: level,
    },
  ],
});

/** Sintesi del feedback con le metriche del ruolo venditore e quelle, diverse, da acquirente. */
export const syntheticFeedback = (percent: number, count: number) => ({
  feedbackRatingSummary: [
    {
      ratingType: "OVERALL_EXPERIENCE",
      ratingSummaryByRatingType: [
        {
          userRoleType: "BUYER",
          feedbackMetrics: [
            { metricName: "POSITIVE_PERCENT_EXCLUDING_NEUTRAL_FEEDBACK", metricValue: 50 },
            { metricName: "COUNT", metricValue: 3 },
          ],
        },
        {
          userRoleType: "SELLER",
          period: { unit: "DAY", value: 365 },
          feedbackMetrics: [
            { metricName: "POSITIVE_PERCENT_EXCLUDING_NEUTRAL_FEEDBACK", metricValue: percent },
            { metricName: "COUNT", metricValue: count },
          ],
        },
      ],
    },
  ],
});

/** Identificativo immutabile dell'acquirente sintetico restituito dalla Order API. */
export const syntheticBuyerUserId = "acquirente-id-sintetico";

/** Risposta GraphQL sintetica con i soli dati. */
export const graphqlData = (data: unknown) => Response.json({ data });

export function syntheticEbay(
  options: {
    username?: string;
    trading?: () => Response;
    store?: () => Response;
    user?: () => Response;
    token?: () => Response;
    orderId?: string;
    lastModifiedDate?: string;
    orders?: unknown[];
    ordersPayload?: unknown;
    userId?: string;
    /** Risposta GraphQL per operazione; senza, quella sintetica predefinita. */
    graphql?: (operation: string, variables: Record<string, unknown>) => Response | undefined;
    /** Impegni d'acquisto restituiti da `SellerItemCommitments`. */
    commitments?: unknown[];
    /** Negozio della Stores API; senza, il venditore non ha un negozio. */
    storeApi?: () => Response;
    /** Profilo degli standard della Analytics API. */
    standards?: () => Response;
    /** Sintesi del feedback della Feedback API. */
    feedback?: () => Response;
  } = {},
) {
  // Ordine di ieri rispetto all'orologio reale: resta nella finestra di conservazione di 30
  // giorni in qualunque giorno girino le prove.
  const created = Date.now() - 86_400_000;
  return vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    if (url.endsWith("/identity/v1/oauth2/token")) {
      if (options.token) return options.token();
      return Response.json({
        access_token: "token-sintetico",
        expires_in: 7200,
        refresh_token: "refresh-sintetico",
        refresh_token_expires_in: 47_304_000,
      });
    }
    if (url.includes("/commerce/identity/v1/user/")) {
      return Response.json({
        userId: options.userId ?? "ebay-user-sintetico",
        username: options.username ?? "venditore",
      });
    }
    if (url.includes("/sell/fulfillment/v1/order")) {
      const payload = (options.ordersPayload
        ?? (options.orders ? { orders: options.orders, total: 0 } : syntheticOrders())) as {
        orders?: Array<{ orderId: string }>;
      };
      // `getOrder` legge il singolo ordine dell'elenco; con `TAX_BREAKDOWN` l'ordine sintetico
      // porta il CF, come eBay soltanto nel dettaglio.
      const single = new URL(url).pathname.split("/sell/fulfillment/v1/order/")[1];
      if (single === undefined) return Response.json(payload);
      const found = payload.orders?.find(({ orderId }) => orderId === decodeURIComponent(single));
      if (!found) return new Response(null, { status: 404 });
      const tax = new URL(url).searchParams.get("fieldGroups") === "TAX_BREAKDOWN";
      return Response.json(
        tax && !options.orders && !options.ordersPayload
          ? {
              ...found,
              buyer: {
                username: "acquirente-sintetico",
                taxIdentifier: { taxpayerId: "SYNTHETIC&ID", taxIdentifierType: "CODICE_FISCALE" },
              },
            }
          : found,
      );
    }
    if (url.includes("/sell/stores/v1/store"))
      return (
        options.storeApi?.() ?? Response.json({ errors: [{ errorId: 225002 }] }, { status: 400 })
      );
    if (url.includes("/sell/analytics/v1/seller_standards_profile"))
      return options.standards?.() ?? Response.json(syntheticStandards("ABOVE_STANDARD"));
    if (url.includes("/commerce/feedback/v1/feedback_rating_summary"))
      return options.feedback?.() ?? Response.json(syntheticFeedback(100, 42));
    if (url.startsWith("https://graphqlapi.")) {
      const { operationName, variables } = JSON.parse(String(init?.body)) as {
        operationName: string;
        variables: Record<string, unknown>;
      };
      const custom = options.graphql?.(operationName, variables);
      if (custom) return custom;
      if (operationName === "OrderBuyers")
        return graphqlData({
          ordersByIds: {
            __typename: "OrdersByIdsSuccess",
            orders: (variables.orderIds as string[]).map((orderId) => ({
              orderId,
              buyer: { userId: syntheticBuyerUserId, username: "acquirente-sintetico" },
            })),
          },
        });
      if (operationName === "SellerItemCommitments")
        return graphqlData({
          itemCommitments: {
            sellerItemCommitments: {
              itemCommitments: options.commitments ?? [],
              pagination: { nextCursor: null },
            },
          },
        });
      if (operationName === "SellerListing")
        return graphqlData({
          sellerListings: {
            __typename: "ListingsSuccess",
            listings: [
              {
                listing: {
                  sellerProduct: {
                    title: "Inserzione sintetica",
                    images: [{ ebayImageUrl: syntheticItemImage, order: 1 }],
                  },
                },
              },
            ],
          },
        });
      return new Response(null, { status: 404 });
    }
    if (url.endsWith("/ws/api.dll")) {
      if (String(init?.body).includes("<ModTimeFrom>")) return new Response(emptyTradingOrders);
      const call = new Headers(init?.headers).get("x-ebay-api-call-name");
      if (call === "GetStore") return options.store?.() ?? new Response(noStoreXml);
      if (call === "GetUser") return options.user?.() ?? new Response(syntheticUserXml);
      return options.trading?.() ?? new Response(syntheticTradingXml);
    }
    return new Response(null, { status: 404 });
  });

  function syntheticOrders() {
    return {
      orders: [
        {
          orderId: options.orderId ?? syntheticOrderId,
          creationDate: new Date(created).toISOString(),
          lastModifiedDate: options.lastModifiedDate ?? new Date(created + 3_600_000).toISOString(),
          pricingSummary: { total: { value: "12.5", currency: "EUR" } },
          buyer: { username: "acquirente-sintetico", taxIdentifier: { value: "NON-ESPORRE" } },
          orderPaymentStatus: "PAID",
          orderFulfillmentStatus: "NOT_STARTED",
          lineItems: [
            {
              lineItemId: "riga-sintetica",
              listingMarketplaceId: "EBAY_IT",
              title: "Articolo sintetico",
              quantity: 2,
              sku: "SKU-SINTETICO",
            },
          ],
        },
      ],
      total: 1,
    };
  }
}

/** Ambiente con la Sandbox eBay accesa: la configurazione distribuita la tipizza spenta. */
export function withSandbox(base: Env): Env {
  return {
    ...base,
    EBAY_SANDBOX_ENABLED: "true",
    EBAY_SANDBOX_CLIENT_ID: "sandbox-client",
    EBAY_SANDBOX_CLIENT_SECRET: "sandbox-secret",
    EBAY_SANDBOX_RUNAME: "sandbox-runame",
  } as unknown as Env;
}
