import { env } from "cloudflare:workers";
import { expect, it, onTestFinished, vi } from "vitest";

import { requestOrderBudget } from "../app/domain/deletion-steps.server";
import { listNotifications } from "../app/domain/notifications.server";
import { listVisibleOrders } from "../app/domain/orders.server";
import {
  deleteStoreData,
  disconnectStore,
  listStores,
  listStoreScopes,
  pauseStore,
  resumeStore,
} from "../app/domain/stores.server";
import { refreshExpiringTokens } from "../app/domain/token-refresh.server";
import { refreshStoreToken } from "../app/integrations/ebay/seller-credentials.server";
import { loader as loadProfile } from "../app/routes/profile";
import {
  action as settingsAction,
  loader as loadSettings,
  clientAction as settingsClientAction,
} from "../app/routes/settings";
import { loader as loadStores, clientAction as storesClientAction } from "../app/routes/stores";
import { tradingShutdownAt } from "../app/view-models";
import { syntheticProfile, verifiedSession, profileOf } from "./fixtures/account-fixtures";
import { homeFor } from "./fixtures/account-route-fixtures";
import {
  insertWorkspace,
  insertOrder,
  insertStore,
  insertStorePause,
  now,
  resetDatabase,
  resetOrderFixtures,
} from "./fixtures/database-fixtures";
import { syntheticEbay } from "./fixtures/ebay-fixtures";
import { queued } from "./fixtures/queue-fixture";
import { callRoute, routeData, routeResponse, testOrigin } from "./fixtures/route-fixtures";
import {
  day,
  linkThroughEbay,
  linkedSeller,
  count,
  grantImportedOrder,
  quotaUsed,
  storesPage,
  storeForm,
  setupScenarios,
} from "./fixtures/stores-scenarios";

setupScenarios();

it.each([
  ["negozi", storesClientAction],
  ["impostazioni", settingsClientAction],
] as const)(
  "%s conserva gli errori di rete senza assorbire autorizzazioni e richieste annullate",
  async (path, clientAction) => {
    const request = new Request(`http://localhost:5173/en/app/${path}`);
    const ok = { ok: true, notice: "ok" };
    expect(await clientAction({ request, serverAction: async () => ok } as never)).toEqual(ok);
    const network = new TypeError("synthetic network failure");
    const failure = await clientAction({
      request,
      serverAction: async () => {
        throw network;
      },
    } as never);
    expect(failure).toEqual({
      ok: false,
      notice:
        "The outcome could not be confirmed. Reload the page to check its state before trying again.",
    });
    for (const error of [
      new Response(null, { status: 303, headers: { location: "/accesso" } }),
      { status: 403, statusText: "Forbidden", data: "denied", internal: true },
    ]) {
      await expect(
        clientAction({
          request,
          serverAction: async () => {
            throw error;
          },
        } as never),
      ).rejects.toBe(error);
    }
    const controller = new AbortController();
    controller.abort();
    await expect(
      clientAction({
        request: new Request(request, { signal: controller.signal }),
        serverAction: async () => {
          throw network;
        },
      } as never),
    ).rejects.toBe(network);
  },
);

it("avvisa prima della scadenza del consenso e, dopo, per al massimo trenta giorni", async () => {
  vi.setSystemTime(new Date(now));
  const seller = await linkedSeller("avvisi@example.invalid");
  const at = new Date("2027-01-01T00:00:00.000Z");
  const setExpiry = (value: Date) =>
    env.DB.prepare("UPDATE ebay_store_credentials SET refresh_expires_at = ?")
      .bind(value.toISOString())
      .run();

  await setExpiry(new Date(at.getTime() + 31 * day));
  expect(await listStores(env.DB, seller.userId, at)).toEqual([
    {
      id: seller.storeId,
      name: "venditore",
      username: "venditore",
      logoUrl: null,
      storeUrl: null,
      feedback: { positivePercent: 100, ratings: 42, level: "above_standard" },
      ebayEnvironment: "production",
      connection: "active",
      pauseReasons: [],
      inactiveSince: null,
      consentGrantedAt: expect.any(String),
      consentExpiresAt: "2027-02-01T00:00:00.000Z",
      lastSyncAt: expect.any(String),
      syncing: false,
      targetMinutes: 30,
      // La lettura del collegamento è la prima fra gli ultimi aggiornamenti.
      recent: [{ at: expect.any(String), ok: true, newOrders: 1 }],
      importedOrders: 0,
      marketplace: null,
      // Al collegamento l'unico ordine dello storico completa l'importazione.
      history: { days: 30, done: true },
      reminder: null,
      consentExpiring: false,
      consentUpdate: false,
    },
  ]);
  // Prima della lettura del profilo la reputazione non c'è; ogni dato letto da solo basta.
  await env.DB.prepare(
    "UPDATE ebay_stores SET feedback_positive_percent = NULL, feedback_count = NULL, seller_level = NULL",
  ).run();
  expect((await listStores(env.DB, seller.userId, at))[0]?.feedback).toBeNull();
  for (const [column, value, reputation] of [
    ["feedback_positive_percent", 99.5, { positivePercent: 99.5, ratings: null, level: null }],
    ["feedback_count", 5, { positivePercent: null, ratings: 5, level: null }],
    ["seller_level", "top_rated", { positivePercent: null, ratings: null, level: "top_rated" }],
  ] as const) {
    await env.DB.prepare(`UPDATE ebay_stores SET ${column} = ?`).bind(value).run();
    expect((await listStores(env.DB, seller.userId, at))[0]?.feedback).toEqual(reputation);
    await env.DB.prepare(`UPDATE ebay_stores SET ${column} = NULL`).run();
  }
  await setExpiry(new Date(at.getTime() + 30 * day));
  expect((await listStores(env.DB, seller.userId, at))[0]).toMatchObject({
    connection: "active",
    reminder: { kind: "expiring", at: "2027-01-31T00:00:00.000Z" },
    consentExpiring: true,
  });
  // In pausa il banner degli Ordini tace, il pannello del negozio segnala ancora la scadenza.
  await pauseStore(env.DB, seller.userId, seller.storeId, at);
  expect((await listStores(env.DB, seller.userId, at))[0]).toMatchObject({
    connection: "paused",
    reminder: null,
    consentExpiring: true,
  });
  // La lettura leggera riporta gli stessi negozi con i soli campi per filtrare e nominare.
  const [{ id, ebayEnvironment, name, pauseReasons }] = await listStores(env.DB, seller.userId, at);
  expect(pauseReasons).toEqual(["manual"]);
  expect(await listStoreScopes(env.DB, seller.userId)).toEqual([
    { id, ebayEnvironment, name, pauseReasons },
  ]);
  expect(await listStoreScopes(env.DB, "altro-utente")).toEqual([]);
  await resumeStore(env.DB, seller.userId, seller.storeId);

  // Dopo la scadenza il negozio chiede il ricollegamento: avviso per trenta giorni, poi basta,
  // senza scollegamento automatico.
  await setExpiry(at);
  // Alla scadenza esatta il consenso non vale più.
  expect((await listStores(env.DB, seller.userId, at))[0]).toMatchObject({
    connection: "reconnect_required",
    reminder: { kind: "expired", at: at.toISOString() },
    consentExpiring: false,
  });
  expect(
    (await listStores(env.DB, seller.userId, new Date(at.getTime() + 29 * day)))[0],
  ).toMatchObject({
    connection: "reconnect_required",
    reminder: { kind: "expired", at: at.toISOString() },
    consentExpiring: false,
  });
  expect(
    (await listStores(env.DB, seller.userId, new Date(at.getTime() + 30 * day)))[0],
  ).toMatchObject({ connection: "reconnect_required", reminder: null });

  // Il rifiuto di eBay fa partire i trenta giorni dal rifiuto, anche prima della scadenza.
  await setExpiry(new Date(at.getTime() + 300 * day));
  await env.DB.prepare("UPDATE ebay_store_credentials SET rejected_at = ?")
    .bind(at.toISOString())
    .run();
  expect((await listStores(env.DB, seller.userId, at))[0]).toMatchObject({
    connection: "reconnect_required",
    reminder: { kind: "expired", at: at.toISOString() },
  });
  // Un negozio in pausa non legge eBay: nessun invito a ricollegarlo.
  await pauseStore(env.DB, seller.userId, seller.storeId, at);
  expect((await listStores(env.DB, seller.userId, at))[0]).toMatchObject({
    connection: "reconnect_required",
    pauseReasons: ["manual"],
    reminder: null,
  });
});

it("invita a ricollegare i negozi con il consenso precedente agli scope nuovi", async () => {
  const seller = await linkedSeller("scope-precedenti@example.invalid");
  const at = new Date("2027-01-01T00:00:00.000Z");
  await env.DB.prepare("UPDATE ebay_store_credentials SET scopes = NULL, refresh_expires_at = ?")
    .bind(new Date(at.getTime() + 400 * day).toISOString())
    .run();
  expect((await listStores(env.DB, seller.userId, at))[0]).toMatchObject({
    connection: "active",
    reminder: { kind: "update", at: tradingShutdownAt },
    consentUpdate: true,
  });
  // La scadenza del consenso vale prima: ricollegare risolve entrambe.
  await env.DB.prepare("UPDATE ebay_store_credentials SET refresh_expires_at = ?")
    .bind(new Date(at.getTime() + 10 * day).toISOString())
    .run();
  expect((await listStores(env.DB, seller.userId, at))[0]).toMatchObject({
    reminder: { kind: "expiring" },
    consentUpdate: true,
  });
  await env.DB.prepare("UPDATE ebay_store_credentials SET refresh_expires_at = ?")
    .bind(new Date(at.getTime() + 400 * day).toISOString())
    .run();
  // Un consenso scaduto chiede il ricollegamento come tale, senza l'invito per gli scope.
  await env.DB.prepare("UPDATE ebay_store_credentials SET refresh_expires_at = ?")
    .bind(at.toISOString())
    .run();
  expect((await listStores(env.DB, seller.userId, at))[0]).toMatchObject({
    connection: "reconnect_required",
    consentUpdate: false,
  });
  await env.DB.prepare("UPDATE ebay_store_credentials SET refresh_expires_at = ?")
    .bind(new Date(at.getTime() + 400 * day).toISOString())
    .run();
  // In pausa resta l'invito del pannello, non quello degli Ordini.
  await pauseStore(env.DB, seller.userId, seller.storeId, at);
  expect((await listStores(env.DB, seller.userId, at))[0]).toMatchObject({
    reminder: null,
    consentUpdate: true,
  });
  await resumeStore(env.DB, seller.userId, seller.storeId);

  const home = await homeFor(seller.cookie);
  expect(!home.notFound && home.page.notices).toEqual([
    {
      kind: "consent-update",
      storeId: seller.storeId,
      storeName: "venditore",
      at: tradingShutdownAt,
      ebayEnvironment: "production",
    },
  ]);
  // La campanella lo ripete nei trenta giorni prima dello spegnimento.
  const stores = await listStores(env.DB, seller.userId, at);
  const bell = (when: Date) =>
    listNotifications(env.DB, seller.userId, stores, "it", "Europe/Rome", when);
  expect((await bell(at)).filter((item) => item.kind === "store-update")).toEqual([]);
  expect(
    (await bell(new Date("2027-06-10T00:00:00.000Z"))).filter(
      (item) => item.kind === "store-update",
    ),
  ).toMatchObject([{ title: "Nuova autorizzazione eBay", href: `negozi/${seller.storeId}` }]);

  // Il ricollegamento registra gli scope nuovi e toglie l'invito.
  await linkThroughEbay(seller.cookie);
  expect((await listStores(env.DB, seller.userId))[0]).toMatchObject({
    reminder: null,
    consentUpdate: false,
  });
});

it("mostra in Ordini l'invito a ricollegare con il percorso del collegamento", async () => {
  const seller = await linkedSeller("invito@example.invalid");
  await env.DB.prepare("UPDATE ebay_store_credentials SET rejected_at = ?")
    .bind(new Date().toISOString())
    .run();
  const home = await homeFor(seller.cookie);
  expect(!home.notFound && home.page.notices).toEqual([
    { kind: "store-issue", storeId: seller.storeId, storeName: "venditore" },
  ]);
  // Ricollegare lo stesso account eBay toglie l'invito.
  await linkThroughEbay(seller.cookie);
  const after = await homeFor(seller.cookie);
  expect(!after.notFound && after.page.notices).toEqual([]);
});

it("la pausa manuale ferma letture e rinnovi, lascia i dati e si distingue da quella del piano", async () => {
  const seller = await linkedSeller("pausa@example.invalid");
  await env.DB.prepare("UPDATE ebay_store_credentials SET access_expires_at = ?")
    .bind(new Date().toISOString())
    .run();
  expect(await pauseStore(env.DB, seller.userId, seller.storeId)).toBe("done");
  expect(await pauseStore(env.DB, seller.userId, seller.storeId)).toBe("done");
  expect((await listStores(env.DB, seller.userId))[0]).toMatchObject({
    connection: "paused",
    pauseReasons: ["manual"],
  });
  expect(await listVisibleOrders(env.DB, seller.userId)).toHaveLength(1);
  const refresh = vi.fn<typeof fetch>();
  expect(await refreshExpiringTokens(env, refresh)).toEqual([]);

  // Ricollegare un negozio in pausa rinnova il consenso senza leggere ordini.
  await resetOrderFixtures();
  const ebay = syntheticEbay();
  await linkThroughEbay(seller.cookie, ebay);
  expect(ebay.mock.calls.map(([input]) => new URL(String(input)).pathname)).toEqual([
    "/identity/v1/oauth2/token",
    "/commerce/identity/v1/user/",
  ]);
  expect(await count("orders")).toBe(0);
  await linkThroughEbay(seller.cookie, syntheticEbay());
  expect(await count("orders")).toBe(0);

  // La pausa del piano toglie la consultazione e lo sblocco; riprendere toglie solo la manuale.
  await resumeStore(env.DB, seller.userId, seller.storeId);
  await linkThroughEbay(seller.cookie);
  await insertStorePause({ storeId: seller.storeId, reason: "plan" }).run();
  await pauseStore(env.DB, seller.userId, seller.storeId);
  expect(await listVisibleOrders(env.DB, seller.userId)).toEqual([]);
  await expect(grantImportedOrder(seller)).rejects.toThrow("order_not_available");
  expect(await resumeStore(env.DB, seller.userId, seller.storeId)).toBe("done");
  expect((await listStores(env.DB, seller.userId))[0]).toMatchObject({
    connection: "paused",
    pauseReasons: ["plan"],
  });
  expect(await refreshExpiringTokens(env, refresh)).toEqual([]);
  expect(refresh).not.toHaveBeenCalled();
  // Escluso dal piano resta in pausa anche con il consenso scaduto: ricollegarlo non lo
  // farebbe leggere.
  await env.DB.prepare("UPDATE ebay_store_credentials SET refresh_expires_at = ?")
    .bind(new Date(Date.parse(now) - 1000).toISOString())
    .run();
  expect((await listStores(env.DB, seller.userId))[0]).toMatchObject({ connection: "paused" });
});

it("scollega senza toccare quota, diritti e piano e ritrova lo stesso negozio al ricollegamento", async () => {
  const seller = await linkedSeller("scollega@example.invalid");
  await grantImportedOrder(seller);
  await env.DB.prepare(
    "INSERT INTO lifetime_allocations (slot, workspace_id, status, activated_at, created_at) VALUES (1, ?1, 'active', ?2, ?2)",
  )
    .bind(seller.workspaceId, now)
    .run();
  await pauseStore(env.DB, seller.userId, seller.storeId);

  expect(await disconnectStore(env.DB, seller.userId, seller.storeId)).toBe("done");
  expect((await listStores(env.DB, seller.userId))[0]).toMatchObject({
    connection: "disconnected",
    pauseReasons: [],
    consentExpiresAt: null,
    reminder: null,
  });
  expect(await count("ebay_store_credentials")).toBe(0);
  expect(await quotaUsed()).toBe(1);
  expect(await count("order_grants")).toBe(1);
  expect(await count("lifetime_allocations")).toBe(1);
  expect((await listVisibleOrders(env.DB, seller.userId))[0]).toMatchObject({
    fiscalState: "available",
  });
  // Un negozio scollegato non si mette in pausa.
  expect(await pauseStore(env.DB, seller.userId, seller.storeId)).toBe("invalid");

  await linkThroughEbay(seller.cookie);
  expect(await listStores(env.DB, seller.userId)).toMatchObject([
    { id: seller.storeId, connection: "active", pauseReasons: [] },
  ]);
  expect(await count("ebay_stores")).toBe(1);
  expect(await quotaUsed()).toBe(1);
  expect((await listVisibleOrders(env.DB, seller.userId))[0]).toMatchObject({
    fiscalState: "available",
  });
});

it("elimina i dati solo con il nome del negozio, senza restituire quota né resuscitarli", async () => {
  const seller = await linkedSeller("elimina@example.invalid");
  await grantImportedOrder(seller);
  // Il collegamento ha già registrato la lettura riuscita; si aggiunge un cursore.
  await env.DB.prepare(
    "UPDATE sync_state SET cursor = 'cursore', updated_at = ? WHERE store_id = ?",
  )
    .bind(now, seller.storeId)
    .run();
  expect(await count("sync_state")).toBe(1);
  expect(await count("sync_runs")).toBe(1);

  expect(await deleteStoreData(env.DB, seller.userId, seller.storeId, "altro nome")).toBe(
    "invalid",
  );
  expect(await count("orders")).toBe(1);
  expect(await count("ebay_store_credentials")).toBe(1);

  expect(await deleteStoreData(env.DB, seller.userId, seller.storeId, " venditore ")).toBe("done");
  for (const table of [
    "orders",
    "order_items",
    "tax_identifiers",
    "order_grants",
    "sync_state",
    "sync_runs",
    "ebay_store_credentials",
  ]) {
    expect(await count(table), table).toBe(0);
  }
  expect(await quotaUsed()).toBe(1);
  expect(
    await env.DB.prepare(
      "SELECT disconnected_at IS NOT NULL AS disconnected, data_deleted_at IS NOT NULL AS deleted FROM ebay_stores",
    ).first(),
  ).toEqual({ disconnected: 1, deleted: 1 });
  expect(await listStores(env.DB, seller.userId)).toEqual([]);

  // Ricollegare ritrova il negozio senza ripristinare l'ordine eliminato o la quota.
  await linkThroughEbay(seller.cookie);
  expect(await count("ebay_stores")).toBe(1);
  const orders = await listVisibleOrders(env.DB, seller.userId);
  expect(orders).toEqual([]);
  expect(await quotaUsed()).toBe(1);

  // Il negozio ricollegato resta utilizzabile per i nuovi ordini.
  expect((await listStores(env.DB, seller.userId))[0]).toMatchObject({
    id: seller.storeId,
    connection: "active",
  });
  await disconnectStore(env.DB, seller.userId, seller.storeId);
  expect((await listStores(env.DB, seller.userId))[0]).toMatchObject({
    connection: "disconnected",
  });
});

it("elimina oltre un lotto di ordini con ricevute, consegne e preferenze Telegram del negozio", async () => {
  const seller = await linkedSeller("lotti@example.invalid");
  const soon = new Date(Date.parse(now) + day).toISOString();
  const storeData = (store: string) => [
    env.DB.prepare(`INSERT INTO webhook_receipts (id, provider, environment, provider_id, topic,
        object_id, store_id, event_at, expires_at)
      VALUES (?1, 'ebay', 'production', ?1, 'ORDER', 'ordine', ?2, ?3, ?4)`).bind(
      `r-${store}`,
      store,
      now,
      soon,
    ),
    env.DB.prepare(`INSERT INTO telegram_deliveries (id, workspace_id, link_id, kind, store_id,
        event_key, event_at, created_at)
      VALUES (?1, ?2, 'collegamento', 'import', ?3, ?1, ?4, ?4)`).bind(
      `d-${store}`,
      seller.workspaceId,
      store,
      now,
    ),
    env.DB.prepare(`INSERT INTO telegram_store_preferences (store_id, enabled, updated_at)
      VALUES (?, 0, ?)`).bind(store, now),
  ];
  await env.DB.batch([
    insertStore({ id: "s-altro", workspaceId: seller.workspaceId }),
    ...insertOrder("o-altro", { storeId: "s-altro" }),
    ...storeData("s-altro"),
    ...storeData(seller.storeId),
    ...Array.from(
      { length: 201 },
      (_, index) => insertOrder(`o-lotto-${index}`, { storeId: seller.storeId })[0]!,
    ),
  ]);
  const mine = (table: string) => count(`${table} WHERE store_id = '${seller.storeId}'`);
  expect(await mine("orders")).toBe(202);

  // Il tetto della richiesta ferma l'eliminazione: il negozio resta elencato, scollegato, e la
  // ripetizione prosegue dagli ordini rimasti.
  const small = { batch: 200, batches: 1 };
  const remove = (budget?: typeof small) =>
    deleteStoreData(
      env.DB,
      seller.userId,
      seller.storeId,
      "venditore",
      new Date(now),
      undefined,
      budget,
    );
  expect(await remove(small)).toBe("more");
  expect(await mine("orders")).toBe(2);
  expect(await mine("webhook_receipts")).toBe(1);
  expect((await listStores(env.DB, seller.userId)).map((store) => store.connection)).toContain(
    "disconnected",
  );
  expect(
    await env.DB.prepare("SELECT data_deleted_at FROM ebay_stores WHERE id = ?")
      .bind(seller.storeId)
      .first(),
  ).toEqual({ data_deleted_at: null });

  expect(await remove()).toBe("done");
  for (const table of [
    "orders",
    "sync_state",
    "sync_runs",
    "webhook_receipts",
    "telegram_deliveries",
    "telegram_store_preferences",
  ]) {
    expect(await mine(table), table).toBe(0);
    expect(await count(`${table} WHERE store_id = 's-altro'`), table).toBe(
      table.startsWith("sync_") ? 0 : 1,
    );
  }
  // Gli ordini eliminati non si reimportano.
  expect(await mine("deleted_order_keys")).toBeGreaterThanOrEqual(202);
});

it("un tetto raggiunto chiede di ripetere l'eliminazione del negozio", async () => {
  const seller = await linkedSeller("tetto@example.invalid");
  const batches = requestOrderBudget.batches;
  requestOrderBudget.batches = 1;
  onTestFinished(() => {
    requestOrderBudget.batches = batches;
  });
  const response = await storeForm(seller.cookie, {
    intent: "store-delete",
    store: seller.storeId,
    conferma: "venditore",
  });
  expect(response).toMatchObject({
    init: { status: 409 },
    data: {
      ok: false,
      notice: "Restano ordini da eliminare: ripeti «Elimina negozio» per completare.",
    },
  });
  expect((await listStores(env.DB, seller.userId))[0]!.connection).toBe("disconnected");
});

it("agisce solo sui negozi del proprio spazio", async () => {
  const seller = await linkedSeller("proprio@example.invalid");
  const other = await verifiedSession("estraneo@example.invalid");
  expect(await pauseStore(env.DB, other.userId, seller.storeId)).toBe("not_found");
  expect(await resumeStore(env.DB, other.userId, seller.storeId)).toBe("not_found");
  expect(await disconnectStore(env.DB, other.userId, seller.storeId)).toBe("not_found");
  expect(await deleteStoreData(env.DB, other.userId, seller.storeId, "venditore")).toBe(
    "not_found",
  );
  expect(await listStores(env.DB, other.userId)).toEqual([]);
  expect((await listStores(env.DB, seller.userId))[0]!.connection).toBe("active");
  expect(await count("orders")).toBe(1);
});

it("un negozio spostato in un altro spazio dopo la lettura resta intatto", async () => {
  const seller = await linkedSeller("spostato@example.invalid");
  await insertStorePause({ storeId: seller.storeId, reason: "manual" }).run();
  await env.DB.batch(insertWorkspace({ id: "spazio-ricevente", name: "Ricevente" }));
  // L'eliminazione legge nome e proprietà prima delle scritture: il trasferimento arriva in mezzo.
  const batch = env.DB.batch.bind(env.DB);
  const spy = vi.spyOn(env.DB, "batch").mockImplementationOnce(async (statements) => {
    await env.DB.prepare("UPDATE ebay_stores SET workspace_id = 'spazio-ricevente' WHERE id = ?")
      .bind(seller.storeId)
      .run();
    return batch(statements);
  });
  expect(await deleteStoreData(env.DB, seller.userId, seller.storeId, "venditore")).toBe(
    "not_found",
  );
  expect(spy).toHaveBeenCalledOnce();
  spy.mockRestore();
  expect(await resumeStore(env.DB, seller.userId, seller.storeId)).toBe("not_found");
  expect(await pauseStore(env.DB, seller.userId, seller.storeId)).toBe("not_found");
  expect(await disconnectStore(env.DB, seller.userId, seller.storeId)).toBe("not_found");
  expect(await count("orders")).toBe(1);
  expect(await count("sync_state")).toBe(1);
  expect(await count("ebay_store_credentials")).toBe(1);
  expect(await count("ebay_store_pauses")).toBe(1);
  expect(
    await env.DB.prepare("SELECT disconnected_at, data_deleted_at FROM ebay_stores").first(),
  ).toEqual({ disconnected_at: null, data_deleted_at: null });
});

it("un negozio spostato in un altro spazio durante l'eliminazione degli ordini conserva gli altri dati", async () => {
  const seller = await linkedSeller("spostato-dopo@example.invalid");
  await env.DB.batch(insertWorkspace({ id: "spazio-ricevente", name: "Ricevente" }));
  // Il trasferimento arriva dopo l'arresto e i lotti degli ordini, prima dell'ultima scrittura.
  const batch = env.DB.batch.bind(env.DB);
  const spy = vi
    .spyOn(env.DB, "batch")
    .mockImplementationOnce(batch)
    .mockImplementationOnce(async (statements) => {
      await env.DB.prepare("UPDATE ebay_stores SET workspace_id = 'spazio-ricevente' WHERE id = ?")
        .bind(seller.storeId)
        .run();
      return batch(statements);
    });
  expect(await deleteStoreData(env.DB, seller.userId, seller.storeId, "venditore")).toBe(
    "not_found",
  );
  expect(spy).toHaveBeenCalledTimes(2);
  spy.mockRestore();
  expect(await count("sync_state")).toBe(1);
  expect(await env.DB.prepare("SELECT data_deleted_at FROM ebay_stores").first()).toEqual({
    data_deleted_at: null,
  });
});

it("un rinnovo o un import partiti prima dello scollegamento non ripristinano token né dati", async () => {
  const seller = await linkedSeller("concorrenza@example.invalid");
  const refreshed = vi.fn<typeof fetch>(async () => {
    await disconnectStore(env.DB, seller.userId, seller.storeId);
    return Response.json({ access_token: "tardivo", expires_in: 7200 });
  });
  expect(await refreshStoreToken({ env, storeId: seller.storeId, fetcher: refreshed })).toBe(
    "superseded",
  );
  expect(await count("ebay_store_credentials")).toBe(0);

  // Un rifiuto arrivato dopo il ricollegamento non segna come scaduto il nuovo consenso.
  await linkThroughEbay(seller.cookie);
  const rejected = vi.fn<typeof fetch>(async () => {
    await linkThroughEbay(seller.cookie);
    return Response.json({ error: "invalid_grant" }, { status: 400 });
  });
  expect(await refreshStoreToken({ env, storeId: seller.storeId, fetcher: rejected })).toBe(
    "superseded",
  );
  expect((await listStores(env.DB, seller.userId))[0]!.connection).toBe("active");

  // L'eliminazione dei dati durante la lettura del primo ordine vince sull'import.
  await env.DB.prepare("DELETE FROM orders").run();
  const ebay = syntheticEbay();
  const read = ebay.getMockImplementation()!;
  ebay.mockImplementation(async (input, init) => {
    if (String(input).includes("/sell/fulfillment/v1/order")) {
      await deleteStoreData(env.DB, seller.userId, seller.storeId, "venditore");
    }
    return read(input, init);
  });
  await linkThroughEbay(seller.cookie, ebay);
  expect(await count("orders")).toBe(0);
  expect(await count("tax_identifiers")).toBe(0);
  expect(await count("sync_state")).toBe(0);
});

it("mostra elenco e pannello del negozio con i soli dati posseduti e il piano dello spazio", async () => {
  const seller = await linkedSeller("schermata@example.invalid");
  const list = await storesPage("/app/negozi", seller.cookie);
  expect(list.init?.status).toBe(200);
  expect(list.data.page).toMatchObject({
    detail: null,
    account: { plan: "free" },
    connectHref: "/app/negozi/collega",
    stores: [
      {
        id: seller.storeId,
        name: "venditore",
        connection: "active",
        importedOrders: 1,
        // Storico reale dal primo avvio, cadenza del piano Free e letture effettive.
        targetMinutes: 30,
        historyDays: 30,
        importing: false,
        recent: [{ ok: true, newOrders: 1 }],
        notifications: null,
      },
    ],
  });
  expect(list.data.page.stores[0]!.lastSyncAt).not.toBeNull();
  // Il marketplace pertinente viene dagli ordini del negozio; senza, la riga non lo indica.
  await env.DB.prepare("UPDATE orders SET marketplace_id = 'EBAY_DE'").run();
  expect((await storesPage("/app/negozi", seller.cookie)).data.page.stores[0]).toMatchObject({
    marketplace: "EBAY_DE",
  });
  await env.DB.prepare("UPDATE orders SET marketplace_id = NULL").run();
  expect(
    (await storesPage("/app/negozi", seller.cookie)).data.page.stores[0]!.marketplace,
  ).toBeNull();

  // Link diretto e refresh del pannello, anche in inglese.
  const detail = await storesPage(`/en/app/stores/${seller.storeId}`, seller.cookie);
  expect(detail.data).toMatchObject({
    notFound: false,
    page: { detail: { id: seller.storeId }, connectHref: "/en/app/stores/link" },
  });

  // Un negozio di un altro spazio risponde come uno inesistente, dentro la shell.
  const other = await verifiedSession("altro-spazio-schermata@example.invalid");
  const foreign = await storesPage(`/app/negozi/${seller.storeId}`, other.cookie);
  expect(foreign.init?.status).toBe(404);
  expect(foreign.data).toMatchObject({ notFound: true, page: { stores: [], detail: null } });

  // Senza sessione si torna all'accesso.
  const anonymous = await routeResponse(loadStores, "/app/negozi");
  expect(anonymous.status).toBe(302);
  expect(anonymous.headers.get("location")).toBe("/accesso");
});

it("scollegamento ed eliminazione tolgono prima la sottoscrizione agli ordini eBay", async () => {
  const calls: string[] = [];
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    calls.push(
      `${method} ${url.pathname} ${new Headers(init?.headers).get("authorization")?.split(" ")[0]}`,
    );
    if (url.pathname === "/identity/v1/oauth2/token")
      return Response.json({ access_token: "token-applicazione" });
    if (url.pathname.endsWith("/destination"))
      return Response.json({
        destinations: [
          {
            destinationId: "locale",
            status: "ENABLED",
            deliveryConfig: { endpoint: "http://localhost:5173/webhooks/ebay" },
          },
        ],
      });
    if (url.pathname.endsWith("/subscription"))
      return Response.json({
        subscriptions: [
          {
            subscriptionId: "sottoscrizione",
            topicId: "ORDER_CONFIRMATION",
            status: "ENABLED",
            destinationId: "locale",
          },
        ],
      });
    return new Response(null, { status: 204 });
  });
  onTestFinished(() => fetcher.mockRestore());
  const subscribed = () =>
    env.DB.prepare("UPDATE ebay_store_credentials SET order_events = 'subscribed'").run();
  const released = [
    "POST /identity/v1/oauth2/token Basic",
    "GET /commerce/notification/v1/destination Bearer",
    "GET /commerce/notification/v1/subscription Bearer",
    "DELETE /commerce/notification/v1/subscription/sottoscrizione Bearer",
  ];

  // Senza sottoscrizione registrata nessuna chiamata.
  const plain = await linkedSeller("scollega-senza-eventi@example.invalid");
  calls.length = 0;
  await storeForm(plain.cookie, { intent: "store-disconnect", store: plain.storeId });
  expect(calls).toEqual([]);
  await resetDatabase();

  const seller = await linkedSeller("scollega-eventi@example.invalid");
  await subscribed();
  calls.length = 0;
  await storeForm(seller.cookie, { intent: "store-disconnect", store: seller.storeId });
  expect(calls).toEqual(released);
  expect(await count("ebay_store_credentials")).toBe(0);
  await resetDatabase();

  // L'eliminazione toglie la sottoscrizione soltanto dopo la conferma del nome.
  const deleting = await linkedSeller("elimina-eventi@example.invalid");
  await subscribed();
  calls.length = 0;
  await storeForm(deleting.cookie, {
    intent: "store-delete",
    store: deleting.storeId,
    conferma: "altro",
  });
  expect(calls).toEqual([]);
  await storeForm(deleting.cookie, {
    intent: "store-delete",
    store: deleting.storeId,
    conferma: "venditore",
  });
  // Nella seconda chiamata nello stesso isolate il token applicazione è già in cache.
  expect(calls).toEqual(released.slice(1));
  expect(await count("ebay_store_credentials")).toBe(0);
});

it("un errore di eBay non ferma lo scollegamento", async () => {
  const seller = await linkedSeller("scollega-errore@example.invalid");
  await env.DB.prepare("UPDATE ebay_store_credentials SET order_events = 'subscribed'").run();
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(null, { status: 503 }));
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => {
    fetcher.mockRestore();
    errors.mockRestore();
  });
  expect(
    await storeForm(seller.cookie, { intent: "store-disconnect", store: seller.storeId }),
  ).toMatchObject({ ok: true });
  expect(await count("ebay_store_credentials")).toBe(0);
  expect(
    errors.mock.calls.some(([line]) => String(line).includes('"operation":"order_events"')),
  ).toBe(true);
});

it("esegue pausa, ripresa, scollegamento ed eliminazione dalla schermata con origine e sessione", async () => {
  const seller = await linkedSeller("azioni-schermata@example.invalid");
  const foreignOrigin = await storeForm(
    seller.cookie,
    { intent: "store-pause", store: seller.storeId },
    "https://esempio.invalid",
  ).catch((response: Response) => response);
  expect((foreignOrigin as Response).status).toBe(403);
  expect(await count("ebay_store_pauses")).toBe(0);

  expect(await storeForm(seller.cookie, { intent: "store-pause", store: seller.storeId })).toEqual({
    ok: true,
    notice: "Negozio in pausa.",
  });
  let [store] = (await storesPage("/app/negozi", seller.cookie)).data.page.stores;
  expect(store).toMatchObject({ connection: "paused", pauseReason: "manual" });

  await storeForm(seller.cookie, { intent: "store-resume", store: seller.storeId });
  await storeForm(seller.cookie, { intent: "store-disconnect", store: seller.storeId });
  [store] = (await storesPage("/app/negozi", seller.cookie)).data.page.stores;
  expect(store).toMatchObject({
    connection: "disconnected",
    connectedAt: null,
    consentExpiresAt: null,
    importedOrders: 1,
  });

  const other = await verifiedSession("estraneo-schermata@example.invalid");
  const foreign = await storeForm(other.cookie, {
    intent: "store-delete",
    store: seller.storeId,
    conferma: "venditore",
  });
  expect((foreign as { init: ResponseInit }).init.status).toBe(404);

  const mismatch = await storeForm(seller.cookie, {
    intent: "store-delete",
    store: seller.storeId,
    conferma: "altro",
  });
  expect((mismatch as { init: ResponseInit }).init.status).toBe(409);
  expect(await count("orders")).toBe(1);

  const removed = await storeForm(seller.cookie, {
    intent: "store-delete",
    store: seller.storeId,
    conferma: "venditore",
  });
  expect((removed as Response).status).toBe(303);
  expect((removed as Response).headers.get("location")).toBe("/app/negozi?negozio=eliminato");
  const after = await storesPage("/app/negozi?negozio=eliminato", seller.cookie);
  expect(after.data.page.stores).toEqual([]);
  expect(after.data.notice).toMatchObject({
    text: "Negozio eliminato da FiscalBay.",
    tone: "success",
  });
  const removedDetail = await storesPage(`/app/negozi/${seller.storeId}`, seller.cookie);
  expect(removedDetail.init?.status).toBe(404);

  const unknown = await storeForm(seller.cookie, {
    intent: "store-refresh",
    store: seller.storeId,
  });
  expect((unknown as { init: ResponseInit }).init.status).toBe(400);
});

it("chiede letture e reimportazione dalla schermata con l'esito della richiesta", async () => {
  const seller = await linkedSeller("letture-schermata@example.invalid");
  const send = vi.spyOn(env.WORK_QUEUE, "send").mockResolvedValue(queued);
  try {
    expect(await storeForm(seller.cookie, { intent: "store-sync", store: seller.storeId })).toEqual(
      {
        ok: true,
        notice: "Sincronizzazione richiesta: i nuovi ordini compaiono appena eBay risponde.",
      },
    );
    expect(await storeForm(seller.cookie, { intent: "store-sync", store: seller.storeId })).toEqual(
      { ok: true, notice: "Sincronizzazione già richiesta: parte appena possibile." },
    );
    expect(send).toHaveBeenCalledExactlyOnceWith({ syncStore: seller.storeId });
    // La lettura richiesta e non ancora partita vale come in corso: la pagina ne attende l'esito.
    const [store] = (await storesPage("/app/negozi", seller.cookie)).data.page.stores;
    expect(store).toMatchObject({ syncing: true, targetMinutes: 30 });

    // Lo storico importato al collegamento si può reimportare; mentre riparte, no.
    expect(
      await storeForm(seller.cookie, { intent: "store-reimport", store: seller.storeId }),
    ).toEqual({ ok: true, notice: "Reimportazione dello storico richiesta." });
    expect(
      await storeForm(seller.cookie, { intent: "store-reimport", store: seller.storeId }),
    ).toEqual({ ok: true, notice: "L’importazione dello storico è già in corso." });

    const other = await verifiedSession("estraneo-letture@example.invalid");
    const foreign = await storeForm(other.cookie, { intent: "store-sync", store: seller.storeId });
    expect((foreign as { init: ResponseInit }).init.status).toBe(404);
    await storeForm(seller.cookie, { intent: "store-pause", store: seller.storeId });
    const paused = await storeForm(seller.cookie, { intent: "store-sync", store: seller.storeId });
    expect((paused as { init: ResponseInit }).init.status).toBe(409);
    // In pausa la richiesta rimasta non tiene la pagina in attesa.
    const [held] = (await storesPage("/app/negozi", seller.cookie)).data.page.stores;
    expect(held).toMatchObject({ syncing: false });
    expect(send).toHaveBeenCalledOnce();
  } finally {
    send.mockRestore();
  }
});

it("aggiorna il profilo minimo, incluso il tipo di account", async () => {
  const seller = await verifiedSession("profilo@example.invalid");
  // Il vecchio indirizzo del profilo porta alla categoria Account delle Impostazioni.
  for (const [path, target] of [
    ["/app/profilo", "/app/impostazioni/account"],
    ["/en/app/profile", "/en/app/settings/account"],
  ]) {
    const moved = await routeResponse(loadProfile, path);
    expect(moved.status).toBe(302);
    expect(moved.headers.get("location")).toBe(target);
  }
  // Profilo e Sicurezza sono riunite in Account: i loro indirizzi, anche quelli delle email già
  // inviate, ci portano conservando la query.
  for (const [path, target] of [
    ["/app/impostazioni/profilo", "/app/impostazioni/account"],
    ["/en/app/settings/sicurezza?accesso=x", "/en/app/settings/account?accesso=x"],
  ]) {
    const moved = await routeResponse(loadSettings, path, {
      cookie: seller.cookie,
      params: { sezione: path.includes("profilo") ? "profilo" : "sicurezza" },
    });
    expect(moved.status).toBe(301);
    expect(moved.headers.get("location")).toBe(target);
  }
  const loaded = await routeData(loadSettings, "/en/app/settings/account", {
    cookie: seller.cookie,
    params: { sezione: "account" },
  });
  expect(loaded).toMatchObject({
    page: {
      section: "account",
      account: {
        name: "Utente Sintetico",
        email: "profilo@example.invalid",
        profile: syntheticProfile,
      },
    },
  });

  const save = (fields: Record<string, string>, origin: string | null = testOrigin) =>
    callRoute(settingsAction, "/app/impostazioni/account", {
      cookie: seller.cookie,
      origin,
      fields: { intent: "profile", ...fields },
    });

  for (const origin of ["https://esempio.invalid", null]) {
    const foreign = await save({ nome: "Altro", cognome: "Nome" }, origin).catch(
      (response: Response) => response,
    );
    expect((foreign as Response).status, String(origin)).toBe(403);
  }
  const invalid = await save({ nome: " ", cognome: "Nome" });
  expect((invalid as { init: ResponseInit }).init.status).toBe(400);

  expect(
    await save({ nome: "Nuovo", cognome: "Nome", tipo: "azienda", ragione_sociale: "Ditta" }),
  ).toEqual({ ok: true, notice: "Profilo aggiornato." });
  expect(await profileOf(seller.userId)).toEqual({
    first_name: "Nuovo",
    last_name: "Nome",
    account_type: "business",
    company_name: "Ditta",
  });
  const user = await env.DB.prepare('SELECT name FROM "user" WHERE id = ?')
    .bind(seller.userId)
    .first();
  expect(user).toEqual({ name: "Nuovo Nome" });
});
