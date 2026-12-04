import { createHash, sign } from "node:crypto";

import { env } from "cloudflare:workers";
import { expect, it, vi } from "vitest";

import { purgeExpiredRecords } from "../app/domain/maintenance.server";
import { consumeOrderConfirmation } from "../app/domain/order-acquisition.server";
import { setSwitch } from "../app/domain/service-settings.server";
import {
  recoverWebhookIngress,
  resumeStalledReceipts,
} from "../app/domain/webhook-receipts.server";
import { verifyEbayNotification } from "../app/integrations/ebay/notifications.server";
import { sealToken } from "../app/integrations/ebay/seller-credentials.server";
import { receiveWebhook, consumeWebhooks } from "../app/webhooks.server";
import worker from "../workers/app";
import { insertStorePause } from "./fixtures/database-fixtures";
import delivery from "./fixtures/ebay-order-notification.json";
import { fakeQueue, queued } from "./fixtures/queue-fixture";
import { stripeSignature } from "./fixtures/stripe-fixtures";
import { fakeBot } from "./fixtures/telegram-fixtures";
import {
  now,
  grantedAt,
  pair,
  publicKey,
  notification,
  order,
  send,
  environment,
  fetcher,
  ebayRequest,
  receive,
  batch,
  acquire,
  receipt,
  setupScenarios,
} from "./fixtures/webhooks-scenarios";

setupScenarios();

it("verifica direttamente una firma valida e rifiuta header fuori limite", async () => {
  const request = ebayRequest(notification, "direct-validation-key");
  const body = await request.text();
  const signature = request.headers.get("x-ebay-signature")!;
  expect(
    await verifyEbayNotification(
      body,
      signature,
      environment,
      "production",
      fetcher,
      now.getTime(),
    ),
  ).toEqual({ topic: "ORDER_CONFIRMATION", notification: notification.notification });
  expect(send).not.toHaveBeenCalled();
  for (const invalid of ["", "x".repeat(2049)]) {
    await expect(
      verifyEbayNotification(body, invalid, environment, "production", fetcher, now.getTime()),
    ).rejects.toMatchObject({ failure: "header" });
  }
});

it("un negozio occupato restituisce un errore riprovabile al consumer", async () => {
  await env.DB.prepare(
    "INSERT INTO sync_state (store_id, locked_until, updated_at) VALUES ('webhook-store', ?, ?)",
  )
    .bind(new Date(now.getTime() + 60000).toISOString(), grantedAt)
    .run();
  await expect(
    consumeOrderConfirmation(
      environment,
      {
        storeId: "webhook-store",
        grantedAt,
        environment: "production",
        orderId: order.orderId,
        eventAt: now.toISOString(),
      },
      fetcher,
      now,
    ),
  ).rejects.toMatchObject({ failure: "unavailable" });
  expect(fetcher).not.toHaveBeenCalled();
});

it("un consenso revocato durante la lettura non scrive e chiude la ricevuta", async () => {
  await receive(ebayRequest(notification, "revocation-key"));
  const source = vi.fn<typeof fetch>(async () => {
    await env.DB.prepare(
      "DELETE FROM ebay_store_credentials WHERE store_id = 'webhook-store'",
    ).run();
    return Response.json(order);
  });
  const work = batch({ receiptId: (await receipt())!.id });
  await consumeWebhooks(work.value, environment, source, now);
  expect(work.message.ack).toHaveBeenCalledOnce();
  expect(work.message.retry).not.toHaveBeenCalled();
  expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM orders").first<{ n: number }>())?.n).toBe(
    0,
  );
});

it("la conferma usa il marketplace italiano nella lettura fiscale", async () => {
  const source = vi.fn<typeof fetch>(async (input, init) => {
    if (!String(input).includes("/sell/fulfillment/")) return fetcher(input, init);
    return Response.json({
      ...order,
      lineItems: order.lineItems.map((item) => ({ ...item, listingMarketplaceId: "EBAY_IT" })),
    });
  });
  expect(await acquire(source)).toBe("complete");
  const details = source.mock.calls.filter(([url]) => String(url).includes("TAX_BREAKDOWN"));
  expect(details).toHaveLength(1);
  expect(new Headers(details[0]![1]?.headers).get("x-ebay-c-marketplace-id")).toBe("EBAY_IT");
});

it("il challenge Production resta disponibile con sandbox disabilitata", async () => {
  const configured = {
    ...environment,
    EBAY_SANDBOX_ENABLED: "false" as const,
    EBAY_NOTIFICATION_VERIFICATION_TOKEN: "verification-synthetic-token-32-bytes",
  };
  expect(
    (
      await receive(
        new Request("https://test.fiscalbay.it/webhooks/ebay?challenge_code=x"),
        configured,
      )
    )?.status,
  ).toBe(200);
  expect(
    (
      await receive(
        new Request("https://test.fiscalbay.it/webhooks/ebay/sandbox?challenge_code=x"),
        configured,
      )
    )?.status,
  ).toBe(503);
});

it("l'acquisizione puntuale distingue budget, completamento e risposta incoerente", async () => {
  const source = vi.fn<typeof fetch>(fetcher);
  expect(await acquire(source, 0)).toBe("budget");
  expect(source).not.toHaveBeenCalled();
  expect(await acquire(source, 1)).toBe("budget");
  expect(source).toHaveBeenCalledOnce();
  expect(await acquire(source)).toBe("complete");
  await expect(
    acquire(async () => Response.json({ ...order, orderId: "different-order" })),
  ).rejects.toMatchObject({ failure: "invalid_response" });
});

it.each([0, 1, -1])("la finestra dell'ordine esclude la scadenza esatta: %s ms", async (offset) => {
  const source = vi.fn<typeof fetch>(async (input, init) =>
    String(input).includes("/sell/fulfillment/")
      ? Response.json({
          ...order,
          creationDate: new Date(now.getTime() - 30 * 86400000 + offset).toISOString(),
        })
      : fetcher(input, init),
  );
  expect(await acquire(source)).toBe("complete");
  expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM orders").first<{ n: number }>())?.n).toBe(
    offset <= 0 ? 0 : 1,
  );
});

it.each([0, -1])(
  "un token scaduto impedisce l'acquisizione anche al limite: %s ms",
  async (offset) => {
    await env.DB.prepare("UPDATE ebay_store_credentials SET access_expires_at = ?")
      .bind(new Date(now.getTime() + offset).toISOString())
      .run();
    await expect(
      consumeOrderConfirmation(
        environment,
        {
          storeId: "webhook-store",
          grantedAt,
          environment: "production",
          orderId: order.orderId,
          eventAt: now.toISOString(),
        },
        fetcher,
        now,
      ),
    ).rejects.toMatchObject({ failure: "credentials" });
    expect(fetcher).not.toHaveBeenCalled();
  },
);

it("la coda smista richieste di sincronizzazione, compiti, esportazioni e riferimenti dei webhook", async () => {
  const sync = { body: { syncStore: "webhook-store" }, ack: vi.fn(), retry: vi.fn(), attempts: 1 };
  const webhook = { body: { receiptId: "non-valido" }, ack: vi.fn(), retry: vi.fn(), attempts: 1 };
  const task = {
    body: { task: "maintenance", slot: "2026-10-12T00:00:00.000Z" },
    ack: vi.fn(),
    retry: vi.fn(),
    attempts: 1,
  };
  const exportJob = {
    body: { exportJob: crypto.randomUUID() },
    ack: vi.fn(),
    retry: vi.fn(),
    attempts: 1,
  };
  const ebayDeletion = {
    body: { ebayAccountDeletion: crypto.randomUUID() },
    ack: vi.fn(),
    retry: vi.fn(),
    attempts: 1,
  };
  const unknown = { body: { altro: true }, ack: vi.fn(), retry: vi.fn(), attempts: 1 };
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await worker.queue(
      {
        messages: [sync, webhook, task, exportJob, ebayDeletion, unknown],
      } as unknown as MessageBatch<unknown>,
      environment,
    );
    // Un messaggio sconosciuto non passa dai webhook: si riprova fino ai non consegnati.
    expect(unknown.retry).toHaveBeenCalledOnce();
    expect(unknown.ack).not.toHaveBeenCalled();
    // Il riferimento di un webhook, anche malformato, resta al suo consumer.
    expect(
      logged.mock.calls
        .map(([entry]) => JSON.parse(entry))
        .filter((entry) => entry.operation === "queue" && entry.code === "INVALID_REQUEST"),
    ).toHaveLength(1);
  } finally {
    logged.mockRestore();
  }
  // Senza una richiesta in attesa la consegna si chiude senza leggere eBay.
  expect(sync.ack).toHaveBeenCalledOnce();
  expect(sync.retry).not.toHaveBeenCalled();
  expect(webhook.retry).toHaveBeenCalledOnce();
  expect(webhook.ack).not.toHaveBeenCalled();
  // Un compito senza turno aperto si chiude senza lavoro e senza passare dai webhook.
  expect(task.ack).toHaveBeenCalledOnce();
  expect(task.retry).not.toHaveBeenCalled();
  // Un'esportazione senza lavoro registrato si chiude al suo consumer.
  expect(exportJob.ack).toHaveBeenCalledOnce();
  expect(exportJob.retry).not.toHaveBeenCalled();
  // Una cancellazione richiesta da eBay senza richiesta registrata si chiude al suo consumer.
  expect(ebayDeletion.ack).toHaveBeenCalledOnce();
  expect(ebayDeletion.retry).not.toHaveBeenCalled();
});

it("risponde al challenge usando l'endpoint configurato e il token custodito", async () => {
  const request = new Request(
    "https://other.example.invalid/webhooks/ebay?challenge_code=challenge",
  );
  expect((await receive(request))?.status).toBe(503);
  const configured = {
    ...environment,
    EBAY_NOTIFICATION_VERIFICATION_TOKEN: "verification-synthetic-token-32-bytes",
  };
  expect(await (await receive(request, configured))?.json()).toEqual({
    challengeResponse: createHash("sha256")
      .update(
        "challengeverification-synthetic-token-32-byteshttps://test.fiscalbay.it/webhooks/ebay",
      )
      .digest("hex"),
  });
  expect(
    (await receive(new Request("https://test.fiscalbay.it/webhooks/ebay"), configured))?.status,
  ).toBe(400);
});

it("rifiuta corpi oltre limite anche senza Content-Length, UTF-8 invalido e corpo assente", async () => {
  for (const request of [
    new Request("https://test.fiscalbay.it/webhooks/ebay", {
      method: "POST",
      headers: { "content-length": "262145" },
      body: "small",
    }),
    new Request("https://test.fiscalbay.it/webhooks/ebay", {
      method: "POST",
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(262145));
          controller.close();
        },
      }),
    }),
  ])
    expect((await receive(request))?.status).toBe(413);
  expect(
    (
      await receive(
        new Request("https://test.fiscalbay.it/webhooks/ebay", {
          method: "POST",
          body: new Uint8Array([255]),
        }),
      )
    )?.status,
  ).toBe(400);
  expect(
    (await receive(new Request("https://test.fiscalbay.it/webhooks/ebay", { method: "POST" })))
      ?.status,
  ).toBe(400);
  expect(fetcher).not.toHaveBeenCalled();
  expect(await receipt()).toBeNull();
});

it("verifica il corpo grezzo, deduplica e accoda soltanto il riferimento", async () => {
  expect((await receive())?.status).toBe(204);
  const row = await receipt();
  expect(row?.queued_at).toBe(now.toISOString());
  expect(send).toHaveBeenCalledExactlyOnceWith({ receiptId: row?.id });
  expect((await receive())?.status).toBe(204);
  expect(send).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls.filter(([url]) => String(url).includes("/public_key/"))).toHaveLength(
    1,
  );
  // I 412 di firma alterata, header invalido e schema sono in `webhook-events.spec.ts`.
  expect(
    (
      await receive(
        ebayRequest({
          ...notification,
          notification: {
            ...notification.notification,
            data: { ...notification.notification.data, order: { orderId: "different-order" } },
          },
        }),
      )
    )?.status,
  ).toBe(409);
});

it("con chiamate eBay, invii Telegram e acquisti spenti l'ingresso riceve e accoda gli eventi", async () => {
  for (const name of ["ebay_calls", "telegram_sends", "purchases_open"] as const)
    await setSwitch(env.DB, name, false, now);
  // La chiave pubblica della firma non è una chiamata dei negozi: resta disponibile.
  expect((await receive())?.status).toBe(204);
  expect(send).toHaveBeenCalledExactlyOnceWith({ receiptId: (await receipt())?.id });
});

it("rifiuta firma, schema, ambiente e data non validi e ignora venditori senza negozio, senza claim", async () => {
  const missing = new Request("https://test.fiscalbay.it/webhooks/ebay", {
    method: "POST",
    body: "{}",
  });
  expect((await receive(missing))?.status).toBe(412);
  for (const [payload, status] of [
    [
      {
        ...notification,
        notification: { ...notification.notification, eventDate: "2026-10-01T12:00:00.000Z" },
      },
      204,
    ],
    [
      {
        ...notification,
        notification: { ...notification.notification, eventDate: "2026-10-12T12:00:00.000Z" },
      },
      400,
    ],
    [
      {
        ...notification,
        notification: {
          ...notification.notification,
          data: { ...notification.notification.data, user: { userId: "other-seller" } },
        },
      },
      204,
    ],
  ] as const)
    expect((await receive(ebayRequest(payload)))?.status).toBe(status);
  const sandbox = ebayRequest();
  expect(
    (await receive(new Request("https://test.fiscalbay.it/webhooks/ebay/sandbox", sandbox)))
      ?.status,
  ).toBe(412);
  expect(await receipt()).toBeNull();
});

it("accoda le ricevute nella coda degli ingressi, separata dalle letture", async () => {
  const ingress = vi.fn<Queue["send"]>().mockResolvedValue(queued);
  const work = vi.fn<Queue["send"]>().mockResolvedValue(queued);
  const separate = {
    ...environment,
    WORK_QUEUE: fakeQueue({ send: work }),
    INGRESS_QUEUE: fakeQueue({ send: ingress }),
  };
  expect((await receive(undefined, separate))?.status).toBe(204);
  expect(ingress).toHaveBeenCalledWith({ receiptId: (await receipt())?.id });
  expect(work).not.toHaveBeenCalled();
});

it("riprende un claim se Queue fallisce, anche senza altre consegne del provider", async () => {
  send.mockRejectedValueOnce(new Error("queue_unavailable"));
  expect((await receive())?.status).toBe(503);
  const row = await receipt();
  expect(row?.queued_at).toBeNull();
  await recoverWebhookIngress(environment, now);
  expect(send).toHaveBeenLastCalledWith({ receiptId: row?.id });
  expect((await receipt())?.queued_at).toBe(now.toISOString());
  await recoverWebhookIngress(environment, now);
  expect(send).toHaveBeenCalledTimes(2);

  // Un messaggio accettato e poi perso (scaduto o nella DLQ) si riaccoda dopo due ore, finché
  // la ricevuta è valida e nessun consumer la tiene; una ricevuta scaduta non si riaccoda.
  const day = 86_400_000;
  const lost = 2 * 60 * 60_000;
  await env.DB.prepare("UPDATE webhook_receipts SET locked_until = ?")
    .bind(new Date(now.getTime() + lost + 60_000).toISOString())
    .run();
  await recoverWebhookIngress(environment, new Date(now.getTime() + lost));
  expect(send).toHaveBeenCalledTimes(2);
  await env.DB.prepare("UPDATE webhook_receipts SET locked_until = NULL").run();
  await recoverWebhookIngress(environment, new Date(now.getTime() + lost - 1));
  expect(send).toHaveBeenCalledTimes(2);
  await recoverWebhookIngress(environment, new Date(now.getTime() + lost));
  expect(send).toHaveBeenCalledTimes(3);
  await recoverWebhookIngress(environment, new Date(now.getTime() + 8 * day));
  expect(send).toHaveBeenCalledTimes(3);
});

it("la ripresa manuale riaccoda al massimo 25 ricevute ferme del solo provider richiesto", async () => {
  const at = now.toISOString();
  const old = new Date(now.getTime() - 3_600_000).toISOString();
  const future = new Date(now.getTime() + 86_400_000).toISOString();
  const pending = Array.from({ length: 27 }, (_, index) => `resume-${index}`);
  const rows = [
    ...pending.map((id) => [id, "ebay", old, future, null, null, null]),
    ["other-provider", "stripe", old, future, null, null, null],
    ["expired", "ebay", old, at, null, null, null],
    ["completed", "ebay", old, future, null, at, null],
    ["locked", "ebay", old, future, null, null, future],
    ["recent-event", "ebay", at, future, null, null, null],
    ["recent-queue", "ebay", old, future, at, null, null],
  ];
  await env.DB.batch(
    rows.map(([id, provider, event, expiry, queued, completed, locked]) =>
      env.DB.prepare(`INSERT INTO webhook_receipts
        (id, provider, environment, provider_id, topic, object_id,
          event_at, expires_at, queued_at, completed_at, locked_until)
        VALUES (?1, ?2, 'production', ?1, 'notification', 'order', ?3, ?4, ?5, ?6, ?7)`).bind(
        id,
        provider,
        event,
        expiry,
        queued,
        completed,
        locked,
      ),
    ),
  );
  expect(await resumeStalledReceipts(environment, "ebay", now)).toBe(25);
  expect(send).toHaveBeenCalledTimes(25);
  expect(await resumeStalledReceipts(environment, "ebay", now)).toBe(2);
  expect(await resumeStalledReceipts(environment, "ebay", now)).toBe(0);
  expect(send).toHaveBeenCalledTimes(27);
  expect(send.mock.calls).toEqual(
    expect.arrayContaining(pending.map((receiptId) => [{ receiptId }])),
  );
  const { results } = await env.DB.prepare(
    "SELECT id FROM webhook_receipts WHERE queued_at = ? ORDER BY id",
  )
    .bind(at)
    .all<{ id: string }>();
  expect(results.map(({ id }) => id)).toEqual([...pending, "recent-queue"].toSorted());
});

it("il consumer importa solo l'ordine del negozio verificato e non ripete gli effetti", async () => {
  await receive();
  const work = batch({ receiptId: (await receipt())!.id });
  await consumeWebhooks(work.value, environment, fetcher, now);
  expect(work.message.ack).toHaveBeenCalledTimes(1);
  expect(work.message.retry).not.toHaveBeenCalled();
  expect((await receipt())?.completed_at).toBe(now.toISOString());
  const result = await env.DB.prepare("SELECT store_id, ebay_order_id FROM orders").all();
  expect(result.results).toEqual([{ store_id: "webhook-store", ebay_order_id: order.orderId }]);
  const calls = fetcher.mock.calls.length;
  await consumeWebhooks(work.value, environment, fetcher, now);
  expect(fetcher).toHaveBeenCalledTimes(calls);
  expect(work.message.ack).toHaveBeenCalledTimes(2);
});

it("la conferma eBay notifica subito su Telegram il nuovo ordine, senza attendere il cron", async () => {
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt",
        "updatedAt") VALUES ('webhook-user', 'Nome', 'webhook@example.invalid', 1, ?1, ?1)`).bind(
      grantedAt,
    ),
    env.DB.prepare(`INSERT INTO workspace_members (workspace_id, user_id, role)
      VALUES ('webhook-workspace', 'webhook-user', 'owner')`),
    env.DB.prepare(`INSERT INTO workspace_entitlements (id, workspace_id, source, starts_at, ends_at)
      VALUES ('webhook-premium', 'webhook-workspace', 'admin', ?, '2026-12-31T00:00:00.000Z')`).bind(
      grantedAt,
    ),
    env.DB.prepare(`INSERT INTO telegram_links (workspace_id, id, chat_id, language, linked_at)
      VALUES ('webhook-workspace', 'webhook-link', '601', 'it', ?)`).bind(grantedAt),
    env.DB.prepare(`INSERT INTO telegram_preferences (workspace_id, filter, updated_at)
      VALUES ('webhook-workspace', 'all', ?)`).bind(grantedAt),
    env.DB.prepare(`INSERT INTO sync_state (store_id, history_from, history_until, updated_at)
      VALUES ('webhook-store', ?1, ?1, ?1)`).bind(grantedAt),
  ]);
  const api = fakeBot();
  const providers: typeof fetch = (input, init) =>
    String(input).startsWith("https://api.telegram.org/")
      ? api.fetcher(input, init)
      : fetcher(input, init);
  await receive();
  const work = batch({ receiptId: (await receipt())!.id });
  await consumeWebhooks(work.value, environment, providers, now);
  expect(work.message.ack).toHaveBeenCalledOnce();
  expect(api.texts().map((call) => String(call.params.text))).toEqual([
    expect.stringContaining(order.orderId),
  ]);
});

it.each(["pause", "disconnect", "reconnect", "erase", "expired"])(
  "il consumer rivalida %s prima di leggere eBay",
  async (change) => {
    await receive();
    const row = (await receipt())!;
    if (change === "pause")
      await insertStorePause({ storeId: "webhook-store", pausedAt: now.toISOString() }).run();
    if (change === "disconnect") await env.DB.prepare("DELETE FROM ebay_store_credentials").run();
    if (change === "reconnect")
      await env.DB.prepare("UPDATE ebay_store_credentials SET granted_at = ?")
        .bind(now.toISOString())
        .run();
    if (change === "erase")
      await env.DB.prepare("UPDATE ebay_stores SET data_deleted_at = ?")
        .bind(now.toISOString())
        .run();
    if (change === "expired")
      await env.DB.prepare("UPDATE webhook_receipts SET expires_at = ?")
        .bind(now.toISOString())
        .run();
    fetcher.mockClear();
    const work = batch({ receiptId: row.id });
    await consumeWebhooks(work.value, environment, fetcher, now);
    expect(fetcher).not.toHaveBeenCalled();
    expect(work.message.ack).toHaveBeenCalledOnce();
    expect(work.message.retry).not.toHaveBeenCalled();
  },
);

it("rispetta lease, retry del provider e riprende dopo un'interruzione", async () => {
  await receive();
  const row = (await receipt())!;
  await env.DB.prepare("UPDATE webhook_receipts SET lease = 'previous', locked_until = ?")
    .bind(new Date(now.getTime() + 60000).toISOString())
    .run();
  const work = batch({ receiptId: row.id });
  await consumeWebhooks(work.value, environment, fetcher, now);
  expect(work.message.retry).toHaveBeenCalledWith({ delaySeconds: 60 });
  expect(work.message.ack).not.toHaveBeenCalled();
  const limited = vi.fn<typeof fetch>(
    async () => new Response(null, { status: 429, headers: { "retry-after": "120" } }),
  );
  await consumeWebhooks(work.value, environment, limited, new Date(now.getTime() + 60001));
  expect(work.message.retry).toHaveBeenLastCalledWith({ delaySeconds: 120 });
  expect((await receipt())?.lease).toBeNull();
  // Una consegna anticipata rispetta l'attesa chiesta da eBay senza chiamarlo.
  fetcher.mockClear();
  await consumeWebhooks(work.value, environment, fetcher, new Date(now.getTime() + 120000));
  expect(fetcher).not.toHaveBeenCalled();
  expect(work.message.retry).toHaveBeenLastCalledWith({ delaySeconds: 61 });
  await consumeWebhooks(work.value, environment, fetcher, new Date(now.getTime() + 180001));
  expect(work.message.ack).toHaveBeenCalledOnce();
});

it("consegne concorrenti non producono due effetti e messaggi invalidi vanno in retry", async () => {
  await receive();
  const id = (await receipt())!.id;
  const first = batch({ receiptId: id });
  const second = batch({ receiptId: id });
  await Promise.all([
    consumeWebhooks(first.value, environment, fetcher, now),
    consumeWebhooks(second.value, environment, fetcher, now),
  ]);
  expect(
    first.message.ack.mock.calls.length + second.message.ack.mock.calls.length,
  ).toBeGreaterThanOrEqual(1);
  expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM orders").first<{ n: number }>())?.n).toBe(
    1,
  );
  // Una sola consegna prende la ricevuta: restano le due letture Fulfillment di una sola
  // acquisizione, come con un consumer unico.
  expect(
    fetcher.mock.calls.filter(([url]) => String(url).includes("/sell/fulfillment/")),
  ).toHaveLength(2);
  const invalid = batch({ payload: "untrusted" });
  await consumeWebhooks(invalid.value, environment, fetcher, now);
  expect(invalid.message.retry).toHaveBeenCalledWith({ delaySeconds: 30 });
});

it("prende in carico Stripe con firma valida e rilegge l'oggetto prima degli effetti", async () => {
  const event = {
    id: "evt_synthetic",
    type: "checkout.session.completed",
    created: now.getTime() / 1000,
    livemode: false,
    data: { object: { id: "cs_synthetic" } },
  };
  const body = JSON.stringify(event);
  const header = await stripeSignature(body);
  const request = () =>
    new Request("https://test.fiscalbay.it/webhooks/stripe", {
      method: "POST",
      headers: { "stripe-signature": header },
      body,
    });
  expect((await receive(request()))?.status).toBe(204);
  expect((await receive(request()))?.status).toBe(204);
  expect(send).toHaveBeenCalledTimes(1);
  expect(
    await env.DB.prepare("SELECT topic, object_id, environment FROM webhook_receipts").all(),
  ).toMatchObject({
    results: [
      { topic: "checkout.session.completed", object_id: "cs_synthetic", environment: "test" },
    ],
  });
  // Il payload non è usato: la sessione riletta da Stripe è un pagamento, senza abbonamento.
  const stripe = vi.fn<typeof fetch>(async () =>
    Response.json({ id: "cs_synthetic", object: "checkout.session", mode: "payment" }),
  );
  const work = batch({ receiptId: (await receipt())!.id });
  await consumeWebhooks(work.value, environment, stripe, now);
  expect(work.message.ack).toHaveBeenCalledOnce();
  expect(stripe).toHaveBeenCalledOnce();
  expect(new URL(String(stripe.mock.calls[0]![0])).pathname).toBe(
    "/v1/checkout/sessions/cs_synthetic",
  );
  expect((await receipt())?.completed_at).toBe(now.toISOString());
  expect(
    (await receive(request(), { ...environment, STRIPE_WEBHOOK_SECRET: undefined } as Env))?.status,
  ).toBe(503);
  expect(
    (await receive(request(), { ...environment, APP_ORIGIN: "https://fiscalbay.it" }))?.status,
  ).toBe(400);
});

it("la retention è effettiva anche se la pulizia non è partita", async () => {
  await receive();
  const row = (await receipt())!;
  const after = new Date(now.getTime() + 7 * 86400000);
  const work = batch({ receiptId: row.id });
  fetcher.mockClear();
  await consumeWebhooks(work.value, environment, fetcher, after);
  expect(work.message.ack).toHaveBeenCalledOnce();
  expect(fetcher).not.toHaveBeenCalled();
  await recoverWebhookIngress(environment, after);
  await purgeExpiredRecords(env.DB, after);
  expect(await receipt()).toBeNull();
});

it.each(["scadenza", "cancellazione"])(
  "una ricevuta pendente non rilegge eBay dopo %s dell'ordine",
  async (mode) => {
    await acquire(fetcher);
    await receive();
    const row = (await receipt())!;
    if (mode === "scadenza") {
      await env.DB.prepare("UPDATE orders SET retention_until = ?1, purge_after = ?1")
        .bind(now.toISOString())
        .run();
    } else await env.DB.prepare("DELETE FROM orders").run();
    const work = batch({ receiptId: row.id });
    fetcher.mockClear();
    await consumeWebhooks(work.value, environment, fetcher, now);
    expect(work.message.ack).toHaveBeenCalledOnce();
    expect(fetcher).not.toHaveBeenCalled();
  },
);

it("limita i recuperi delle chiavi pubbliche e non accetta una chiave non verificabile", async () => {
  const failed = vi.fn<typeof fetch>(async () => new Response(null, { status: 503 }));
  for (let i = 0; i < 10; i++)
    await receiveWebhook(
      ebayRequest(notification, `failed-${i}`),
      environment,
      failed,
      new Date(now.getTime() + 60000),
    );
  expect(failed.mock.calls.length).toBe(10);
  expect(
    (
      await receiveWebhook(
        ebayRequest(notification, "excess"),
        environment,
        failed,
        new Date(now.getTime() + 60000),
      )
    )?.status,
  ).toBe(429);
  const request = ebayRequest();
  await expect(
    verifyEbayNotification(
      (await request.text()) + " ",
      request.headers.get("x-ebay-signature")!,
      environment,
      "production",
      fetcher,
      now.getTime(),
    ),
  ).rejects.toMatchObject({ failure: "signature" });
});

it("accetta un corpo al limite, legge più chunk senza alterare byte e rifiuta l'algoritmo errato", async () => {
  const base = JSON.stringify(notification);
  const body = base + " ".repeat(262144 - new TextEncoder().encode(base).length);
  const signature = btoa(
    JSON.stringify({
      kid: "synthetic-key",
      alg: "ECDSA",
      digest: "SHA256",
      signature: sign("sha256", Buffer.from(body), pair.privateKey).toString("base64"),
    }),
  );
  const bytes = new TextEncoder().encode(body);
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.slice(0, 20));
      controller.enqueue(bytes.slice(20));
      controller.close();
    },
  });
  expect(
    (
      await receive(
        new Request("https://test.fiscalbay.it/webhooks/ebay", {
          method: "POST",
          headers: { "x-ebay-signature": signature, "content-length": "262144" },
          body: stream,
        }),
      )
    )?.status,
  ).toBe(204);
  const wrong = ebayRequest();
  const header = JSON.parse(atob(wrong.headers.get("x-ebay-signature")!));
  wrong.headers.set("x-ebay-signature", btoa(JSON.stringify({ ...header, digest: "SHA1" })));
  expect((await receive(wrong))?.status).toBe(412);
});

it("rifiuta eventi scaduti e riprende un negozio occupato senza avanzare il watermark", async () => {
  await env.DB.prepare(
    "UPDATE ebay_store_credentials SET granted_at = '2026-09-01T12:00:00.000Z'",
  ).run();
  const old = {
    ...notification,
    notification: {
      ...notification.notification,
      eventDate: new Date(now.getTime() - 7 * 86400000).toISOString(),
    },
  };
  expect((await receive(ebayRequest(old)))?.status).toBe(400);
  await env.DB.prepare("UPDATE ebay_store_credentials SET granted_at = ?").bind(grantedAt).run();
  await receive();
  await env.DB.prepare(
    "INSERT INTO sync_state (store_id, cursor, locked_until, updated_at) VALUES ('webhook-store', ?, ?, ?)",
  )
    .bind(grantedAt, new Date(now.getTime() + 60000).toISOString(), grantedAt)
    .run();
  const work = batch({ receiptId: (await receipt())!.id }, 3);
  fetcher.mockClear();
  await consumeWebhooks(work.value, environment, fetcher, now);
  expect(work.message.retry).toHaveBeenCalledWith({ delaySeconds: 120 });
  expect(fetcher).not.toHaveBeenCalled();
  await consumeWebhooks(work.value, environment, fetcher, new Date(now.getTime() + 60000));
  expect(work.message.ack).toHaveBeenCalledOnce();
  expect(
    (
      await env.DB.prepare("SELECT cursor FROM sync_state WHERE store_id = 'webhook-store'").first<{
        cursor: string;
      }>()
    )?.cursor,
  ).toBe(grantedAt);
});

it.each([0, 1])(
  "un ordine fuori retention da %s ms non viene ricreato e un ID diverso non viene importato",
  async (elapsed) => {
    await receive();
    const row = (await receipt())!;
    const work = batch({ receiptId: row.id });
    const ancient = vi.fn<typeof fetch>(async () =>
      Response.json({
        ...order,
        creationDate: new Date(now.getTime() - 30 * 86_400_000 - elapsed).toISOString(),
      }),
    );
    await consumeWebhooks(work.value, environment, ancient, now);
    expect(work.message.ack).toHaveBeenCalledOnce();
    expect(
      (await env.DB.prepare("SELECT COUNT(*) AS n FROM orders").first<{ n: number }>())?.n,
    ).toBe(0);
    await env.DB.prepare("UPDATE webhook_receipts SET completed_at = NULL").run();
    const mismatch = vi.fn<typeof fetch>(async () =>
      Response.json({ ...order, orderId: "different-order" }),
    );
    const wrong = batch({ receiptId: row.id });
    await consumeWebhooks(wrong.value, environment, mismatch, now);
    expect(wrong.message.ack).not.toHaveBeenCalled();
    expect(wrong.message.retry).toHaveBeenCalledWith({ delaySeconds: 30 });
  },
);

it("la conferma aggiorna un ordine con retention esplicita oltre i trenta giorni", async () => {
  expect(await acquire(fetcher)).toBe("complete");
  await env.DB.prepare("UPDATE orders SET retention_until = ?1, purge_after = ?1")
    .bind("2027-10-11T12:00:00.000Z")
    .run();
  const later = new Date("2026-11-12T12:00:00.000Z");
  await env.DB.prepare("UPDATE ebay_store_credentials SET access_expires_at = ?")
    .bind("2027-10-11T12:00:00.000Z")
    .run();
  vi.setSystemTime(later);
  const updated = vi.fn<typeof fetch>(async () =>
    Response.json({
      ...order,
      lastModifiedDate: later.toISOString(),
      orderPaymentStatus: "FULLY_REFUNDED",
    }),
  );
  await consumeOrderConfirmation(
    environment,
    {
      storeId: "webhook-store",
      grantedAt,
      environment: "production",
      orderId: order.orderId,
      eventAt: later.toISOString(),
    },
    updated,
    later,
  );
  expect(await env.DB.prepare("SELECT payment_status FROM orders").first()).toEqual({
    payment_status: "FULLY_REFUNDED",
  });
});

it("il challenge controlla dimensione, configurazione e metodi anche con Stripe", async () => {
  const configured = {
    ...environment,
    EBAY_NOTIFICATION_VERIFICATION_TOKEN: "verification-synthetic-token-32-bytes",
  };
  expect(
    (
      await receive(
        new Request("https://test.fiscalbay.it/webhooks/ebay?challenge_code=" + "a".repeat(256)),
        configured,
      )
    )?.status,
  ).toBe(200);
  expect(
    (
      await receive(
        new Request("https://test.fiscalbay.it/webhooks/ebay?challenge_code=" + "a".repeat(257)),
        configured,
      )
    )?.status,
  ).toBe(400);
  expect(
    (
      await receive(
        new Request("https://test.fiscalbay.it/webhooks/ebay/sandbox?challenge_code=a"),
        configured,
      )
    )?.status,
  ).toBe(503);
  expect(
    (
      await receive(new Request("https://test.fiscalbay.it/webhooks/ebay?challenge_code=a"), {
        ...configured,
        EBAY_NOTIFICATION_VERIFICATION_TOKEN: "invalid",
      })
    )?.status,
  ).toBe(503);
  const stripeGet = await receive(
    new Request("https://test.fiscalbay.it/webhooks/stripe?challenge_code=a"),
    configured,
  );
  expect(stripeGet?.status).toBe(405);
  expect(stripeGet?.headers.get("allow")).toBe("POST");
  expect((await receive(ebayRequest(), configured))?.status).toBe(204);
});

it("la dimensione dell'header viene controllata prima di recuperare la chiave", async () => {
  const request = ebayRequest();
  const header = JSON.parse(atob(request.headers.get("x-ebay-signature")!));
  let padding = 0;
  let encoded = "";
  while (encoded.length < 2048)
    encoded = btoa(JSON.stringify({ ...header, padding: "a".repeat(padding++) }));
  expect(encoded.length).toBe(2048);
  request.headers.set("x-ebay-signature", encoded);
  expect((await receive(request))?.status).toBe(204);
  const oversized = ebayRequest();
  oversized.headers.set(
    "x-ebay-signature",
    btoa(JSON.stringify({ ...header, padding: "a".repeat(padding + 8) })),
  );
  fetcher.mockClear();
  expect((await receive(oversized))?.status).toBe(412);
  expect(fetcher).not.toHaveBeenCalled();
});

it("un ID non può cambiare negozio, consenso, tipo o data della ricevuta", async () => {
  await receive();
  expect(
    await env.DB.prepare(
      "SELECT provider, environment, topic, object_id, store_id, consent_granted_at, event_at FROM webhook_receipts",
    ).first(),
  ).toEqual({
    provider: "ebay",
    environment: "production",
    topic: "ORDER_CONFIRMATION",
    object_id: order.orderId,
    store_id: "webhook-store",
    consent_granted_at: grantedAt,
    event_at: now.toISOString(),
  });
  await env.DB.prepare("UPDATE webhook_receipts SET topic = 'different'").run();
  expect((await receive())?.status).toBe(409);
  await env.DB.prepare("UPDATE webhook_receipts SET topic = 'ORDER_CONFIRMATION'").run();
  const changed = {
    ...notification,
    notification: {
      ...notification.notification,
      eventDate: new Date(now.getTime() + 60000).toISOString(),
    },
  };
  expect((await receive(ebayRequest(changed)))?.status).toBe(409);
  await env.DB.prepare(
    "UPDATE ebay_store_credentials SET granted_at = '2026-10-11T11:00:00.000Z'",
  ).run();
  expect((await receive())?.status).toBe(409);
  await env.DB.prepare("UPDATE ebay_store_credentials SET granted_at = ?").bind(grantedAt).run();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO ebay_stores (id, workspace_id, ebay_user_id, ebay_account_id, linked_at) VALUES ('other-store', 'webhook-workspace', 'other-seller', 'other-seller', ?)",
    ).bind(grantedAt),
    env.DB.prepare(
      "INSERT INTO ebay_store_credentials (store_id, access_token, access_expires_at, refresh_token, refresh_expires_at, granted_at, refreshed_at, rejected_at, reconnect_notice_at) SELECT 'other-store', access_token, access_expires_at, refresh_token, refresh_expires_at, granted_at, refreshed_at, rejected_at, reconnect_notice_at FROM ebay_store_credentials WHERE store_id = 'webhook-store'",
    ),
  ]);
  expect(
    (
      await receive(
        ebayRequest({
          ...notification,
          notification: {
            ...notification.notification,
            data: { ...notification.notification.data, user: { userId: "other-seller" } },
          },
        }),
      )
    )?.status,
  ).toBe(409);
});

it("consenso e tolleranza di orologio includono esattamente il confine previsto", async () => {
  await env.DB.prepare("UPDATE ebay_store_credentials SET granted_at = ?")
    .bind(now.toISOString())
    .run();
  expect((await receive())?.status).toBe(204);
  await env.DB.prepare("DELETE FROM webhook_receipts").run();
  expect(
    (
      await receive(
        ebayRequest({
          ...notification,
          notification: {
            ...notification.notification,
            eventDate: new Date(now.getTime() + 300000).toISOString(),
          },
        }),
      )
    )?.status,
  ).toBe(204);
});

it("mantiene la lease durante la lettura e registra soltanto errori tecnici minimizzati", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const invalid = ebayRequest();
    invalid.headers.set("x-ebay-signature", "invalid");
    await receive(invalid);
    expect(logged).not.toHaveBeenCalled();
    send.mockRejectedValueOnce(new Error("sensitive_unprinted_payload"));
    await receive();
    expect(JSON.parse(logged.mock.calls[0]![0])).toMatchObject({
      operation: "webhook_ingress",
      event: "application_error",
    });
    await recoverWebhookIngress(environment, now);
    const id = (await receipt())!.id;
    let release!: () => void;
    let started!: () => void;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reading = new Promise<void>((resolve) => {
      started = resolve;
    });
    const slow = vi.fn<typeof fetch>(async (input, init) => {
      started();
      await waiting;
      return fetcher(input, init);
    });
    const work = batch({ receiptId: id });
    const consuming = consumeWebhooks(work.value, environment, slow, now);
    await Promise.race([
      reading,
      consuming.then(() => {
        throw new Error("lettura attesa non avviata");
      }),
    ]);
    try {
      expect(
        (
          await env.DB.prepare("SELECT locked_until FROM webhook_receipts").first<{
            locked_until: string;
          }>()
        )?.locked_until,
      ).toBe(new Date(now.getTime() + 15 * 60000).toISOString());
      const duplicate = batch({ receiptId: id });
      await consumeWebhooks(duplicate.value, environment, fetcher, now);
      expect(duplicate.message.retry).toHaveBeenCalledWith({ delaySeconds: 60 });
    } finally {
      release();
      await consuming;
    }
    const bad = batch({ invalid: true }, 3);
    await consumeWebhooks(bad.value, environment, fetcher, now);
    expect(bad.message.retry).toHaveBeenCalledWith({ delaySeconds: 120 });
    expect(JSON.parse(logged.mock.calls.at(-1)![0])).toMatchObject({
      operation: "webhook_consumer",
      event: "application_error",
    });
    expect(JSON.stringify(logged.mock.calls)).not.toContain("sensitive_unprinted_payload");
  } finally {
    logged.mockRestore();
  }
});

it("separa le ricevute Stripe live e test e non interroga il dominio eBay per Stripe", async () => {
  for (const live of [false, true]) {
    const body = JSON.stringify({
      id: `evt_${live}`,
      type: "checkout.session.completed",
      created: now.getTime() / 1000,
      livemode: live,
      data: { object: { id: "cs_synthetic" } },
    });
    const signature = await stripeSignature(body);
    const request = new Request("https://test.fiscalbay.it/webhooks/stripe", {
      method: "POST",
      headers: { "stripe-signature": signature },
      body,
    });
    expect(
      (
        await receive(request, {
          ...environment,
          APP_ORIGIN: live ? "https://fiscalbay.it" : "https://test.fiscalbay.it",
        })
      )?.status,
    ).toBe(204);
    const row = await env.DB.prepare(
      "SELECT id, environment FROM webhook_receipts WHERE provider_id = ?",
    )
      .bind(`evt_${live}`)
      .first<{ id: string; environment: string }>();
    expect(row?.environment).toBe(live ? "live" : "test");
    const queries = vi.spyOn(env.DB, "prepare");
    try {
      await consumeWebhooks(batch({ receiptId: row!.id }).value, environment, fetcher, now);
      expect(queries.mock.calls.some(([query]) => query.includes("ebay_store"))).toBe(false);
    } finally {
      queries.mockRestore();
    }
  }
  expect(
    (
      await receive(
        new Request("https://test.fiscalbay.it/webhooks/stripe", { method: "POST", body: "{}" }),
      )
    )?.status,
  ).toBe(412);
});

it("le chiavi scadono all'ora esatta e i recuperi usano credenziali e corpo OAuth applicativi", async () => {
  const request = ebayRequest(notification, "expiry-key");
  const body = await request.text();
  const signature = request.headers.get("x-ebay-signature")!;
  const at = now.getTime() + 5 * 3600000;
  await verifyEbayNotification(body, signature, environment, "production", fetcher, at);
  await verifyEbayNotification(body, signature, environment, "production", fetcher, at + 3599999);
  expect(fetcher.mock.calls.filter(([url]) => String(url).includes("/public_key/"))).toHaveLength(
    1,
  );
  await verifyEbayNotification(body, signature, environment, "production", fetcher, at + 3600000);
  expect(fetcher.mock.calls.filter(([url]) => String(url).includes("/public_key/"))).toHaveLength(
    2,
  );
  const lower = btoa(JSON.stringify({ ...JSON.parse(atob(signature)), alg: "ecdsa" }));
  await expect(
    verifyEbayNotification(body, lower, environment, "production", fetcher, at + 3600001),
  ).resolves.toMatchObject({
    notification: { notificationId: notification.notification.notificationId },
  });
});

it("il recupero delle chiavi limita anche i byte delle risposte del provider", async () => {
  const at = now.getTime() + 10 * 3600000;
  for (const tokenOversize of [true, false]) {
    const request = ebayRequest(notification, `size-key-${tokenOversize}`);
    const oversized = vi.fn<typeof fetch>(async (input) =>
      String(input).endsWith("/oauth2/token")
        ? Response.json({ access_token: "token", extra: "x".repeat(tokenOversize ? 16384 : 0) })
        : Response.json({ key: publicKey, extra: "x".repeat(8192) }),
    );
    await expect(
      verifyEbayNotification(
        await request.text(),
        request.headers.get("x-ebay-signature")!,
        environment,
        "production",
        oversized,
        at,
      ),
    ).rejects.toMatchObject({ failure: "invalid_response" });
    expect(oversized).toHaveBeenCalledTimes(tokenOversize ? 1 : 2);
  }
});

it("la cache delle chiavi conserva cento elementi ed elimina il più vecchio", async () => {
  const at = now.getTime() + 15 * 3600000;
  const headers: string[] = [];
  const body = JSON.stringify(notification);
  for (let i = 0; i < 100; i++) {
    const request = ebayRequest(notification, `capacity-${i}`);
    headers.push(request.headers.get("x-ebay-signature")!);
    await verifyEbayNotification(
      body,
      headers[i]!,
      environment,
      "production",
      fetcher,
      at + Math.floor(i / 10) * 60000,
    );
  }
  fetcher.mockClear();
  await verifyEbayNotification(
    body,
    headers[0]!,
    environment,
    "production",
    fetcher,
    at + 10 * 60000,
  );
  expect(fetcher).not.toHaveBeenCalled();
  const extra = ebayRequest(notification, "capacity-extra");
  await verifyEbayNotification(
    body,
    extra.headers.get("x-ebay-signature")!,
    environment,
    "production",
    fetcher,
    at + 10 * 60000,
  );
  fetcher.mockClear();
  await verifyEbayNotification(
    body,
    headers[0]!,
    environment,
    "production",
    fetcher,
    at + 10 * 60000,
  );
  // La chiave 0 è stata espulsa e viene riletta (il token dell'applicazione resta in cache).
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("i token challenge rispettano alfabeto e limiti del contratto eBay", async () => {
  const request = () => new Request("https://test.fiscalbay.it/webhooks/ebay?challenge_code=a");
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
  for (const token of [alphabet.slice(0, 32), (alphabet + alphabet).slice(0, 80)])
    expect(
      (await receive(request(), { ...environment, EBAY_NOTIFICATION_VERIFICATION_TOKEN: token }))
        ?.status,
    ).toBe(200);
  for (const token of [
    "a".repeat(31),
    "a".repeat(81),
    "!" + "a".repeat(32),
    "a".repeat(32) + "!",
    "ä".repeat(32),
  ])
    expect(
      (await receive(request(), { ...environment, EBAY_NOTIFICATION_VERIFICATION_TOKEN: token }))
        ?.status,
    ).toBe(503);
  for (let code = 32; code < 127; code++) {
    const character = String.fromCharCode(code);
    if (alphabet.includes(character)) continue;
    expect(
      (
        await receive(request(), {
          ...environment,
          EBAY_NOTIFICATION_VERIFICATION_TOKEN: "a".repeat(31) + character,
        })
      )?.status,
    ).toBe(503);
  }
});

it("una ricevuta conserva il retry anche se il rilascio della lease fallisce", async () => {
  await receive();
  const row = (await receipt())!;
  const original = env.DB.prepare.bind(env.DB);
  const failing = vi
    .spyOn(env.DB, "prepare")
    .mockImplementation((query) =>
      query.startsWith("UPDATE webhook_receipts SET lease = NULL")
        ? ({
            bind: () => ({ run: () => Promise.reject(new Error("database_unavailable")) }),
          } as unknown as D1PreparedStatement)
        : original(query),
    );
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const work = batch({ receiptId: row.id });
  try {
    await consumeWebhooks(
      work.value,
      environment,
      vi.fn<typeof fetch>(async () => new Response(null, { status: 503 })),
      now,
    );
    expect(work.message.retry).toHaveBeenCalledWith({ delaySeconds: 30 });
    expect(work.message.ack).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalledTimes(2);
    for (const [entry] of logged.mock.calls)
      expect(JSON.parse(entry)).toMatchObject({ operation: "webhook_consumer" });
    // Come negli altri moduli, il log porta il codice e il tipo dell'errore, mai il messaggio.
    expect(logged.mock.calls.map(([entry]) => JSON.parse(entry))).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "INTERNAL_ERROR" }),
        expect.objectContaining({ code: "UPSTREAM_UNAVAILABLE", failure: "unavailable" }),
      ]),
    );
    expect(JSON.stringify(logged.mock.calls)).not.toContain("database_unavailable");
  } finally {
    failing.mockRestore();
    logged.mockRestore();
  }
});

it("la data canonica non cambia la deduplica quando eBay omette i millisecondi", async () => {
  await receive();
  const same = {
    ...notification,
    notification: { ...notification.notification, eventDate: "2026-10-11T12:00:00Z" },
  };
  expect((await receive(ebayRequest(same)))?.status).toBe(204);
  expect(send).toHaveBeenCalledTimes(1);
});

it("verifica una consegna di prova eBay reale e la conferma senza effetti", async () => {
  // Corpo, firma e chiave pubblica catturati da una consegna Sandbox: ECDSA SHA-256 sui byte ricevuti.
  const later = new Date(now.getTime() + 3_600_000);
  const real = vi.fn<typeof fetch>(async (input) =>
    String(input).includes("/public_key/")
      ? Response.json({ key: delivery.key })
      : Response.json({ access_token: "token-synthetic" }),
  );
  const request = (body = delivery.body) =>
    new Request("https://test.fiscalbay.it/webhooks/ebay", {
      method: "POST",
      headers: { "x-ebay-signature": delivery.signature, "content-type": "application/json" },
      body,
    });
  expect((await receiveWebhook(request(), environment, real, later))?.status).toBe(204);
  const altered = request(JSON.stringify(JSON.parse(delivery.body)));
  expect((await receiveWebhook(altered, environment, real, later))?.status).toBe(412);
  expect(send).not.toHaveBeenCalled();
  const { results } = await env.DB.prepare("SELECT id FROM webhook_receipts").all();
  expect(results).toEqual([]);
});

it("accetta schemaVersion 1.x e rifiuta versioni fuori formato", async () => {
  const withVersion = (schemaVersion: string) => ({
    ...notification,
    metadata: { ...notification.metadata, schemaVersion },
  });
  expect((await receive(ebayRequest(withVersion("1.2"))))?.status).toBe(204);
  expect((await receive(ebayRequest(withVersion("1.12"))))?.status).toBe(204);
  for (const invalid of ["2.0", "x1.0", "1.0x", "1.a", "1."]) {
    expect((await receive(ebayRequest(withVersion(invalid))))?.status).toBe(412);
  }
});

it("isola le ricerche chiave per origine e memorizza in cache negativa i kid sconosciuti", async () => {
  const baseAt = now.getTime() + 40 * 3_600_000;
  const body = JSON.stringify(notification);
  let rejectKey = true;
  const keyFetcher = vi.fn<typeof fetch>(async (input) => {
    const url = String(input);
    if (url.endsWith("/oauth2/token")) return Response.json({ access_token: "tok-neg" });
    if (url.includes("/public_key/unavailable-kid")) return new Response(null, { status: 503 });
    if (rejectKey && url.includes("/public_key/missing-kid"))
      return new Response(null, { status: 404 });
    return Response.json({ key: publicKey });
  });
  // Un 404 sulla chiave pubblica risponde 412 (header) e viene messo in cache negativa per 5 min.
  const missingReq = ebayRequest(notification, "missing-kid");
  const missingSig = missingReq.headers.get("x-ebay-signature")!;
  await expect(
    verifyEbayNotification(
      body,
      missingSig,
      environment,
      "production",
      keyFetcher,
      baseAt,
      "orig-a",
    ),
  ).rejects.toMatchObject({ failure: "header" });
  const callsAfterFirst = keyFetcher.mock.calls.length;
  // Prima dei 5 minuti (299_999ms) rifiuta senza chiamare eBay.
  await expect(
    verifyEbayNotification(
      body,
      missingSig,
      environment,
      "production",
      keyFetcher,
      baseAt + 299_999,
      "orig-a",
    ),
  ).rejects.toMatchObject({ failure: "header" });
  expect(keyFetcher).toHaveBeenCalledTimes(callsAfterFirst);
  // Allo scadere dei 5 minuti (300_000ms) ritenta, riesce e rimuove dalla cache negativa.
  rejectKey = false;
  await expect(
    verifyEbayNotification(
      body,
      missingSig,
      environment,
      "production",
      keyFetcher,
      baseAt + 300_000,
      "orig-a",
    ),
  ).resolves.toMatchObject({ topic: "ORDER_CONFIRMATION" });
  // Un 503 resta UpstreamError unavailable senza entrare in cache negativa.
  const unavailSig = ebayRequest(notification, "unavailable-kid").headers.get("x-ebay-signature")!;
  await expect(
    verifyEbayNotification(
      body,
      unavailSig,
      environment,
      "production",
      keyFetcher,
      baseAt + 360_000,
      "orig-b",
    ),
  ).rejects.toMatchObject({ failure: "unavailable" });
  // Il budget di 10 ricerche/minuto è separato per origine IP (e distinto dal default "").
  const budgetAt = baseAt + 500_000;
  for (let i = 0; i < 10; i++) {
    const sig = ebayRequest(notification, `orig-limit-${i}`).headers.get("x-ebay-signature")!;
    await verifyEbayNotification(
      body,
      sig,
      environment,
      "production",
      keyFetcher,
      budgetAt,
      "orig-full",
    );
  }
  const extraSig = ebayRequest(notification, "orig-limit-extra").headers.get("x-ebay-signature")!;
  await expect(
    verifyEbayNotification(
      body,
      extraSig,
      environment,
      "production",
      keyFetcher,
      budgetAt,
      "orig-full",
    ),
  ).rejects.toThrow();
  // Un'altra origine (e l'origine predefinita) ha il proprio budget intatto.
  await expect(
    verifyEbayNotification(
      body,
      extraSig,
      environment,
      "production",
      keyFetcher,
      budgetAt,
      "orig-other",
    ),
  ).resolves.toMatchObject({ topic: "ORDER_CONFIRMATION" });
  // L'origine predefinita ("") usa lo stesso bucket dell'argomento vuoto esplicito.
  const defaultBucketAt = budgetAt + 120_000;
  for (let i = 0; i < 10; i++) {
    const sig = ebayRequest(notification, `orig-default-${i}`).headers.get("x-ebay-signature")!;
    await verifyEbayNotification(body, sig, environment, "production", keyFetcher, defaultBucketAt);
  }
  const defaultExtraSig = ebayRequest(notification, "orig-default-extra").headers.get(
    "x-ebay-signature",
  )!;
  await expect(
    verifyEbayNotification(
      body,
      defaultExtraSig,
      environment,
      "production",
      keyFetcher,
      defaultBucketAt,
      "",
    ),
  ).rejects.toThrow();
  // Oltre 200 chiavi mancanti elimina la più vecchia; fino a 200 la prima resta in cache.
  const evictAt = defaultBucketAt + 600_000;
  const evictFetcher = vi.fn<typeof fetch>(async (input) => {
    if (String(input).endsWith("/oauth2/token")) return Response.json({ access_token: "tok-ev" });
    return new Response(null, { status: 404 });
  });
  const firstMissingSig = ebayRequest(notification, "evict-miss-0").headers.get(
    "x-ebay-signature",
  )!;
  for (let i = 0; i < 200; i++) {
    const sig =
      i === 0
        ? firstMissingSig
        : ebayRequest(notification, `evict-miss-${i}`).headers.get("x-ebay-signature")!;
    await expect(
      verifyEbayNotification(
        body,
        sig,
        environment,
        "production",
        evictFetcher,
        evictAt,
        `evict-orig-${i}`,
      ),
    ).rejects.toMatchObject({ failure: "header" });
  }
  const callsAt200 = evictFetcher.mock.calls.length;
  await expect(
    verifyEbayNotification(
      body,
      firstMissingSig,
      environment,
      "production",
      evictFetcher,
      evictAt,
      "evict-orig-check-200",
    ),
  ).rejects.toMatchObject({ failure: "header" });
  expect(evictFetcher).toHaveBeenCalledTimes(callsAt200);
  // La 201esima chiave mancante fa uscire evict-miss-0 dalla cache negativa.
  const sig200 = ebayRequest(notification, "evict-miss-200").headers.get("x-ebay-signature")!;
  await expect(
    verifyEbayNotification(
      body,
      sig200,
      environment,
      "production",
      evictFetcher,
      evictAt,
      "evict-orig-200",
    ),
  ).rejects.toMatchObject({ failure: "header" });
  const beforeReprobe = evictFetcher.mock.calls.length;
  await expect(
    verifyEbayNotification(
      body,
      firstMissingSig,
      environment,
      "production",
      evictFetcher,
      evictAt,
      "evict-orig-reprobe",
    ),
  ).rejects.toMatchObject({ failure: "header" });
  expect(evictFetcher.mock.calls.length).toBeGreaterThan(beforeReprobe);
  // Oltre 1000 origini tracciate elimina la più vecchia dal conteggio delle ricerche chiave.
  const capAt = evictAt + 600_000;
  const unavailFetcher = vi.fn<typeof fetch>(async (input) => {
    if (String(input).endsWith("/oauth2/token")) return Response.json({ access_token: "tok-cap" });
    return new Response(null, { status: 503 });
  });
  for (let i = 0; i < 10; i++) {
    await expect(
      verifyEbayNotification(
        body,
        unavailSig,
        environment,
        "production",
        unavailFetcher,
        capAt,
        "cap-orig-0",
      ),
    ).rejects.toMatchObject({ failure: "unavailable" });
  }
  for (let i = 1; i <= 1000; i++) {
    await expect(
      verifyEbayNotification(
        body,
        unavailSig,
        environment,
        "production",
        unavailFetcher,
        capAt,
        `cap-orig-${i}`,
      ),
    ).rejects.toMatchObject({ failure: "unavailable" });
  }
  // cap-orig-0 è stato rimosso al superamento di 1000 origini e non riceve più NotificationLimit.
  await expect(
    verifyEbayNotification(
      body,
      unavailSig,
      environment,
      "production",
      unavailFetcher,
      capAt,
      "cap-orig-0",
    ),
  ).rejects.toMatchObject({ failure: "unavailable" });
});

it("rinnova un token di accesso scaduto prima di leggere un ordine confermato", async () => {
  const expired = new Date(now.getTime() - 1000).toISOString();
  const sealedRefresh = await sealToken(
    environment,
    "webhook-store",
    "refresh",
    "refresh-synthetic",
  );
  await env.DB.prepare(
    "UPDATE ebay_store_credentials SET access_expires_at = ?, refresh_token = ? WHERE store_id = 'webhook-store'",
  )
    .bind(expired, sealedRefresh)
    .run();
  const event = {
    storeId: "webhook-store",
    grantedAt,
    environment: "production" as const,
    orderId: order.orderId,
    eventAt: now.toISOString(),
  };
  // Se il rinnovo fallisce con credenziali rifiutate, l'errore risale subito come credentials senza rileggere le credenziali né chiamare eBay ordini.
  const failing = vi.fn<typeof fetch>(async () =>
    Response.json({ error: "invalid_grant" }, { status: 400 }),
  );
  const prepareSpy = vi.spyOn(env.DB, "prepare");
  try {
    await expect(consumeOrderConfirmation(environment, event, failing, now)).rejects.toMatchObject({
      failure: "credentials",
    });
    expect(failing).toHaveBeenCalledTimes(1);
    expect(
      prepareSpy.mock.calls.some(([sql]) =>
        sql.includes("SELECT access_token, access_expires_at, granted_at, scopes"),
      ),
    ).toBe(false);
  } finally {
    prepareSpy.mockRestore();
  }
  // Con il rinnovo riuscito aggiorna il token e acquisisce l'ordine.
  await env.DB.prepare(
    "UPDATE ebay_store_credentials SET rejected_at = NULL, access_expires_at = ? WHERE store_id = 'webhook-store'",
  )
    .bind(expired)
    .run();
  const refreshing = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    if (url.endsWith("/oauth2/token"))
      return Response.json({
        access_token: "token-rinnovato",
        expires_in: 7200,
        refresh_token: "refresh-rinnovato",
        refresh_token_expires_in: 47304000,
      });
    return fetcher(input, init);
  });
  await consumeOrderConfirmation(environment, event, refreshing, now);
  expect(
    await env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE ebay_order_id = ?")
      .bind(order.orderId)
      .first<{ n: number }>(),
  ).toEqual({ n: 1 });
  // Se il consenso scompare subito dopo il rinnovo, risponde credentials.
  await env.DB.prepare(
    "UPDATE ebay_store_credentials SET access_expires_at = ?, refresh_token = ? WHERE store_id = 'webhook-store'",
  )
    .bind(expired, sealedRefresh)
    .run();
  const vanished = vi.fn<typeof fetch>(async () => {
    const response = Response.json({ access_token: "token-2", expires_in: 7200 });
    return response;
  });
  const origPrepare = env.DB.prepare.bind(env.DB);
  let selectsAfterRefresh = 0;
  const spy = vi.spyOn(env.DB, "prepare").mockImplementation((sql: string) => {
    if (sql.includes("SELECT access_token, access_expires_at, granted_at, scopes")) {
      selectsAfterRefresh += 1;
      if (selectsAfterRefresh === 1) {
        return { bind: () => ({ first: async () => null }) } as unknown as D1PreparedStatement;
      }
    }
    return origPrepare(sql);
  });
  try {
    await expect(consumeOrderConfirmation(environment, event, vanished, now)).rejects.toMatchObject(
      { failure: "credentials" },
    );
  } finally {
    spy.mockRestore();
  }
});
