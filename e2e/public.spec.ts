import { webAnalyticsCollector, webAnalyticsScript } from "../app/web-analytics";
import { expect, test, pagePath } from "./fixtures";

test(
  "radice pubblica, accesso e area riservata senza sessione né cache",
  { tag: "@smoke" },
  async ({ request }) => {
    for (const prefix of ["", "/en"]) {
      // Sito e accesso rispondono all'anonimo; nessuna risposta del Worker resta in cache.
      for (const path of [prefix || "/", pagePath(prefix, "/accesso")]) {
        const response = await request.get(path, { maxRedirects: 0 });
        expect(response.status()).toBe(200);
        expect(response.headers()["cache-control"]).toBe("no-store");
        // Fuori dalla produzione nessuna pagina è indicizzabile.
        expect(response.headers()["x-robots-tag"]).toBe("noindex, nofollow");
      }
      // L'area riservata rimanda all'accesso, senza seguire un redirect esterno.
      for (const path of [
        "/app/ordini",
        "/app/negozi",
        "/app/negozi/collega",
        "/app/impostazioni/account",
      ]) {
        const response = await request.get(
          `${pagePath(prefix, path)}?redirectTo=https://example.invalid`,
          { maxRedirects: 0 },
        );
        expect(response.status()).toBe(302);
        expect(response.headers().location).toMatch(
          new RegExp(`^${pagePath(prefix, "/accesso")}(?:\\?|$)`),
        );
        expect(response.headers()["cache-control"]).toBe("no-store");
      }
    }
    const robots = await request.get("/robots.txt");
    expect(await robots.text()).toBe("User-agent: *\nDisallow: /\n");
  },
);

test("beacon delle statistiche soltanto sulle pagine pubbliche, ammesso dalla CSP", async ({
  page,
  browserErrors,
}) => {
  test.skip(Boolean(process.env.E2E_BASE_URL), "Il token sintetico esiste soltanto in locale.");
  const beacon = page.locator(`script[src="${webAnalyticsScript}"]`);
  const loaded = page.waitForResponse(webAnalyticsScript);
  await page.goto("/prezzi");
  expect((await loaded).status()).toBe(200);
  expect(JSON.parse((await beacon.getAttribute("data-cf-beacon")) ?? "{}")).toEqual({
    token: "local-web-analytics-token",
    spa: false,
  });
  // Fuori dalla rete Cloudflare il beacon invia alla raccolta, che la CSP deve ammettere.
  await page.evaluate(
    (collector) => fetch(`${collector}/cdn-cgi/rum`, { method: "POST", mode: "no-cors" }),
    webAnalyticsCollector,
  );
  expect(browserErrors).toEqual([]);
  for (const path of ["/accesso", "/anteprima/ordini"]) {
    await page.goto(path);
    await expect(beacon).toHaveCount(0);
  }
  // La demo è una pagina pubblica: conta le visite come il sito.
  await page.goto("/demo/ordini");
  await expect(beacon).toHaveCount(1);
});

test("barra del sito su due righe da smartphone e lingua sulla stessa pagina", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/prezzi");
  const bar = page.getByRole("banner");
  await expect(bar.getByRole("link", { name: "Prezzi" })).toHaveAttribute("aria-current", "page");
  await expect(bar.getByRole("link", { name: "Accedi" })).toHaveAttribute(
    "href",
    /^\/accesso\?via=direct%3A%2Fprezzi$/u,
  );
  await bar.getByRole("link", { name: "English" }).click();
  await expect(page).toHaveURL(/\/en\/pricing$/u);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Pricing for eBay buyers’ tax codes (Codice Fiscale)",
  );

  // Sotto i 1024 px le pagine stanno in una seconda riga sempre visibile, senza menu da aprire.
  const pages = bar.getByRole("navigation", { name: "Site pages" });
  await page.setViewportSize({ width: 768, height: 900 });
  // Le voci nascoste escono dai ruoli: resta soltanto la seconda riga, sotto il logo. Durante il
  // ridimensionamento le due righe possono essere visibili insieme per un frame.
  await expect(pages).toHaveCount(1);
  await expect.poll(async () => (await pages.boundingBox())?.y).toBeGreaterThan(50);
  await expect(bar.getByRole("link", { name: "Sign in" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 360, height: 780 });
  await expect(pages.getByRole("link")).toHaveText([
    "Features",
    "Demo",
    "Pricing",
    "Security",
    "FAQ",
    "Guides",
  ]);
  // «Sign in» e «Start for free» restano a ogni larghezza; la lingua mostra soltanto l'altra.
  await expect(bar.getByRole("link", { name: "Start for free" })).toBeVisible();
  await expect(bar.getByRole("link", { name: "Sign in" })).toBeVisible();
  // Il nome accessibile inizia con il codice visibile.
  await expect(bar.getByRole("link", { name: "IT Italiano", exact: true })).toHaveText("IT");
  await expect(bar.getByRole("link", { name: "English" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // Sotto i 360 px la lingua passa nel footer.
  await page.setViewportSize({ width: 320, height: 780 });
  await expect(bar.getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(bar.getByRole("link", { name: "Italiano" })).toBeHidden();
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Italiano" })).toBeVisible();
  // Anche a 320 px le sei pagine stanno nella seconda riga.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 360, height: 780 });
  await pages.getByRole("link", { name: "FAQ" }).click();
  await expect(page).toHaveURL(/\/en\/faq$/u);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Frequently asked questions");

  await page.goto("/");
  await page.getByRole("link", { name: "Guarda la demo" }).click();
  await expect(page).toHaveURL(/\/demo\/ordini$/u);
  await expect(page.getByRole("heading", { name: "Ordini", level: 1 })).toBeVisible();
});

test("dalla Guida la demo mostra gli Ordini di esempio e porta la provenienza all'iscrizione", async ({
  page,
  browserErrors,
}) => {
  const guide = "/guide/partita-iva-acquirente-ebay";
  // Arrivo da un link pubblicato con l'etichetta: la prima pagina è la Guida.
  const signUp = `/accesso?registrati&via=${encodeURIComponent(`github:${guide}`)}`;
  await page.goto(`${guide}?via=github`);
  const invite = page.getByRole("region", { name: "Il Codice Fiscale accanto a ogni ordine" });
  await expect(invite.getByRole("link", { name: "Inizia gratis" })).toHaveAttribute("href", signUp);
  await invite.getByRole("link", { name: "Guarda la demo" }).click();
  // La provenienza esce dalla barra dell'indirizzo e resta a `Inizia gratis`.
  await expect(page).toHaveURL(/\/demo\/ordini$/u);
  await expect(page).toHaveTitle("Ordini | Demo | FiscalBay");
  await expect(page.getByText("Demo con dati di esempio")).toBeVisible();
  await expect(page.getByText("RSSMRA80A41H501Y").first()).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Copia Codice Fiscale: ordine 27-10293-84756" }),
  ).toBeVisible();
  const navigation = page.getByRole("navigation", { name: "Navigazione principale" }).first();
  await expect(navigation.getByRole("link")).toHaveText(["Ordini", "Negozi eBay"]);
  await navigation.getByRole("link", { name: "Negozi eBay" }).click();
  await expect(page).toHaveURL(/\/demo\/negozi$/u);
  await expect(page.getByRole("link", { name: "Inizia gratis" })).toHaveAttribute("href", signUp);
  expect(browserErrors).toEqual([]);
});

for (const width of [390, 1440]) {
  test(`dalla home alla guida principale, alla demo e all'iscrizione a ${width} px`, async ({
    page,
    browserErrors,
  }) => {
    const guide = "/guide/trovare-codice-fiscale-ordini-ebay";
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/?via=github");
    const guideLink = page.getByRole("link", {
      name: "Dove trovare il Codice Fiscale dell’acquirente eBay",
      exact: true,
    });
    await expect(guideLink).toHaveCount(1);
    await expect(guideLink).toBeInViewport();
    await guideLink.click();
    await expect(page).toHaveURL(new RegExp(`${guide}$`, "u"));
    const article = page.getByRole("article");
    const invite = article.getByRole("link", { name: "Guarda la demo", exact: true });
    await expect(invite).toHaveCount(1);
    const section = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Dove si trova", exact: true }) });
    await expect(
      section.getByText("Nella demo trovi ordini di esempio, senza registrarti."),
    ).toBeVisible();
    await expect(section.getByRole("link", { name: "Guarda la demo" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await invite.click();

    await expect(page).toHaveURL(/\/demo\/ordini$/u);
    await expect(page.getByRole("heading", { name: "Ordini", level: 1 })).toBeVisible();
    await expect(page.getByText("Demo con dati di esempio")).toBeVisible();
    const signUp = page.getByRole("link", { name: "Inizia gratis" });
    await expect(signUp).toHaveAttribute(
      "href",
      `/accesso?registrati&via=${encodeURIComponent("github:/")}`,
    );
    const opening = page.waitForResponse(
      (response) =>
        response.request().postData()?.includes("intent=apertura-registrazione") === true,
    );
    await signUp.click();
    await expect(page.getByRole("tabpanel", { name: "Crea account" })).toBeVisible();
    const counted = await opening;
    expect(counted.status()).toBe(204);
    expect(counted.request().postData()).toBe("intent=apertura-registrazione&origine=demo");
    expect(browserErrors).toEqual([]);
  });
}

test("distingue le aperture dirette del modulo da home e guide", async ({ page }) => {
  for (const [path, source] of [
    ["/", "home"],
    ["/guide/trovare-codice-fiscale-ordini-ebay", "guide"],
  ] as const) {
    await page.goto(path);
    const opening = page.waitForResponse(
      (response) =>
        response.request().postData()?.includes("intent=apertura-registrazione") === true,
    );
    await page
      .getByRole("main")
      .getByRole("link", { name: "Inizia gratis", exact: true })
      .first()
      .click();
    const counted = await opening;
    expect(counted.status()).toBe(204);
    expect(counted.request().postData()).toBe(`intent=apertura-registrazione&origine=${source}`);
  }
});

test("il documento di ogni pagina resta entro il peso previsto", async ({ request }) => {
  const budgets = [
    { limit: 100, pages: ["/", "/prezzi", "/funzionalita", "/faq"] },
    {
      limit: 180,
      pages: [
        "/anteprima/ordini",
        "/anteprima/negozi",
        "/anteprima/impostazioni",
        "/demo/ordini",
        "/demo/negozi",
      ],
    },
  ];
  for (const { limit, pages } of budgets)
    for (const path of pages) {
      const html = await (await request.get(path)).text();
      expect(html.length, path).toBeLessThanOrEqual(limit * 1024);
    }
});

test("font e testi della lingua partono con il documento", async ({ request }) => {
  for (const [path, language] of [
    ["/", "it"],
    ["/en", "en"],
  ] as const) {
    const html = await (await request.get(path)).text();
    expect(html).toMatch(/<link[^>]+rel="preload"[^>]+as="font"[^>]+inter-latin-wght-normal/u);
    expect(html).toMatch(new RegExp(`rel="modulepreload" href="/assets/copy-${language}-`, "u"));
  }
});

test("le Impostazioni portano la categoria aperta e completano le altre nella pagina", async ({
  page,
  request,
}) => {
  const waiting = /class="grid gap-6 min-h-64"/gu;
  const first = await (await request.get("/anteprima/impostazioni")).text();
  expect(first.match(waiting)?.length).toBeGreaterThan(3);
  // Aprendo l'ultima categoria il documento porta anche quelle che la precedono.
  const last = await (await request.get("/anteprima/impostazioni/supporto")).text();
  expect(last.match(waiting)).toBeNull();
  await page.goto("/anteprima/impostazioni");
  await expect(page.locator("section .min-h-64")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Supporto" }).getByRole("textbox")).not.toHaveCount(
    0,
  );
});

test("le pagine del sito mostrano le schermate reali nel tema e nella lingua della pagina", async ({
  page,
}) => {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/en/features");
    const card = page.getByRole("img", { name: /order card/u });
    await card.scrollIntoViewIfNeeded();
    await expect
      .poll(() => card.evaluate((image: HTMLImageElement) => image.currentSrc))
      .toMatch(new RegExp(`/site/scheda-en-${scheme}-672\\.webp\\?v=\\w+$`, "u"));
    await page.goto("/");
    const hero = page.getByRole("img", { name: /Elenco Ordini/u });
    await expect
      .poll(() => hero.evaluate((image: HTMLImageElement) => image.currentSrc))
      .toMatch(new RegExp(`/site/ordini-it-${scheme}-672\\.(?:avif|webp)\\?v=\\w+$`, "u"));
    // Sotto i 640 px la home usa la schermata degli Ordini per smartphone.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect
      .poll(() => hero.evaluate((image: HTMLImageElement) => image.currentSrc))
      // L'immagine del primo schermo arriva in AVIF, con il WebP per i browser che non lo leggono.
      .toMatch(new RegExp(`/site/ordini-mobile-it-${scheme}-400\\.(?:avif|webp)\\?v=\\w+$`, "u"));
  }
});
