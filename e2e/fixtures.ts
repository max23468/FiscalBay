import { setTimeout as delay } from "node:timers/promises";

import { test as base, type BrowserContext, type Page, type Request } from "@playwright/test";

import { webAnalyticsCollector, webAnalyticsScript } from "../app/web-analytics";
import {
  createLocalIdentity,
  localOrigin,
  localRequestHeaders,
  useLocalAccount,
  writeLocalDatabase,
} from "./local-account";
import { abortedDataRequest } from "./page-cases";

export { expect } from "@playwright/test";

export { pagePath } from "./page-cases";

interface Traffic {
  pending: Set<Request>;
  /** Istante di partenza di ogni richiesta aperta. */
  started: Map<Request, number>;
  /** Navigazione del frame principale non ancora confermata da un nuovo documento. */
  navigation: Request | null;
  changed: number;
}

const traffic = new WeakMap<BrowserContext, WeakMap<Page, Traffic>>();

/**
 * Frame della richiesta; null per quelle del service worker e per la navigazione che apre una nuova
 * scheda, partita prima che il frame esista: la nuova pagina si osserva dal suo documento.
 */
function frameOf(request: Request) {
  if (request.serviceWorker()) return null;
  try {
    return request.frame();
  } catch {
    return null;
  }
}

/**
 * Un caricamento `.data` senza risposta dopo questo tempo è stato annullato: dopo il redirect dalla
 * radice agli Ordini Chromium annulla quello del documento lasciato senza riportarne la fine, e
 * nessun caricamento o documento successivo lo chiude. Il Worker lo vede annullato dal browser
 * entro un paio di secondi.
 */
const abandonedDataMilliseconds = 10_000;

/** Dati di una navigazione del router: un solo caricamento per volta. */
const dataRequest = (request: Request) =>
  request.method() === "GET" && new URL(request.url()).pathname.endsWith(".data");

/**
 * Osserva le richieste delle pagine del contesto per `networkIdle`. Il contesto della prova lo è
 * già; un contesto creato nella prova va osservato prima di aprirne le pagine.
 */
export function watchNetwork(context: BrowserContext) {
  if (traffic.has(context)) return;
  const pages = new WeakMap<Page, Traffic>();
  traffic.set(context, pages);
  const state = (page: Page) => {
    let current = pages.get(page);
    if (!current) {
      current = { pending: new Set(), started: new Map(), navigation: null, changed: Date.now() };
      pages.set(page, current);
      const tracked = current;
      // Come in Playwright, il nuovo documento chiude le richieste del precedente: Chromium non
      // ne riporta sempre la fine, per esempio di un modulo caricato mentre si lascia la pagina.
      // Conta l'arrivo all'indirizzo richiesto, non un cambio di cronologia nel frattempo.
      page.on("framenavigated", (frame) => {
        const target = tracked.navigation?.url();
        if (frame !== page.mainFrame() || frame.url().split("#")[0] !== target) return;
        tracked.pending = new Set(
          [...tracked.pending].filter((request) => request === tracked.navigation),
        );
        tracked.navigation = null;
        tracked.changed = Date.now();
      });
    }
    return current;
  };
  for (const page of context.pages()) state(page);
  context.on("page", state);
  context.on("request", (request) => {
    const frame = frameOf(request);
    if (!frame) return;
    const current = state(frame.page());
    if (request.isNavigationRequest() && frame === frame.page().mainFrame())
      current.navigation = request;
    // Una navigazione interna annulla i dati di quella precedente, e Chromium non ne riporta
    // sempre la fine: un caricamento `.data` più recente supera quelli ancora aperti.
    if (dataRequest(request))
      for (const previous of current.pending)
        if (dataRequest(previous)) current.pending.delete(previous);
    current.pending.add(request);
    current.started.set(request, Date.now());
    current.changed = Date.now();
  });
  const done = (request: Request) => {
    const frame = frameOf(request);
    if (!frame) return;
    const current = state(frame.page());
    if (current.pending.delete(request)) current.changed = Date.now();
  };
  context.on("requestfinished", done);
  context.on("requestfailed", done);
}

/**
 * Rete ferma e pagina idratata: dopo `load`, nessuna richiesta della pagina in corso per 500 ms.
 * Sostituisce `waitForLoadState("networkidle")`, che Playwright ritira all'evento `load` se è
 * scattato prima e nel frattempo sono partite richieste, senza poi riarmarlo: su WebKit lento
 * accade con i testi della lingua importati da `entry.client` prima dell'idratazione, e l'attesa
 * non finisce più. La rete ferma non basta per un clic: un pulsante ancora senza React lo perde.
 */
export async function networkIdle(page: Page) {
  await networkQuiet(page);
  // Con gli script dell'app, React prende il corpo della pagina soltanto a idratazione conclusa.
  await page.waitForFunction(
    () =>
      !document.querySelector('script[type="module"]')
      || Object.keys(document.body).some((key) => key.startsWith("__reactProps$")),
  );
}

async function networkQuiet(page: Page) {
  const pages = traffic.get(page.context());
  if (!pages) throw new Error("Rete del contesto non osservata: chiamare watchNetwork(context).");
  await page.waitForLoadState("load");
  for (;;) {
    const current = pages.get(page);
    if (current)
      for (const request of current.pending)
        if (
          dataRequest(request)
          && Date.now() - (current.started.get(request) ?? Date.now()) >= abandonedDataMilliseconds
        ) {
          current.pending.delete(request);
          current.changed = Date.now();
        }
    if (!current || (current.pending.size === 0 && Date.now() - current.changed >= 500)) return;
    // Le richieste ancora aperte dicono quale attesa non finisce; la query resta fuori.
    if (page.isClosed()) {
      const open = [...current.pending].map(
        (request) => `${request.method()} ${request.url().split("?")[0]}`,
      );
      throw new Error(
        `Pagina chiusa durante l'attesa della rete: ${open.join(", ") || "nessuna"}.`,
      );
    }
    await delay(50);
  }
}

const escapedLocalOrigin = localOrigin.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
// Le risorse statiche non leggono `cf-connecting-ip`: escluderle dalla route evita decine di
// round-trip `allHeaders` e `fallback` per ogni pagina sul NetworkProcess di WebKit.
const localDynamicRoute = new RegExp(
  `^${escapedLocalOrigin}/(?!(?:assets|images|fonts|icons)/)[^?]*?(?<!\\.(?:js|css|woff2?|svg|png|jpe?g|webp|ico|webmanifest))(?:\\?|$)`,
  "u",
);

/**
 * Errori raccolti dalla pagina della prova: `pageErrors` le sole eccezioni non gestite,
 * `browserErrors` anche i messaggi `console.error`. I listener partono solo se la prova li usa.
 */
export const test = base.extend<{
  pageErrors: string[];
  browserErrors: string[];
  localIdentity: Awaited<ReturnType<typeof createLocalIdentity>>;
}>({
  localIdentity: async ({ context, baseURL }, use) => {
    const identity = await createLocalIdentity();
    try {
      await useLocalAccount(context, "member", baseURL!, identity.token);
      await use(identity);
    } finally {
      await writeLocalDatabase(`DELETE FROM workspaces WHERE id = '${identity.token}';
        DELETE FROM "user" WHERE id = '${identity.token}';`);
    }
  },
  // Le rotte simulate di una prova non sopravvivono alla chiusura del contesto.
  context: async ({ context }, use) => {
    // I tentativi voluti non consumano le soglie delle altre prove o dei retry. L'intestazione
    // riguarda soltanto il Worker locale, anche quando la pagina carica servizi esterni.
    if (!process.env.E2E_BASE_URL) {
      await context.route(localDynamicRoute, async (route) =>
        route.fallback({
          headers: localRequestHeaders(context, await route.request().allHeaders()),
        }),
      );
    }
    watchNetwork(context);
    // Il collaudo dei domini reali non conta come visita nelle statistiche del sito.
    await context.route(`${webAnalyticsScript}*`, (route) =>
      route.fulfill({ contentType: "text/javascript", body: "" }),
    );
    await context.route(`${webAnalyticsCollector}/**`, (route) => route.fulfill({ status: 204 }));
    await use(context);
    await context.unrouteAll({ behavior: "ignoreErrors" });
  },
  pageErrors: async ({ page, baseURL }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => {
      if (!baseURL || !abortedDataRequest(error, new URL(baseURL).origin))
        errors.push(error.message);
    });
    await use(errors);
  },
  browserErrors: async ({ page, pageErrors }, use) => {
    page.on("console", (message) => {
      if (message.type() === "error") pageErrors.push(message.text());
    });
    await use(pageErrors);
  },
});

/** Prove che creano dati sintetici: sul dominio remoto non si eseguono. */
export function localOnly() {
  test.skip(
    Boolean(process.env.E2E_BASE_URL),
    "Prove con dati sintetici soltanto sul database locale.",
  );
}
