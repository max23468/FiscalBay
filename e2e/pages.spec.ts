import AxeBuilder from "@axe-core/playwright";
import type { BrowserContext, Response } from "@playwright/test";

import { sourceParam } from "../app/signup-source";
import { webAnalyticsScript } from "../app/web-analytics";
import { expect, networkIdle, test, pagePath } from "./fixtures";
import { useLocalAccount } from "./local-account";
import { abortedDataRequest, pageCases, knownPagePath, expectedPageError } from "./page-cases";
import { testAccount } from "./test-account";

const remote = Boolean(process.env.E2E_BASE_URL);
const production = process.env.E2E_PRODUCTION === "1";
const matrix =
  process.env.E2E_MATRIX === "full"
    ? ([
        { width: 390, scheme: "light" },
        { width: 390, scheme: "dark" },
        { width: 768, scheme: "light" },
        { width: 768, scheme: "dark" },
        { width: 1280, scheme: "light" },
        { width: 1280, scheme: "dark" },
      ] as const)
    : process.env.E2E_MATRIX === "single"
      ? // Dopo il deploy: layout e temi sono già provati sullo stesso artefatto.
        ([{ width: 390, scheme: "dark" }] as const)
      : ([
          { width: 390, scheme: "dark" },
          { width: 1280, scheme: "light" },
        ] as const);

// Bordi dei breakpoint usati dai layout: 360 e 400 px, poi `sm`, `md`, `lg` e `xl`.
const breakpointEdges = [320, 359, 360, 399, 400, 639, 640, 767, 768, 1023, 1024, 1279, 1280];

const scenarios = production
  ? pageCases.filter(
      (scenario, index) =>
        !scenario.preview
        || pageCases.findIndex((entry) => entry.preview && entry.pattern === scenario.pattern)
          === index,
    )
  : pageCases;
// Sul dominio remoto l'accesso avviene una volta per worker: le visite riusano la sessione,
// l'accesso ripetuto resta provato dalla suite funzionale remota.
let remoteSession: Awaited<ReturnType<BrowserContext["cookies"]>> | undefined;

for (const scenario of scenarios) {
  for (const { width, scheme } of scenario.endpoint ? [matrix[0]] : matrix) {
    test(
      `${scenario.area}: ${scenario.path} ${scenario.role} ${width}px ${scheme}`,
      { tag: ["@pages", `@pages-${scenario.area}`, ...(scenario.remote ? ["@remote"] : [])] },
      async ({ page, context, baseURL, browserName }, info) => {
        // Una prova comprende visita, audit, ricarica e navigazione avanti/indietro.
        test.setTimeout(60_000);
        const checked = (description: string) =>
          info.annotations.push({ type: "check", description });
        info.annotations.push(
          { type: "route", description: scenario.pattern },
          {
            type: "expected",
            description: `HTTP ${production && scenario.preview ? 404 : scenario.status}; percorso ${scenario.redirect && !(production && scenario.preview) ? scenario.redirect : new URL(scenario.path, baseURL!).pathname}`,
          },
        );
        const admin = scenario.role.startsWith("admin");
        test.skip(
          remote && !production && admin,
          "Non applicabile: sessioni admin sintetiche soltanto nel database locale; MFA remota richiede prova autorizzata.",
        );
        test.skip(
          remote && !production && scenario.role === "member" && !process.env.E2E_ACCOUNT_PASSWORD,
          "Account di collaudo non disponibile: collaudo parziale.",
        );
        test.skip(
          production && scenario.role !== "anonymous",
          "Non applicabile: Production in sola lettura anonima, nessun account sintetico inserito.",
        );
        // Le richieste del collaudo remoto lasciano nei log del Worker le fasi superate; l'header
        // va solo al dominio collaudato, altrove farebbe fallire il preflight CORS.
        if (remote) {
          const origin = new URL(baseURL!).origin;
          await context.route(
            (url) => url.origin === origin,
            (route) =>
              route.continue({
                headers: {
                  ...route.request().headers(),
                  "x-fiscalbay-trace": "1",
                  // Prima dell'attivazione le visite vanno alla versione caricata senza traffico.
                  ...(process.env.E2E_VERSION_OVERRIDE
                    ? { "cloudflare-workers-version-overrides": process.env.E2E_VERSION_OVERRIDE }
                    : {}),
                },
              }),
          );
        }
        await page.setViewportSize({ width, height: 844 });
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        if (scenario.role !== "anonymous") {
          if (!remote) {
            await useLocalAccount(context, scenario.role, baseURL!);
          } else if (remoteSession) {
            await context.addCookies(remoteSession);
          } else {
            await page.goto("/accesso");
            const signIn = page.getByRole("tabpanel", { name: "Accedi" });
            await signIn.getByRole("textbox", { name: "Email" }).fill(testAccount.email);
            await signIn
              .getByRole("textbox", { name: "Password" })
              .fill(process.env.E2E_ACCOUNT_PASSWORD!);
            const started = Date.now();
            const [answer] = await Promise.all([
              page.waitForResponse(
                (response) =>
                  response.request().method() === "POST"
                  && /\/(?:accesso|sign-in)$/u.test(new URL(response.url()).pathname),
                { timeout: 30_000 },
              ),
              signIn.getByRole("button", { name: "Accedi", exact: true }).click(),
            ]);
            await expect(
              page,
              `Accesso: HTTP ${answer.status()} in ${Date.now() - started} ms`,
            ).toHaveTitle("Ordini | FiscalBay", { timeout: 15_000 });
            remoteSession = await context.cookies();
          }
        }
        if (scenario.endpoint) {
          const response = await context.request.get(scenario.path, {
            headers: process.env.E2E_VERSION_OVERRIDE
              ? { "cloudflare-workers-version-overrides": process.env.E2E_VERSION_OVERRIDE }
              : {},
          });
          if (process.env.E2E_EXPECTED_VERSION)
            expect(response.headers()["x-fiscalbay-version"]).toBe(
              process.env.E2E_EXPECTED_VERSION,
            );
          // L'anteprima non esiste in Production, nemmeno con i suoi endpoint.
          expect(response.status()).toBe(production && scenario.preview ? 404 : scenario.status);
          if (scenario.path.endsWith("/robots.txt")) {
            // In produzione chiude l'area riservata con la barra finale, così l'icona
            // `/apple-touch-icon.png` resta raggiungibile; altrove chiude tutto il dominio.
            expect(await response.text()).toMatch(
              production ? /^Disallow: \/app\/$/mu : /^User-agent: \*\nDisallow: \/\n/u,
            );
            checked("HTTP e robots.txt");
            return;
          }
          if (scenario.path.endsWith("/sitemap.xml")) {
            // Pagine canoniche dell'origine dell'app, senza Termini e Privacy `noindex`: la build
            // Production dichiara il proprio dominio anche quando la serve la preview locale.
            expect(response.headers()["content-type"]).toMatch(/^application\/xml/u);
            const xml = await response.text();
            const origin = production ? "https://fiscalbay.it" : baseURL;
            expect(xml).toContain(`<loc>${new URL("/prezzi", origin).href}</loc>`);
            expect(xml).not.toMatch(/termini|privacy/u);
            checked("HTTP e sitemap");
            return;
          }
          if (scenario.path.endsWith("/llms.txt")) {
            // Guida per gli assistenti AI con le pagine della sitemap dell'origine dell'app.
            expect(response.headers()["content-type"]).toMatch(/^text\/markdown/u);
            const text = await response.text();
            const origin = production ? "https://fiscalbay.it" : baseURL;
            expect(text).toMatch(/^# FiscalBay\n/u);
            expect(text).toContain(`(${new URL("/en/pricing", origin).href})`);
            checked("HTTP e llms.txt");
            return;
          }
          if (scenario.path.endsWith("/site.webmanifest")) {
            // Manifest dell'app installabile nella lingua dell'indirizzo, con la stessa identità.
            expect(response.headers()["content-type"]).toMatch(/^application\/manifest\+json/u);
            const english = scenario.path.startsWith("/en/");
            expect(await response.json()).toMatchObject({
              id: "/",
              lang: english ? "en" : "it",
              start_url: english ? "/en" : "/",
              display: "standalone",
            });
            checked("HTTP e manifest");
            return;
          }
          if (response.status() === 401) {
            // Senza sessione il badge dell'app installata non ha notifiche da contare.
            expect(await response.json()).toEqual({ unread: 0 });
            checked("HTTP e contratto JSON anonimo");
            return;
          }
          if (response.status() === 405) {
            expect(response.headers().allow).toBe("POST");
            checked("HTTP e metodo ammesso");
            return;
          }
          expect(await response.json()).toBeNull();
          checked("HTTP e contratto JSON anonimo");
          return;
        }
        const errors: string[] = [];
        const expectedStatus = production && scenario.preview ? 404 : scenario.status;
        const ownPage = new URL(scenario.path, baseURL!);
        const ownData = `${ownPage.pathname.replace(/\/$/u, "")}.data`;
        page.on("pageerror", (error) => {
          if (!abortedDataRequest(error, ownPage.origin)) errors.push(error.message);
        });
        // WebKit scrive in console anche i precaricamenti rifiutati da Cloudflare, ignorati qui
        // sotto come risposte: i loro messaggi si scartano alla fine, a risposte raccolte.
        const refusedPrefetches = new Set<string>();
        const resourceErrors: Array<{ text: string; url: string }> = [];
        page.on("console", (message) => {
          if (message.type() !== "error") return;
          const { url } = message.location();
          if (expectedPageError(message.text(), url, expectedStatus, ownPage)) return;
          // Trusted Types in sola osservazione: WebKit segnala anche le scritture degli strumenti
          // iniettati dalla prova, come axe, che non hanno un file di origine. Quelle dell'app ne
          // hanno sempre uno e restano errori.
          if (
            !url
            && message.text().startsWith("[Report Only]")
            && message.text().includes("require-trusted-types-for")
          )
            return;
          if (message.text().startsWith("Failed to load resource"))
            resourceErrors.push({ text: message.text(), url });
          else errors.push(message.text());
        });
        // Tornando su una pagina 404 il router richiede di nuovo i suoi dati con lo stesso esito.
        page.on("response", (response) => {
          const url = new URL(response.url());
          if (response.headers()["cf-speculation-refused"]) refusedPrefetches.add(response.url());
          if (
            response.request().resourceType() !== "document"
            && response.status() >= 400
            && url.origin === new URL(baseURL!).origin
            && !(url.pathname === ownData && response.status() === expectedStatus)
            // Cloudflare rifiuta i precaricamenti speculativi verso il Worker: la navigazione
            // reale carica comunque la pagina, quindi il rifiuto non è un errore visibile.
            && !response.headers()["cf-speculation-refused"]
          )
            errors.push(`Risorsa ${response.status()}: ${url.pathname}`);
        });
        const documents: Response[] = [];
        page.on("response", (response) => {
          if (response.request().isNavigationRequest() && response.frame() === page.mainFrame())
            documents.push(response);
        });
        const response = await page.goto(scenario.path);
        if (process.env.E2E_EXPECTED_VERSION)
          expect(response?.headers()["x-fiscalbay-version"]).toBe(process.env.E2E_EXPECTED_VERSION);
        expect(response?.status()).toBe(expectedStatus);
        if (scenario.redirect && !(production && scenario.preview))
          // In locale, con la sessione, il redirect arriva come navigazione del documento.
          await expect(page).toHaveURL((url) => url.pathname === scenario.redirect);
        else expect(new URL(page.url()).pathname).toBe(new URL(scenario.path, baseURL!).pathname);
        checked("HTTP e percorso/redirect");
        // Ogni documento ha la CSP con il proprio nonce, portato da tutti gli script inline:
        // una violazione comparirebbe anche fra gli errori della console raccolti sopra.
        // In locale il proxy della sessione trasforma un redirect in una pagina che cambia
        // indirizzo: conta l'ultimo documento caricato, non quello restituito da `goto`.
        const policy = (await documents.at(-1)!.allHeaders())["content-security-policy"] ?? "";
        const nonce = /'nonce-([^']+)'/u.exec(policy)?.[1];
        expect(policy).toContain("frame-ancestors 'none'");
        expect(nonce).toBeTruthy();
        const nonces = await page
          .locator("script:not([src]):not([type='application/ld+json'])")
          .evaluateAll((scripts) => scripts.map((script) => (script as HTMLScriptElement).nonce));
        expect(nonces.length).toBeGreaterThan(0);
        expect(new Set(nonces)).toEqual(new Set([nonce]));
        // Lo script con versione nel percorso è quello che Cloudflare inserisce da sé quando il
        // sito Web Analytics della zona raccoglie: finirebbe anche in accesso e area.
        expect(
          await page.locator(`script[src^="${webAnalyticsScript}/"]`).count(),
          "Beacon inserito da Cloudflare: spegnere la raccolta del sito Web Analytics della zona",
        ).toBe(0);
        checked("CSP e nonce degli script");
        await expect(page).toHaveTitle(/ \| FiscalBay$/);
        await expect(page.locator("main")).toBeVisible();
        await expect(page.getByRole("heading").first()).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute(
          "lang",
          scenario.path.startsWith("/en") ? "en" : "it",
        );
        await expect(page.locator("vite-error-overlay")).toHaveCount(0);
        const modal = scenario.dialog && !(production && scenario.preview);
        if (modal) await expect(page.getByRole("dialog")).toBeVisible();
        checked("titolo, contenuto e lingua");
        await page.evaluate(() => document.fonts.ready);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        ).toBe(true);
        // I layout cambiano ai bordi dei breakpoint: una sola combinazione per pagina li prova
        // tutti, così uno scorrimento orizzontale fra le larghezze della matrice emerge nella PR.
        if (width === matrix[0].width && scheme === matrix[0].scheme) {
          const overflowing: number[] = [];
          // I pannelli richiudibili si misurano aperti: il loro contenuto non deve uscire.
          await page.evaluate(() =>
            document.querySelectorAll("details").forEach((details) => (details.open = true)),
          );
          for (const edge of breakpointEdges) {
            await page.setViewportSize({ width: edge, height: 844 });
            // Le media query si aggiornano al frame successivo al ridimensionamento.
            await page.evaluate(
              () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
            );
            if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1))
              overflowing.push(edge);
          }
          await page.setViewportSize({ width, height: 844 });
          expect(overflowing, "Scorrimento orizzontale alle larghezze").toEqual([]);
        }
        // Le immagini sotto la piega si caricano tardi: qui si caricano tutte, così una rotta emerge.
        await page.locator("img").evaluateAll((images) =>
          Promise.all(
            images.map((image) => {
              (image as HTMLImageElement).loading = "eager";
              return (image as HTMLImageElement).decode().catch(() => undefined);
            }),
          ),
        );
        // Un'immagine lontana dalla piega comincia a scaricarsi soltanto quando diventa eager: il
        // controllo ne aspetta l'arrivo invece di guardarla nello stesso istante.
        await expect
          .poll(() =>
            page
              .locator("img")
              .evaluateAll((images) =>
                images.every(
                  (image) =>
                    (image as HTMLImageElement).complete
                    && (image as HTMLImageElement).naturalWidth > 0,
                ),
              ),
          )
          .toBe(true);
        const links = await page
          .getByRole("link")
          .evaluateAll((elements) => elements.map((element) => element.getAttribute("href")));
        // Solo destinazioni navigabili: nessun schema eseguibile o dati incorporati.
        expect(
          links.every(
            (href) =>
              href !== null
              && href !== ""
              && ["http:", "https:", "mailto:", "tel:"].includes(
                new URL(href, page.url()).protocol,
              ),
          ),
        ).toBe(true);
        for (const href of links) {
          const url = new URL(href!, page.url());
          if (url.origin === new URL(baseURL!).origin)
            expect(
              knownPagePath(url.pathname),
              `Collegamento interno senza route: ${url.pathname}`,
            ).toBe(true);
        }
        checked("font, layout, immagini e collegamenti interni");
        // I primi elementi raggiunti con la tastiera mostrano il focus: contorno o anello.
        const unmarked: string[] = [];
        for (let stop = 0; stop < 6; stop++) {
          await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
          const focus = await page.evaluate(() => {
            const element = document.activeElement;
            if (!element || element === document.body) return null;
            const style = getComputedStyle(element);
            const outline =
              style.outlineStyle !== "none"
              && parseFloat(style.outlineWidth) > 0
              && !/rgba\([^)]*,\s*0\)|transparent/u.test(style.outlineColor);
            const ring = style.boxShadow !== "none";
            return {
              visible: outline || ring,
              name: `${element.tagName.toLowerCase()} ${element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 40) ?? ""}`,
            };
          });
          if (stop === 0) expect(focus, "Nessun elemento raggiunto con Tab").not.toBeNull();
          if (!focus) break;
          if (!focus.visible) unmarked.push(focus.name);
        }
        expect(unmarked, "Focus senza indicatore visibile").toEqual([]);
        // Con il movimento ridotto restano soltanto dissolvenze e cambi di colore: nessuna
        // animazione o transizione sposta, scala o ridimensiona.
        expect(
          await page.evaluate(() => {
            const still = new Set([
              "offset",
              "easing",
              "composite",
              "computedOffset",
              "opacity",
              "visibility",
              "color",
              "backgroundColor",
              "borderColor",
              "borderTopColor",
              "borderRightColor",
              "borderBottomColor",
              "borderLeftColor",
              "outlineColor",
              "boxShadow",
              "textDecorationColor",
              "fill",
              "stroke",
            ]);
            return document
              .getAnimations()
              .filter((animation) => animation.playState === "running")
              .filter((animation) => Number(animation.effect?.getComputedTiming().duration) > 1)
              .flatMap((animation) =>
                ((animation.effect as KeyframeEffect | null)?.getKeyframes() ?? []).flatMap(
                  (frame) => Object.keys(frame).filter((property) => !still.has(property)),
                ),
              );
          }),
          "Movimento con il movimento ridotto",
        ).toEqual([]);
        checked("focus visibile e movimento ridotto");
        // Le dissolvenze restano anche con il movimento ridotto: il contrasto si misura a
        // comparsa conclusa, escluse le animazioni continue come lo scheletro.
        await page.evaluate(() =>
          Promise.all(
            document
              .getAnimations()
              .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
              .map((animation) => animation.finished.catch(() => undefined)),
          ),
        );
        const accessibility = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(
          // Base UI usa sentinelle invisibili role=button per intercettare il cursore
          // VoiceOver in WebKit. Non sono comandi: il nome non descriverebbe un'azione.
          // Si esclude soltanto questa regola sulle sentinelle, mai i comandi reali.
          accessibility.violations
            .map(({ id, nodes }) => ({
              id,
              targets: nodes
                .filter(
                  ({ target }) =>
                    !(
                      browserName === "webkit"
                      && id === "aria-command-name"
                      && target.every(
                        (selector) =>
                          typeof selector === "string"
                          && selector.startsWith("span[")
                          && selector.includes("[data-base-ui-focus-guard"),
                      )
                    ),
                )
                .map(({ target }) => target),
            }))
            .filter(({ targets }) => targets.length > 0),
        ).toEqual([]);
        checked("axe WCAG 2.2 A/AA");
        if (scenario.role === "admin-verify") {
          await expect(page.getByRole("button", { name: /passkey/i })).toBeVisible();
          checked("secondo fattore richiesto per admin");
        }
        if (scenario.role === "member" && scenario.area === "orders" && scenario.status === 200) {
          await expect(page.getByText(testAccount.taxCodes.unlocked).first()).toBeVisible();
          expect(await page.content()).not.toContain(testAccount.taxCodes.locked);
          checked("dato sbloccato presente e dato bloccato assente dall'HTML");
        }
        const before = page.url();
        // La scoperta delle route termina prima di interromperla con un'altra navigazione.
        await networkIdle(page);
        const reload = await page.reload();
        expect(reload?.status()).toBe(expectedStatus);
        await expect(page.locator("main")).toBeVisible();
        if (modal) await expect(page.getByRole("dialog")).toBeVisible();
        checked("ricarica");
        await networkIdle(page);
        // Con la sessione la radice porta agli Ordini: la pagina iniziale è quella dell'app.
        const prefix = scenario.path.startsWith("/en") ? "/en" : "";
        const home =
          scenario.role === "anonymous" ? prefix || "/" : pagePath(prefix, "/app/ordini");
        // Dopo l'idratazione i link del sito portano la provenienza (`?via=`): il logo si riconosce
        // con e senza, altrimenti il clic attenderebbe un link che ha appena cambiato indirizzo.
        const homeLink = page
          .locator(`a[href="${home}"], a[href^="${home}?${sourceParam}="]`)
          .first();
        // I pannelli dichiarati dal catalogo coprono i collegamenti sotto: l'assenza prima
        // dell'idratazione non rende navigabile il logo.
        // Gli Ordini aggiungono all'indirizzo soltanto l'istantanea dell'elenco; la home arriva con
        // la provenienza, che toglie dalla barra dopo l'idratazione.
        const atHome = (url: URL) =>
          url.pathname === new URL(home, baseURL!).pathname
          && [...url.searchParams.keys()].every((key) => key === "vista" || key === sourceParam);
        if (!modal && (await homeLink.isVisible()) && new URL(before).pathname !== home) {
          // Un'attivazione arrivata dopo la ricarica ma prima dell'idratazione si perde: si ripete.
          // Il logo si attiva da tastiera: il puntatore sopra il link avvierebbe il precaricamento
          // delle regole di speculazione, che Chromium esegue fuori dall'instradamento della prova e
          // quindi senza l'override di versione; prima dell'attivazione in Production la home
          // arriverebbe dalla versione attiva, con risorse che quella caricata non ha.
          // Sotto carico la home può arrivare dopo l'attesa: un nuovo Invio sul logo della home,
          // che dopo l'idratazione porta `?via=`, aggiungerebbe una seconda voce e Indietro resterebbe
          // sulla home. Si ripete soltanto finché la pagina non è arrivata.
          await expect(async () => {
            if (!atHome(new URL(page.url()))) {
              await homeLink.focus();
              await page.keyboard.press("Enter");
            }
            await expect(page).toHaveURL(atHome, { timeout: 2_000 });
          }).toPass();
          await networkIdle(page);
          await page.goBack();
          await expect(page).toHaveURL(before);
          await networkIdle(page);
          await page.goForward();
          await expect(page).toHaveURL(atHome);
          await networkIdle(page);
          await page.goBack();
          await expect(page).toHaveURL(before);
          await networkIdle(page);
          checked("navigazione interna, indietro e avanti");
        } else {
          info.annotations.push({
            type: "omission",
            description:
              "Navigazione interna non applicabile: pagina iniziale, collegamento iniziale assente o coperto da un pannello modale.",
          });
        }
        // Con il pannello di un ordine aperto la barra superiore resta sotto la velatura modale.
        if (
          scenario.role === "member"
          && scenario.area === "orders"
          && scenario.status === 200
          && !scenario.dialog
        ) {
          // La barra superiore trova il codice sbloccato e non quello da sbloccare; la query
          // resta fuori dall'indirizzo.
          const searchFor = async (query: string) => {
            const search = page.getByRole("searchbox", { name: /Cerca ordini|Search orders/u });
            const opener = page.getByRole("button", { name: /^(Cerca ordini|Search orders)$/u });
            const sheet = await opener.isVisible();
            // Sugli schermi stretti il campo si apre dal pulsante della barra: un tocco arrivato
            // prima dell'idratazione non apre il foglio, quindi si ripete finché il campo è pronto.
            await expect(async () => {
              if (!(await search.isVisible())) await opener.click({ timeout: 2_000 });
              await expect(search).toBeEditable({ timeout: 2_000 });
            }).toPass({ timeout: 20_000 });
            await search.fill(query);
            await search.press("Enter");
            // Il foglio si chiude quando arriva la risposta della ricerca e resta visibile durante
            // l'animazione di uscita: la ricerca seguente riparte soltanto a foglio chiuso, o il
            // campo trovato ancora visibile sparirebbe sotto `fill`.
            if (sheet) await expect(search).toBeHidden({ timeout: 15_000 });
          };
          await searchFor(testAccount.taxCodes.unlocked);
          // L'indirizzo cambia dopo due richieste in sequenza, la ricerca e i dati dell'elenco:
          // sul dominio remoto possono superare insieme i 5 secondi predefiniti.
          await expect(page).toHaveURL(
            new RegExp(
              `${pagePath(prefix, "/app/ordini")}\\?ricerca=[\\w-]+(?:[?&]vista=[0-9a-z]+)?$`,
              "u",
            ),
            { timeout: 15_000 },
          );
          expect(page.url()).not.toContain(testAccount.taxCodes.unlocked);
          await expect(page.getByText(testAccount.taxCodes.unlocked).first()).toBeVisible();
          await searchFor(testAccount.taxCodes.locked);
          await expect(page.getByRole("article")).toHaveCount(0, { timeout: 15_000 });
          expect(page.url()).not.toContain(testAccount.taxCodes.locked);
          checked("ricerca sui soli valori autorizzati, query fuori dall'indirizzo");
        }
        expect([
          ...errors,
          ...resourceErrors
            .filter(({ url }) => !refusedPrefetches.has(url))
            .map(({ text }) => text),
        ]).toEqual([]);
        checked("JavaScript, idratazione e risorse senza errori");
      },
    );
  }
}
