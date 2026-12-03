import { readFile } from "node:fs/promises";

import type { Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";

import { areas, clickHydrated, enter, noPageOverflow, open } from "./components";
import { expect, localOnly, networkIdle, test, watchNetwork, pagePath } from "./fixtures";
import { localPassword, useLocalAccount, writeLocalDatabase } from "./local-account";
import { bellName } from "./page-cases";

test.describe("area reale", () => {
  localOnly();

  test("impostazioni reali: tema, fuso, lingua, modello e campanella restano dopo la ricarica", async ({
    page,
    context,
    baseURL,
    browserName,
    pageErrors: errors,
  }, testInfo) => {
    test.setTimeout(60_000);
    await useLocalAccount(
      context,
      "member",
      baseURL!,
      `preferences-${browserName}-${testInfo.retry}`,
    );
    await page.goto("/app/impostazioni/aspetto");
    await networkIdle(page);
    const categories = page.getByRole("navigation", { name: "Categorie" });
    await expect(categories.getByRole("link")).toHaveCount(8);
    await expect(categories.getByRole("link", { name: /Esportazione/u })).toHaveCount(1);

    const saved = () =>
      page.waitForResponse(
        (response) =>
          response.request().method() === "POST" && response.url().includes("/app/impostazioni"),
      );
    // Dopo un salvataggio la pagina rilegge i propri dati: una ricarica che la interrompe fa
    // segnalare a WebKit la lettura annullata come errore della pagina.
    const reread = () =>
      page.waitForResponse(
        (response) =>
          response.request().method() === "GET"
          && new URL(response.url()).pathname.endsWith("/app/impostazioni/aspetto.data"),
      );
    let save = saved();
    await page.getByRole("radio", { name: "Scuro", exact: true }).check();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect((await save).status()).toBe(200);
    const zone = page.getByRole("combobox", { name: "Fuso orario" });
    await zone.click();
    save = saved();
    let settled = reread();
    await page.getByRole("option", { name: "New York (Stati Uniti)" }).click();
    expect((await save).status()).toBe(200);
    await settled;
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(zone).toContainText("New York (Stati Uniti)");

    // Il modello non salvato protegge l'uscita dalla pagina, non il passaggio fra categorie.
    const template = page.getByRole("textbox", { name: "Italiano", exact: true });
    await template.fill("Ciao, per l'ordine {ordine} ci serve il Codice Fiscale.");
    await page.getByRole("link", { name: "Negozi eBay" }).first().click();
    const leave = page.getByRole("alertdialog");
    await expect(leave).toContainText("modifiche non salvate");
    await leave.getByRole("button", { name: "Continua a modificare" }).click();
    await expect(page).toHaveURL(/\/app\/impostazioni\/aspetto$/u);
    const templateSection = page.locator('section[aria-labelledby="settings-messaggio"]');
    settled = reread();
    await templateSection.getByRole("button", { name: "Salva", exact: true }).click();
    await expect(templateSection.getByText("Salvato", { exact: true })).toBeVisible();
    await settled;
    await page.reload();
    await expect(template).toHaveValue("Ciao, per l'ordine {ordine} ci serve il Codice Fiscale.");
    // La campanella segnala il negozio da ricollegare e ricorda la lettura. Dopo ogni ricarica il
    // valore arriva già dal server: un clic prima dell'idratazione andrebbe perso.
    const bell = page.getByRole("button", { name: bellName("it", 1) });
    await clickHydrated(bell);
    const dialog = page.getByRole("dialog", { name: "Notifiche" });
    await expect(dialog).toContainText("Negozio preferenze: la sincronizzazione è sospesa.");
    // Una lettura che il server non registra torna da leggere.
    await page.route("**/api/v1/notifications", (route) => route.fulfill({ status: 503 }));
    await dialog.getByRole("button", { name: "Segna tutte come lette" }).click();
    await expect(page.getByRole("button", { name: bellName("it", 1) })).toBeVisible();
    await page.unroute("**/api/v1/notifications");
    const read = page.waitForResponse((response) =>
      response.url().endsWith("/api/v1/notifications"),
    );
    await dialog.getByRole("button", { name: "Segna tutte come lette" }).click();
    expect((await read).status()).toBe(200);
    await page.keyboard.press("Escape");
    await page.reload();
    await expect(page.getByRole("button", { name: "Notifiche", exact: true })).toBeVisible();

    // Eliminata, la notifica esce dalla campanella; «Annulla», anche subito, la riporta sul
    // server, e un'eliminazione resta dopo una nuova lettura della pagina.
    await clickHydrated(page.getByRole("button", { name: "Notifiche", exact: true }));
    const dismiss = dialog.getByRole("button", { name: "Elimina notifica: Collegamento scaduto" });
    const restored = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/notifications")
        && Boolean(response.request().postData()?.includes("restore")),
    );
    await dismiss.click();
    await expect(dialog).toContainText("Notifica eliminata");
    await dialog.getByRole("button", { name: "Annulla" }).click();
    await expect(dialog).toContainText("Negozio preferenze: la sincronizzazione è sospesa.");
    await expect(dismiss).toBeFocused();
    expect((await restored).status()).toBe(200);
    await page.keyboard.press("Escape");
    await page.reload();
    await clickHydrated(page.getByRole("button", { name: "Notifiche", exact: true }));
    await expect(dialog).toContainText("Negozio preferenze: la sincronizzazione è sospesa.");
    const dismissed = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/notifications")
        && Boolean(response.request().postData()?.includes("dismiss")),
    );
    await dialog.getByRole("button", { name: "Elimina tutte" }).click();
    expect((await dismissed).status()).toBe(200);
    await expect(dialog).toContainText("Nessuna notifica negli ultimi 30 giorni.");
    await page.keyboard.press("Escape");
    await page.reload();
    await clickHydrated(page.getByRole("button", { name: "Notifiche", exact: true }));
    await expect(dialog).toContainText("Nessuna notifica negli ultimi 30 giorni.");
    await page.keyboard.press("Escape");

    // La lingua scelta resta anche aprendo l'area in italiano.
    const appearance = page.locator('section[aria-labelledby="settings-aspetto"]');
    await clickHydrated(appearance.getByRole("button", { name: "English", exact: true }));
    await expect(page).toHaveURL(/\/en\/app\/settings\/appearance$/u);
    await page.goto("/app/ordini");
    await expect(page).toHaveURL(/\/en\/app\/orders$/u);
    await page.goto("/en/app/settings/appearance");
    await networkIdle(page);
    await appearance.getByRole("button", { name: "Italiano", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/impostazioni\/aspetto$/u);
    await expect(page.locator("html")).toHaveAttribute("lang", "it");
    expect(errors).toEqual([]);
  });

  for (const language of ["it", "en"] as const)
    test(`impostazioni reali: i dati dell'account si scaricano in uno ZIP ${language}`, async ({
      page,
      context,
      baseURL,
      browserName,
      pageErrors: errors,
    }) => {
      const it = language === "it";
      await useLocalAccount(context, "member", baseURL!, `account-data-${language}-${browserName}`);
      await page.goto(`${it ? "" : "/en"}/app/impostazioni/privacy`);
      await networkIdle(page);
      const downloaded = page.waitForEvent("download");
      // Il pulsante funziona soltanto dopo l'idratazione: prima il clic non scarica nulla.
      await clickHydrated(
        page.getByRole("button", { name: it ? "Richiedi esportazione" : "Request export" }),
      );
      const download = await downloaded;
      expect(download.suggestedFilename()).toMatch(
        new RegExp(
          `^fiscalbay-${it ? "dati-account" : "account-data"}-\\d{4}-\\d{2}-\\d{2}\\.zip$`,
          "u",
        ),
      );
      const files = unzipSync(new Uint8Array(await readFile(await download.path())));
      expect(Object.keys(files)).toContain(it ? "profilo.csv" : "profile.csv");
      const data = JSON.parse(strFromU8(files["fiscalbay-account.json"]!));
      expect(data.profile.email).toMatch(/@/u);
      expect(data.stores).toEqual([expect.objectContaining({ ebayUser: expect.any(String) })]);
      expect(errors).toEqual([]);
    });

  for (const language of ["it", "en"] as const)
    test(`impostazioni reali: l'account si elimina dal link di conferma ${language}`, async ({
      page,
      context,
      baseURL,
      browserName,
      pageErrors: errors,
    }) => {
      const it = language === "it";
      const prefix = it ? "" : "/en";
      const id = `account-delete-${language}-${browserName}`;
      await useLocalAccount(context, "member", baseURL!, id);
      await page.goto(pagePath(prefix, "/app/impostazioni/privacy"));
      await networkIdle(page);
      await clickHydrated(
        page.getByRole("button", { name: it ? "Elimina account" : "Delete account", exact: true }),
      );
      const dialog = page.getByRole("alertdialog");
      // L'esportazione si propone senza obbligo.
      await expect(
        dialog.getByRole("button", {
          name: it ? "Esporta i dati dell’account" : "Export account data",
        }),
      ).toBeVisible();
      const send = dialog.getByRole("button", {
        name: it ? "Invia il link di conferma" : "Send confirmation link",
      });
      const address = dialog.getByRole("textbox", {
        name: it
          ? "Scrivi il tuo indirizzo email per confermare"
          : "Type your email address to confirm",
      });
      // Motivo e commento facoltativi: l'elenco si apre sopra la finestra.
      await dialog
        .getByRole("combobox", {
          name: it
            ? "Perché elimini l’account? (facoltativo)"
            : "Why are you deleting your account? (optional)",
        })
        .click();
      await page
        .getByRole("option", {
          name: it ? "Manca una funzione che mi serve" : "A feature I need is missing",
        })
        .click();
      await dialog
        .getByRole("textbox", {
          name: it
            ? "Vuoi dirci di più? (facoltativo)"
            : "Anything else you’d like to tell us? (optional)",
        })
        .fill("Export per il commercialista");
      // Un indirizzo diverso non parte: il messaggio è accanto al campo, che riceve il focus.
      await address.fill("altro@example.invalid");
      await send.click();
      await expect(address).toBeFocused();
      await expect(address).toHaveAttribute("aria-invalid", "true");
      await expect(address).toHaveAccessibleDescription(
        it
          ? "L’indirizzo non corrisponde a quello dell’account."
          : "The address does not match the account’s.",
      );
      await address.fill(`${id}@example.invalid`);
      await send.click();
      // L'ultimo accesso è di ieri: la richiesta passa dalla conferma dell'identità.
      const identity = page.getByRole("alertdialog", {
        name: it ? "Conferma che sei tu" : "Confirm it’s you",
      });
      await identity.getByLabel("Password", { exact: true }).fill(localPassword);
      await identity
        .getByRole("button", { name: it ? "Conferma" : "Confirm", exact: true })
        .click();
      await expect(
        page
          .getByRole("status")
          .filter({ hasText: it ? "Ti abbiamo inviato un link" : "We sent a link" }),
      ).not.toHaveCount(0);
      // Link dell'email: lo stesso formato di Better Auth, con un token noto nella D1 locale.
      const token = `${id.replaceAll("-", "")}link`;
      await writeLocalDatabase(`INSERT INTO verification (id, identifier, value, "expiresAt", "createdAt",
          "updatedAt") VALUES ('${id}-link', 'delete-account-${token}', '${id}',
          '${new Date(Date.now() + 3_600_000).toISOString()}', '${new Date().toISOString()}',
          '${new Date().toISOString()}');`);
      await page.goto(
        `/api/auth/delete-user/callback?token=${token}&callbackURL=${encodeURIComponent(pagePath(prefix, "/cancellazione-account"))}`,
      );
      await expect(page).toHaveURL(
        new RegExp(`${pagePath(prefix, "/cancellazione-account")}$`, "u"),
      );
      await expect(
        page.getByRole("heading", { name: it ? "Cancellazione avviata" : "Deletion started" }),
      ).toBeVisible();
      // Sessioni chiuse: l'area torna all'accesso.
      await page.goto(pagePath(prefix, "/app/ordini"));
      await expect(page).toHaveURL(new RegExp(pagePath(prefix, "/accesso"), "u"));
      expect(errors).toEqual([]);
    });

  for (const language of ["it", "en"] as const)
    test(`senza registrazione completa né email verificata l'account si elimina lo stesso ${language}`, async ({
      page,
      context,
      baseURL,
      browserName,
      pageErrors: errors,
    }) => {
      const it = language === "it";
      const prefix = it ? "" : "/en";
      const id = `account-incomplete-${language}-${browserName}`;
      await useLocalAccount(context, "member", baseURL!, id);
      const deleteButton = () =>
        page.getByRole("button", { name: it ? "Elimina account" : "Delete account", exact: true });
      // Email da verificare: l'avviso degli Ordini offre la cancellazione.
      await writeLocalDatabase(`UPDATE "user" SET "emailVerified" = 0 WHERE id = '${id}';`);
      await page.goto(pagePath(prefix, "/app/ordini"));
      await networkIdle(page);
      await expect(deleteButton()).toBeVisible();
      // Termini da accettare: la pagina di completamento offre lo stesso flusso. Gli Ordini si
      // rileggono quando la finestra riprende il focus, e dopo la modifica la rilettura porterebbe
      // all'accesso mentre la prova lo apre: si lasciano prima di cambiare i dati.
      await page.goto("about:blank");
      await writeLocalDatabase(`DELETE FROM terms_acceptances WHERE user_id = '${id}';`);
      await page.goto(pagePath(prefix, "/accesso"));
      await networkIdle(page);
      await expect(
        page.getByRole("heading", {
          level: 1,
          name: it ? "Completa la registrazione" : "Complete your registration",
        }),
      ).toBeVisible();
      await deleteButton().click();
      const dialog = page.getByRole("alertdialog");
      await dialog
        .getByRole("textbox", {
          name: it
            ? "Scrivi il tuo indirizzo email per confermare"
            : "Type your email address to confirm",
        })
        .fill(`${id}@example.invalid`);
      await dialog
        .getByRole("button", { name: it ? "Invia il link di conferma" : "Send confirmation link" })
        .click();
      const identity = page.getByRole("alertdialog", {
        name: it ? "Conferma che sei tu" : "Confirm it’s you",
      });
      await identity.getByLabel("Password", { exact: true }).fill(localPassword);
      await identity
        .getByRole("button", { name: it ? "Conferma" : "Confirm", exact: true })
        .click();
      // L'avviso della verifica dice anche «We sent a link»: conta soltanto l'esito della
      // cancellazione, sotto il pulsante.
      await expect(
        page
          .getByRole("status")
          .filter({
            hasText: it
              ? `Ti abbiamo inviato un link a ${id}@example.invalid. Aprilo entro un’ora`
              : `We sent a link to ${id}@example.invalid. Open it within one hour`,
          }),
      ).toBeVisible();
      expect(errors).toEqual([]);
    });
});

for (const width of [390, 768, 1440]) {
  // Tre prove per larghezza: una sola percorreva tutte le categorie e, sotto il carico della
  // qualifica, superava il suo limite di tempo.
  test(`impostazioni: il focus segue la categoria scelta a ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 1440 ? 720 : 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "/anteprima/impostazioni");
    const categories = page.getByRole("navigation", { name: "Categorie" });
    const privacy = categories.getByRole("link", { name: "Dati e privacy" });
    await clickHydrated(privacy);
    await expect(page).toHaveURL(/\/anteprima\/impostazioni\/privacy$/u);
    // Su desktop lo scorrimento è immediato con «riduci movimento»; ovunque il focus lascia il
    // menu e passa al titolo della categoria, senza finire sul documento.
    const heading = page.locator("#settings-privacy");
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport();
    if (width < 768) {
      // Tornando all'elenco il focus ritrova la voce da cui si era entrati.
      await page.getByRole("main").getByRole("link", { name: "Impostazioni", exact: true }).click();
      await expect(page).toHaveURL(/\/anteprima\/impostazioni$/u);
      await expect(privacy).toBeFocused();
    }
  });

  test(`impostazioni: aspetto e lingua a ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width === 1440 ? 720 : 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "/anteprima/impostazioni/aspetto");
    for (const locale of ["en", "it"] as const) {
      const it = locale === "it";
      const prefix = it ? "" : "/en";
      await page.getByRole("button", { name: it ? "Italiano" : "English", exact: true }).click();
      await expect(page).toHaveURL(
        `${testInfo.project.use.baseURL}${pagePath(prefix, "/anteprima/impostazioni/aspetto")}`,
      );
      const appearance = page.locator("#settings-aspetto");
      await expect(appearance).toHaveText(it ? "Aspetto e lingua" : "Appearance and language");
      await expect(appearance).toBeInViewport({ ratio: 1 });
      if (width >= 768) {
        await expect(
          page.locator(
            `a[aria-current="true"][href$="${it ? "/impostazioni/aspetto" : "/settings/appearance"}"]`,
          ),
        ).toBeVisible();
        await expect
          .poll(async () => {
            const heading = await appearance.boundingBox();
            const header = await page.locator("header").boundingBox();
            return heading!.y >= header!.y + header!.height && heading!.y < 180;
          })
          .toBe(true);
        await expect
          .poll(() =>
            page
              .locator(
                `a[aria-current="true"][href$="${it ? "/impostazioni/aspetto" : "/settings/appearance"}"]`,
              )
              .evaluate((link) => {
                const item = link.parentElement!.getBoundingClientRect();
                const indicator = link
                  .closest("nav")!
                  .querySelector('li[aria-hidden="true"]')!
                  .getBoundingClientRect();
                return (
                  Math.abs(item.y - indicator.y) < 1 && Math.abs(item.height - indicator.height) < 1
                );
              }),
          )
          .toBe(true);
      }
      const timezone = it ? "Fuso orario" : "Time zone";
      await expect(page.getByRole("combobox", { name: timezone, exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: timezone, exact: true })).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath(`appearance-${locale}.png`) });
    }
  });

  test(`impostazioni: scenari del piano a ${width}px`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: width === 1440 ? 720 : 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const locale of ["it", "en"] as const) {
      const it = locale === "it";
      const prefix = it ? "" : "/en";
      await open(page, pagePath(prefix, "/anteprima/impostazioni/piano"), "premium");
      // Premium non anticipa il downgrade: la scelta del negozio attivo è solo nel Free.
      await expect(
        page.getByRole("combobox", {
          name: it ? "Scegli il negozio attivo" : "Choose the active store",
          exact: true,
        }),
      ).toHaveCount(0);
      // Il ciclo iniziato nella promozione conserva la quota e annuncia quella seguente.
      await open(page, pagePath(prefix, "/anteprima/impostazioni/piano"), "fine-promozione");
      await expect(page.locator("main")).toContainText(it ? "7 di 10" : "7 of 10");
      await expect(page.locator("main")).toContainText(
        it ? "Il prossimo ciclo avrà 5 sblocchi." : "The next cycle will have 5 unlocks.",
      );
      // Prezzi netti dal listino; l'acquisto porta a Stripe e torna con il pagamento in verifica.
      await expect(page.locator("main")).toContainText(it ? "4,90 € al mese" : "€4.90 per month");
      await expect(page.locator("main")).toContainText(
        it ? "12 mesi al prezzo di 10." : "12 months for the price of 10.",
      );
      await page.getByRole("button", { name: it ? "Scegli annuale" : "Choose annual" }).click();
      await expect(page).toHaveURL(/\?checkout=processing$/u);
      await expect(
        page.getByText(it ? "Attivazione Pro in corso" : "Activating Pro"),
      ).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`checkout-processing-${locale}.png`) });
      // Prima della prima lettura riuscita i prezzi restano visibili, l'acquisto no.
      await open(page, pagePath(prefix, "/anteprima/impostazioni/piano"), "prima-sincronizzazione");
      await expect(
        page.getByText(
          it
            ? "Potrai acquistare Pro dopo la prima lettura riuscita di un negozio."
            : "You can buy Pro once a store has been read successfully.",
        ),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: /Scegli mensile|Choose monthly/u }),
      ).toHaveCount(0);
      await open(page, pagePath(prefix, "/anteprima/impostazioni/piano"), "premium-a-vita");
      const documents = page.getByRole("button", {
        name: it ? "Consulta ricevute e fatture su Stripe" : "View receipts and invoices on Stripe",
      });
      await expect(documents).toBeVisible();
      await expect(
        page.getByRole("button", { name: /Gestisci abbonamento|Manage subscription/ }),
      ).toHaveCount(0);
      await documents.click();
      await expect(page.getByRole("status").filter({ hasText: "simulat" }).first()).toBeVisible({
        timeout: 20_000,
      });
      await expect(page).toHaveURL(
        new RegExp(`${pagePath(prefix, "/anteprima/impostazioni/piano")}$`),
      );
      // Con il lifetime non resta nulla da acquistare.
      await expect(
        page.getByRole("button", { name: /Scegli a vita|Choose lifetime/u }),
      ).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath(`lifetime-${locale}.png`) });
      // Dall'abbonamento si passa a vita detraendo il periodo pagato non usato.
      await open(page, pagePath(prefix, "/anteprima/impostazioni/piano"), "cambio-rinnovo");
      const upgrade = page.getByRole("region", {
        name: it ? "Passa a vita" : "Switch to lifetime",
      });
      await expect(upgrade).toContainText(
        it ? "del periodo pagato non usato." : "for the unused paid period.",
      );
      await expect(upgrade).toContainText(
        it
          ? "L’abbonamento si chiude senza altri rinnovi."
          : "Your subscription ends with no further renewals.",
      );
      await expect(
        upgrade.getByRole("button", { name: it ? "Scegli a vita" : "Choose lifetime" }),
      ).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`lifetime-upgrade-${locale}.png`) });
      // A posti finiti il lifetime resta visibile come esaurito; mensile e annuale restano.
      await open(page, pagePath(prefix, "/anteprima/impostazioni/piano"), "lifetime-esaurito");
      await expect(page.locator("main")).toContainText(it ? "Posti esauriti" : "Sold out");
      await expect(
        page.getByRole("button", { name: /Scegli a vita|Choose lifetime/u }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: it ? "Scegli annuale" : "Choose annual" }),
      ).toBeVisible();
      // Passaggio a vita pagato e in conferma: l'abbonamento resta, nessun secondo acquisto.
      await open(page, pagePath(prefix, "/anteprima/impostazioni/piano"), "passaggio-a-vita");
      await expect(
        page.getByText(it ? "Pro a vita in attivazione" : "Activating lifetime Pro"),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: /Scegli a vita|Choose lifetime/u }),
      ).toHaveCount(0);
      // Lifetime in omaggio: nessun rinnovo e nessun documento su Stripe.
      await open(
        page,
        pagePath(prefix, "/anteprima/impostazioni/piano"),
        "premium-a-vita-concesso",
      );
      await expect(page.locator("main")).toContainText(
        it ? "Concesso da FiscalBay, senza rinnovi." : "Granted by FiscalBay, no renewals.",
      );
      await expect(
        page.getByRole("button", {
          name: it
            ? "Consulta ricevute e fatture su Stripe"
            : "View receipts and invoices on Stripe",
        }),
      ).toHaveCount(0);
      // Premium concesso: la sua fine, senza gestione su Stripe.
      await open(page, pagePath(prefix, "/anteprima/impostazioni/piano"), "premium-concesso");
      await expect(page.locator("main")).toContainText(
        it ? "Pro concesso fino al" : "Pro granted until",
      );
      await expect(
        page.getByRole("button", { name: /Gestisci abbonamento|Manage subscription/u }),
      ).toHaveCount(0);
      // Pagamento da confermare o rinnovo da regolarizzare: Free, senza un secondo acquisto.
      await open(
        page,
        pagePath(prefix, "/anteprima/impostazioni/piano"),
        "pagamento-in-attivazione",
      );
      await expect(
        page.getByText(it ? "Attivazione Pro in corso" : "Activating Pro"),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: /Scegli (mensile|annuale)|Choose (monthly|annual)/u }),
      ).toHaveCount(0);
      await open(page, pagePath(prefix, "/anteprima/impostazioni/piano"), "rinnovo-non-riuscito");
      await expect(
        page.locator("main").getByText(it ? "Rinnovo non riuscito" : "Renewal failed"),
      ).toBeVisible();
      await expect(page.locator("main")).toContainText(
        it ? "per mantenere il tuo prezzo" : "to keep your price",
      );
      // Il pagamento richiesto si completa dal portale di Stripe.
      await expect(
        page.getByRole("button", {
          name: it ? "Gestisci abbonamento su Stripe" : "Manage subscription on Stripe",
        }),
      ).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`renewal-failed-${locale}.png`) });
      await open(page, pagePath(prefix, "/anteprima/impostazioni/piano"), "stripe-non-disponibile");
      await page.getByRole("button", { name: it ? "Scegli mensile" : "Choose monthly" }).click();
      await expect(
        page
          .getByRole("status")
          .filter({
            hasText: it
              ? "Pagamento non disponibile ora. Riprova più tardi."
              : "Payment is not available right now. Try again later.",
          })
          .first(),
      ).toBeVisible({ timeout: 20_000 });
      await expect(page).toHaveURL(
        new RegExp(`${pagePath(prefix, "/anteprima/impostazioni/piano")}$`),
      );
    }
  });

  test(`impostazioni: supporto e account a ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width === 1440 ? 720 : 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const locale of ["it", "en"] as const) {
      const it = locale === "it";
      const prefix = it ? "" : "/en";
      await open(page, pagePath(prefix, "/anteprima/impostazioni/supporto"));
      await page.getByRole("button", { name: it ? "Invia" : "Send", exact: true }).click();
      const message = page.getByRole("textbox", {
        name: it ? "Messaggio" : "Message",
        exact: true,
      });
      await expect(message).toBeFocused();
      await expect(page.locator('[role="alert"][data-slot="alert"]')).toBeInViewport({ ratio: 1 });
      await expect(message).toHaveAttribute("aria-invalid", "true");
      await expect(message).toHaveAccessibleDescription(
        it ? "Scrivi il messaggio." : "Write your message.",
      );
      await expect(message).toBeInViewport({ ratio: 1 });
      const contact = page.getByRole("heading", {
        name: it ? "Contatta l’assistenza" : "Contact support",
        exact: true,
      });
      await expect
        .poll(async () => {
          const heading = await contact.boundingBox();
          const header = await page.locator("header").boundingBox();
          return heading!.y >= header!.y + header!.height;
        })
        .toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`support-${locale}.png`) });

      await open(page, pagePath(prefix, "/anteprima/impostazioni/account"));
      const profile = page.getByRole("region", { name: "Account", exact: true });
      const first = profile.getByRole("textbox", { name: it ? "Nome" : "First name", exact: true });
      const last = profile.getByRole("textbox", {
        name: it ? "Cognome" : "Last name",
        exact: true,
      });
      await expect(first).toBeVisible();
      // Tutti i campi sono obbligatori: nessuna legenda né asterisco.
      await expect(profile.getByText(it ? "Campo obbligatorio" : "Required field")).toHaveCount(0);
      await expect(profile.locator("label span[aria-hidden=true]")).toHaveCount(0);
      // Il tipo di account è un dato in sola lettura, con etichetta e valore.
      await expect(profile.getByRole("definition")).toHaveText(it ? "Azienda" : "Business");
      // Nome e cognome affiancati da 640 px, con una larghezza contenuta.
      const [firstBox, lastBox] = [await first.boundingBox(), await last.boundingBox()];
      if (width >= 640) {
        expect(Math.abs(firstBox!.y - lastBox!.y)).toBeLessThan(1);
        expect(lastBox!.x + lastBox!.width - firstBox!.x).toBeLessThanOrEqual(672);
      } else {
        expect(lastBox!.y).toBeGreaterThan(firstBox!.y);
      }
      await expect.poll(() => noPageOverflow(page)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`profile-${locale}.png`), fullPage: true });
    }
  });

  // Durante la prova mensile e annuale si pagano alla sua fine, che conserva i giorni residui.
  test(`piano durante la prova: acquisto con il primo addebito a ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: width === 1440 ? 720 : 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const locale of ["en", "it"] as const) {
      const it = locale === "it";
      const prefix = it ? "" : "/en";
      await open(page, pagePath(prefix, "/anteprima/impostazioni/piano"), "prova-premium");
      const main = page.locator("main");
      await expect(main).toContainText(it ? "Prova Pro" : "Pro trial");
      await expect(main).toContainText(
        it ? "Con mensile o annuale oggi non paghi" : "With monthly or annual you don't pay today",
      );
      // Mensile e annuale hanno lo stesso primo addebito, alla fine della prova.
      await expect(
        main.getByText(it ? /Primo addebito il 6 ott 2026\./u : /First charge on 6 Oct 2026\./u),
      ).toHaveCount(2);
      await expect(
        page.getByRole("button", { name: it ? "Scegli annuale" : "Choose annual" }),
      ).toBeVisible();
      // Come sul sito: netto con il totale IVA italiana accanto e posti lifetime rimasti.
      await expect(main).toContainText(
        it ? "59,78\u00a0€ con IVA italiana al\u00a022%" : "€59.78 with 22% Italian VAT",
      );
      await expect(main).toContainText(it ? "Restano 14 posti su 20" : "14 of 20 places left");
      await page.screenshot({ path: testInfo.outputPath(`trial-purchase-${locale}.png`) });
      // Il ritorno da Stripe durante la prova non parla di pagamento: la prova continua.
      await page.getByRole("button", { name: it ? "Scegli annuale" : "Choose annual" }).click();
      await expect(page).toHaveURL(/\?checkout=processing$/u);
      await expect(main).toContainText(it ? "Prova Pro" : "Pro trial");
      await expect(
        page.getByText(it ? "Scelta del piano in corso" : "Confirming your plan"),
      ).toBeVisible();
      // Il lifetime durante la prova si paga subito: il ritorno non parla del primo addebito.
      await open(page, pagePath(prefix, "/anteprima/impostazioni/piano"), "prova-premium");
      await page.getByRole("button", { name: it ? "Scegli a vita" : "Choose lifetime" }).click();
      await expect(page).toHaveURL(/\?checkout=lifetime$/u);
      await expect(
        page.getByText(it ? "Pro a vita in attivazione" : "Activating lifetime Pro"),
      ).toBeVisible();
      await expect(
        page.getByText(it ? "Scelta del piano in corso" : "Confirming your plan"),
      ).toHaveCount(0);
      // Con l'abbonamento scelto la prova continua senza addebiti né un secondo acquisto.
      await open(page, pagePath(prefix, "/anteprima/impostazioni/piano"), "prova-con-abbonamento");
      await expect(
        page.getByText(it ? "Pro mensile scelto" : "You chose Pro, monthly"),
      ).toBeVisible();
      await expect(main).toContainText(
        it ? "Fino ad allora non paghi nulla." : "Until then you pay nothing.",
      );
      // La prova non annuncia più il ritorno al Free.
      await expect(main).toContainText(
        it
          ? "Alla fine Pro continua con il primo addebito."
          : "When it ends, Pro continues with the first charge.",
      );
      await expect(main).not.toContainText(
        it ? "alla fine torni al Free" : "when it ends you go back to Free",
      );
      await expect(
        page.getByRole("button", { name: /Scegli (mensile|annuale)|Choose (monthly|annual)/u }),
      ).toHaveCount(0);
      // L'abbonamento scelto si disdice dal portale di Stripe prima del primo addebito.
      await expect(
        main.getByRole("button", {
          name: it ? "Gestisci abbonamento su Stripe" : "Manage subscription on Stripe",
        }),
      ).toBeVisible();
    }
  });
}

test("il modulo di assistenza allega il riepilogo dalla casella, con il riferimento mostrato", async ({
  page,
}) => {
  await open(page, "/anteprima/impostazioni/supporto");
  const message = page.getByRole("textbox", { name: "Messaggio", exact: true });
  const send = async () => {
    const request = page.waitForRequest(
      (sent) => sent.method() === "POST" && sent.url().includes("/anteprima/impostazioni/supporto"),
    );
    await page.getByRole("button", { name: "Invia", exact: true }).click();
    const fields = Object.fromEntries(new URLSearchParams((await request).postData() ?? ""));
    // L'invio riuscito svuota il messaggio: il successivo si scrive dopo, o andrebbe perso.
    await expect(message).toHaveValue("");
    return fields;
  };
  // La casella di Base UI vale «on» quando è spuntata: la richiesta dice «true» e porta il
  // correlation ID che il riepilogo mostra.
  const reference = "c0a8f3e1-5b2d-4e7a-9c11-7d2f0b6e4a90";
  await expect(page.getByText(reference)).toBeVisible();
  await message.fill("Il negozio non si aggiorna.");
  expect(await send()).toMatchObject({ intent: "support", diagnostics: "true", reference });
  await message.fill("Il negozio non si aggiorna ancora.");
  await page.getByRole("checkbox", { name: "Allega il riepilogo diagnostico" }).click();
  const unchecked = await send();
  expect(unchecked).toMatchObject({ intent: "support", diagnostics: "false" });
  expect(unchecked).not.toHaveProperty("reference");
});

test.describe("assistenza reale", () => {
  localOnly();

  for (const language of ["it", "en"] as const)
    test(`il modulo dell'area reale segnala gli errori e invia la richiesta ${language}`, async ({
      page,
      context,
      baseURL,
      browserName,
    }) => {
      const it = language === "it";
      const id = `support-${language}-${browserName}`;
      await useLocalAccount(context, "member", baseURL!, id);
      // La preview usa la chiave di test. Siteverify verifica il token di prova, mentre il
      // browser non dipende dal download dello script esterno per collaudare il modulo.
      await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js*", (route) =>
        route.fulfill({
          contentType: "text/javascript",
          body: `window.turnstile = {
            render(_, options) { this.options = options; return "widget"; },
            execute() { this.options.callback("XXXX.DUMMY.TOKEN.XXXX"); },
            reset() {}, remove() {},
          };`,
        }),
      );
      await open(page, `${it ? "" : "/en"}/app/impostazioni/supporto`);
      const message = page.getByRole("textbox", {
        name: it ? "Messaggio" : "Message",
        exact: true,
      });
      const send = page.getByRole("button", { name: it ? "Invia" : "Send", exact: true });
      await send.click();
      await expect(message).toBeFocused();
      await expect(message).toHaveAttribute("aria-invalid", "true");
      await expect(message).toHaveAccessibleDescription(
        it ? /Scrivi il messaggio/u : /Write your message/u,
      );
      await message.fill("Il negozio non si aggiorna.");
      const sent = page.waitForResponse(
        (response) =>
          response.request().method() === "POST"
          && /\/app\/(?:impostazioni\/supporto|settings\/support)/u.test(response.url()),
      );
      await send.click();
      expect((await sent).status()).toBe(200);
      await expect(
        page.getByText(
          it
            ? `Richiesta inviata. Ti risponderemo a ${id}@example.invalid.`
            : `Request sent. We will reply to ${id}@example.invalid.`,
        ),
      ).toBeVisible();
      await expect(message).toHaveValue("");
    });
});

for (const area of areas)
  test(`domande frequenti con il segno del prodotto e tastiera, ${area.name}`, async ({
    page,
    baseURL,
  }) => {
    await enter(page.context(), baseURL!, area);
    await open(page, pagePath(area.base, "/impostazioni/supporto"));
    const summary = page.locator("details summary").first();
    expect(await summary.evaluate((node) => getComputedStyle(node).display)).toBe("flex");
    await summary.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("details").first()).toHaveAttribute("open", "");
  });

for (const area of areas)
  test(`lingue con il proprio nome nelle Impostazioni inglesi, ${area.name}`, async ({
    page,
    baseURL,
  }) => {
    await enter(page.context(), baseURL!, area);
    await open(page, `/en${pagePath(area.base, "/impostazioni/aspetto")}`);
    // In entrambe le aree la scelta passa da un pulsante; nell'anteprima cambia soltanto pagina.
    const language = page.getByRole("region", { name: "Language" }).getByRole("button");
    await expect(language.filter({ hasText: /^Italiano$/u })).toHaveAttribute("lang", "it");
    await open(page, `/en${pagePath(area.base, "/impostazioni/messaggio")}`);
    await expect(page.getByRole("tab", { name: "Italiano", exact: true })).toHaveAttribute(
      "lang",
      "it",
    );
  });

test.describe("negozio attivo del Free", () => {
  localOnly();

  for (const language of ["it", "en"] as const)
    test(`negozi reali: il secondo negozio è in pausa e la sostituzione chiede conferma ${language}`, async ({
      page,
      context,
      baseURL,
      browserName,
    }, testInfo) => {
      const it = language === "it";
      const prefix = it ? "" : "/en";
      const id = `free-store-${language}-${browserName}-${testInfo.retry}`;
      await useLocalAccount(context, "member", baseURL!, id);
      await page.goto(pagePath(prefix, "/app/negozi"));
      const paused = it ? "In pausa per il piano Free" : "Paused on the Free plan";
      const row = (name: string) =>
        page
          .getByRole("table", { name: it ? "Elenco negozi" : "Store list" })
          .getByRole("row", { name: new RegExp(name, "u") });
      await expect(row("Negozio secondario")).toContainText(paused);
      await expect(row("Negozio principale")).not.toContainText(paused);
      await page.goto(`${pagePath(prefix, "/app/negozi")}/${id}-2`);
      const choose = it ? "Scegli il negozio attivo" : "Choose the active store";
      await page.getByRole("dialog").getByRole("link", { name: choose }).click();
      await expect(page).toHaveURL(
        new RegExp(`${pagePath(prefix, "/app/impostazioni/piano")}$`, "u"),
      );
      const selection = page.getByRole("combobox", { name: choose });
      await expect(selection).toContainText("Negozio principale");
      await selection.click();
      await page.getByRole("option", { name: "Negozio secondario" }).click();
      const confirm = page.getByRole("alertdialog");
      await expect(confirm).toContainText(
        it ? "Negozio principale va in pausa" : "Negozio principale will be paused",
      );
      await confirm.getByRole("button", { name: it ? "Rendi attivo" : "Make active" }).click();
      await expect(
        page
          .getByRole("status")
          .filter({ hasText: it ? "Negozio attivo aggiornato." : "Active store updated." }),
      ).toBeVisible();
      // Dopo la sostituzione la prossima attende 90 giorni.
      await expect(selection).toBeDisabled();
      await expect(
        page.getByText(
          it
            ? /^Potrai sostituire il negozio attivo dal /
            : /^You can replace the active store from /,
        ),
      ).toBeVisible();
      await page.goto(pagePath(prefix, "/app/negozi"));
      await expect(row("Negozio principale")).toContainText(paused);
      await expect(row("Negozio secondario")).not.toContainText(paused);
    });
});

test.describe("inattività e ammissione", () => {
  localOnly();

  for (const language of ["it", "en"] as const) {
    const it = language === "it";
    const prefix = it ? "" : "/en";
    test(`negozi reali: letture in pausa per inattività e ripresa confermata ${language}`, async ({
      page,
      context,
      baseURL,
      browserName,
    }, testInfo) => {
      const id = `inactive-${language}-${browserName}-${testInfo.retry}`;
      await useLocalAccount(context, "member", baseURL!, id);
      await page.goto(pagePath(prefix, "/app/negozi"));
      await networkIdle(page);
      const main = page.locator("main");
      await expect(main).toContainText(it ? "In pausa per inattività" : "Paused for inactivity");
      await expect(page.getByRole("button", { name: bellName(language, 1) })).toBeVisible();
      await page
        .getByRole("button", { name: it ? "Riprendi le letture" : "Resume reading" })
        .click();
      await expect(
        page.getByRole("status").filter({ hasText: it ? "Negozio ripreso." : "Store resumed." }),
      ).toBeVisible();
      await expect(main).not.toContainText(
        it ? "In pausa per inattività" : "Paused for inactivity",
      );
      // Quota, ciclo e prova restano: la ripresa non tocca il piano.
      await page.goto(pagePath(prefix, "/app/impostazioni/piano"));
      await expect(
        page.getByRole("region", { name: it ? "Piano e pagamenti" : "Plan and billing" }),
      ).toContainText("Free");
    });

    test(`anteprima: Free inattivo, lista d'attesa e acquisti sospesi ${language}`, async ({
      page,
    }, testInfo) => {
      await open(page, pagePath(prefix, "/anteprima/negozi"), "free-inattivo");
      await page.screenshot({ path: testInfo.outputPath(`inactive-${language}.png`) });
      await page
        .getByRole("button", { name: it ? "Riprendi le letture" : "Resume reading" })
        .click();
      await expect(
        page.getByRole("button", { name: it ? "Riprendi le letture" : "Resume reading" }),
      ).toHaveCount(0);

      await open(page, pagePath(prefix, "/anteprima/impostazioni/piano"), "lista-d-attesa");
      const plan = page.getByRole("region", {
        name: it ? "Piano e pagamenti" : "Plan and billing",
      });
      await expect(plan).toContainText(it ? "in lista d’attesa" : "on the waiting list");
      await page.screenshot({ path: testInfo.outputPath(`waitlist-${language}.png`) });
      await expect(plan).not.toContainText(it ? "Ordini sbloccati" : "Orders unlocked");
      await expect(
        plan.getByRole("button", { name: it ? "Attiva la prova" : "Start trial" }),
      ).toBeVisible();
      await open(page, pagePath(prefix, "/anteprima/ordini"), "lista-d-attesa");
      await expect(page.locator("main")).toContainText(
        it ? "Sei in lista d’attesa per il Free" : "You are on the Free waiting list",
      );

      await open(page, pagePath(prefix, "/anteprima/impostazioni/piano"), "acquisti-sospesi");
      await expect(plan).toContainText(
        it
          ? "I nuovi acquisti di Pro e le prove sono sospesi per ora."
          : "New Pro purchases and trials are paused for now.",
      );
      await expect(
        plan.getByRole("button", {
          name: /Scegli (mensile|annuale|a vita)|Choose (monthly|annual|lifetime)|Attiva la prova|Start trial/u,
        }),
      ).toHaveCount(0);
    });
  }
});

test.describe("abbonamento nel piano", () => {
  localOnly();

  // Ogni stato reale si legge accanto allo scenario dell'anteprima che lo rappresenta.
  const states = [
    { account: "active", scenario: "premium" },
    { account: "switching", scenario: "cambio-rinnovo" },
    { account: "cancelled", scenario: "rinnovo-disdetto" },
    { account: "pending", scenario: "pagamento-in-attivazione" },
    { account: "lapsed", scenario: "rinnovo-non-riuscito" },
    { account: "scheduled", scenario: "prova-con-abbonamento" },
    { account: "scheduled-cancelled", scenario: "prova-con-abbonamento-disdetto" },
    { account: "refunded", scenario: "pagamento-rimborsato" },
  ] as const;

  // Negli stati in attesa anche gli Ordini non propongono la prova.
  test.describe("ordini", () => {
    for (const language of ["it", "en"] as const)
      for (const { account, scenario } of states)
        test(`area reale e anteprima mostrano lo stesso abbonamento: ${account}, ${language}`, async ({
          page,
          context,
          browser,
          baseURL,
        }) => {
          const it = language === "it";
          const prefix = it ? "" : "/en";
          const expected = {
            active: {
              title: it ? /^Pro (mensile|annuale)$/u : /^Pro, (monthly|annual)$/u,
              text: it ? "Si rinnova il" : "Renews on",
            },
            switching: {
              title: it ? "Pro mensile" : "Pro, monthly",
              text: it ? "come annuale" : "as annual",
            },
            cancelled: {
              title: it ? "Pro mensile" : "Pro, monthly",
              text: it
                ? "Rinnovo disdetto: Pro resta attivo fino al"
                : "Renewal cancelled: Pro stays active until",
            },
            pending: { title: "Free", text: it ? "Attivazione Pro in corso" : "Activating Pro" },
            lapsed: {
              title: "Free",
              text: it ? "per mantenere il tuo prezzo" : "to keep your price",
            },
            scheduled: {
              title: it ? "Prova Pro" : "Pro trial",
              text: it
                ? "Alla fine Pro continua con il primo addebito."
                : "When it ends, Pro continues with the first charge.",
            },
            // Disdetto durante la prova: nessun addebito e ritorno al Free alla fine.
            "scheduled-cancelled": {
              title: it ? "Prova Pro" : "Pro trial",
              text: it ? "Pro mensile disdetto" : "Pro, monthly cancelled",
            },
            // Periodo rimborsato: Free subito, Premium torna con il rinnovo.
            refunded: {
              title: "Free",
              text: it ? "Pro riprende con il rinnovo del" : "Pro resumes with the renewal on",
            },
          }[account];
          const check = async (target: Page, surface: "real" | "preview") => {
            const section = target.getByRole("region", {
              name: it ? "Piano e pagamenti" : "Plan and billing",
            });
            await expect(section.getByText(expected.title, { exact: true })).toBeVisible();
            await expect(section).toContainText(expected.text);
            // Con un abbonamento aperto né la prova né un secondo acquisto.
            await expect(
              section.getByRole("button", {
                name: /Attiva la prova|Start trial|Scegli (mensile|annuale)|Choose (monthly|annual)/u,
              }),
            ).toHaveCount(0);
            // Il passaggio a vita aspetta un primo pagamento ancora da confermare; in locale l'area
            // reale non ha la chiave Stripe e non mostra acquisti.
            if (surface === "preview")
              await expect(
                section.getByRole("button", { name: it ? "Scegli a vita" : "Choose lifetime" }),
              ).toHaveCount(account === "pending" ? 0 : 1);
            await section.screenshot({
              path: test.info().outputPath(`subscription-${account}-${surface}-${language}.png`),
            });
          };
          await useLocalAccount(context, "member", baseURL!, `subscription-${account}`);
          await page.goto(pagePath(prefix, "/app/impostazioni/piano"));
          await check(page, "real");
          if (account === "pending" || account === "lapsed" || account === "refunded") {
            await page.goto(pagePath(prefix, "/app/ordini"));
            await expect(
              page.getByRole("button", { name: it ? "Attiva la prova" : "Start trial" }),
            ).toHaveCount(0);
          }
          // L'anteprima in un contesto proprio, anonimo e senza la sessione dell'area reale.
          const preview = await browser.newContext({ baseURL });
          try {
            watchNetwork(preview);
            const previewPage = await preview.newPage();
            await open(previewPage, pagePath(prefix, "/anteprima/impostazioni/piano"), scenario);
            await check(previewPage, "preview");
          } finally {
            await preview.unrouteAll({ behavior: "wait" });
            await preview.close();
          }
        });
  });

  // Il lifetime rimborsato riporta al Free: il posto resta occupato e non torna in vendita
  // allo spazio, mentre mensile e annuale sì.
  for (const language of ["it", "en"] as const)
    test(`area reale e anteprima spiegano il lifetime rimborsato, ${language}`, async ({
      page,
      context,
      browser,
      baseURL,
    }) => {
      const it = language === "it";
      const prefix = it ? "" : "/en";
      const check = async (target: Page, surface: "real" | "preview") => {
        const section = target.getByRole("region", {
          name: it ? "Piano e pagamenti" : "Plan and billing",
        });
        await expect(section.getByText("Free", { exact: true })).toBeVisible();
        await expect(section).toContainText(
          it
            ? "Il pagamento di Pro a vita è stato rimborsato"
            : "The lifetime Pro payment was refunded",
        );
        await expect(
          section.getByRole("button", { name: it ? "Scegli a vita" : "Choose lifetime" }),
        ).toHaveCount(0);
        // La prova mai usata resta disponibile su entrambe le superfici.
        await expect(
          section.getByRole("button", { name: it ? "Attiva la prova" : "Start trial" }),
        ).toBeVisible();
        // In locale l'area reale non ha la chiave Stripe e non mostra acquisti.
        if (surface === "preview")
          await expect(
            section.getByRole("button", { name: it ? "Scegli mensile" : "Choose monthly" }),
          ).toBeVisible();
        await section.screenshot({
          path: test.info().outputPath(`lifetime-refunded-${surface}-${language}.png`),
        });
      };
      await useLocalAccount(context, "member", baseURL!, "lifetime-refunded");
      await page.goto(pagePath(prefix, "/app/impostazioni/piano"));
      await check(page, "real");
      const preview = await browser.newContext({ baseURL });
      try {
        watchNetwork(preview);
        const previewPage = await preview.newPage();
        await open(
          previewPage,
          pagePath(prefix, "/anteprima/impostazioni/piano"),
          "lifetime-rimborsato",
        );
        await check(previewPage, "preview");
      } finally {
        await preview.unrouteAll({ behavior: "wait" });
        await preview.close();
      }
    });
});

/** Avviso delle Impostazioni per una consegna Telegram ferma. */
function deliveryAlert(page: Page, failure: "blocked" | "unreachable", it: boolean) {
  const title = {
    blocked: it ? "Il bot non riesce a scriverti" : "The bot cannot write to you",
    unreachable: it ? "Alcune notifiche non sono arrivate" : "Some notifications did not arrive",
  }[failure];
  return page.getByRole("status").filter({ hasText: title });
}

/**
 * Notifiche dell'area reale pronte all'uso: rete ferma e pagina idratata, segnalata dal consenso
 * email che resta disattivato fino ad allora.
 */
async function openNotifications(page: Page, prefix: string, it: boolean) {
  await page.goto(pagePath(prefix, "/app/impostazioni/notifiche"));
  await networkIdle(page);
  await expect(
    page.getByRole("switch", {
      name: it
        ? "Ricevi via email novità e offerte su FiscalBay"
        : "Receive FiscalBay news and offers by email",
    }),
  ).toBeEnabled();
}

test.describe("notifiche Telegram", () => {
  localOnly();

  for (const language of ["it", "en"] as const)
    test(`la chat collegata salva preferenze e negozi, ${language}`, async ({
      page,
      context,
      baseURL,
      browserName,
    }, testInfo) => {
      const it = language === "it";
      const prefix = it ? "" : "/en";
      const t = (italian: string, english: string) => (it ? italian : english);
      const id = `telegram-linked-${language}-${browserName}-${testInfo.retry}`;
      await useLocalAccount(context, "member", baseURL!, id);
      await openNotifications(page, prefix, it);
      await expect(page.getByText("@collaudo_fiscalbay")).toBeVisible();
      const saved = (name: string) =>
        page.waitForResponse(
          (response) =>
            response.request().method() === "POST"
            && new URLSearchParams(response.request().postData() ?? "").get("name") === name,
        );
      await expect(
        page.getByRole("radio", {
          name: t(
            "Solo ordini con Codice Fiscale o Partita IVA",
            "Only orders with a tax code or VAT number",
          ),
        }),
      ).toBeChecked();
      let done = saved("telegram-filter");
      await page.getByRole("radio", { name: t("Tutti i nuovi ordini", "All new orders") }).check();
      await done;
      done = saved("telegram-mode");
      await page.getByRole("radio", { name: t("Riepilogo giornaliero", "Daily summary") }).check();
      await done;
      const time = page.getByRole("combobox", { name: t("Orario del riepilogo", "Summary time") });
      await expect(
        page.getByText(t("Fuso orario: Roma (Italia)", "Time zone: Rome (Italy)")),
      ).toBeVisible();
      done = saved("telegram-digest-time");
      await time.click();
      await page.getByRole("option", { name: "21:00" }).click();
      await done;
      done = saved(`store-notifications:${id}-2`);
      await page.getByRole("switch", { name: "Secondo negozio notifiche", exact: true }).uncheck();
      await done;

      // Le scelte vengono dal server dopo la ricarica.
      await page.reload();
      await expect(
        page.getByRole("radio", { name: t("Tutti i nuovi ordini", "All new orders") }),
      ).toBeChecked();
      await expect(
        page.getByRole("radio", { name: t("Riepilogo giornaliero", "Daily summary") }),
      ).toBeChecked();
      await expect(time).toContainText("21:00");
      await expect(
        page.getByRole("switch", { name: "Negozio notifiche", exact: true }),
      ).toBeChecked();
      await expect(
        page.getByRole("switch", { name: "Secondo negozio notifiche", exact: true }),
      ).not.toBeChecked();

      // I Negozi mostrano lo stesso stato, con la scorciatoia verso le Notifiche.
      await page.goto(pagePath(prefix, "/app/negozi"));
      const row = (name: string) =>
        page
          .getByRole("table", { name: t("Elenco negozi", "Store list") })
          .getByRole("row", { name: new RegExp(`^${name}`, "u") });
      await expect(row("Secondo negozio notifiche")).toContainText(t("Disattivate", "Off"));
      await page.goto(`${pagePath(prefix, "/app/negozi")}/${id}-2`);
      await expect(
        page
          .getByRole("dialog")
          .getByRole("link", { name: t("Apri le notifiche", "Open notifications") }),
      ).toHaveAttribute("href", pagePath(prefix, "/app/impostazioni/notifiche"));

      // Una consegna ferma compare nelle Notifiche, con gli stessi testi dell'anteprima.
      for (const failure of ["blocked", "unreachable"] as const) {
        await writeLocalDatabase(
          `UPDATE telegram_links SET delivery_failure = '${failure}' WHERE id = '${id}'`,
        );
        await expect(async () => {
          await openNotifications(page, prefix, it);
          await expect(deliveryAlert(page, failure, it)).toBeVisible({ timeout: 1_000 });
        }).toPass({ timeout: 20_000 });
      }
    });

  for (const language of ["it", "en"] as const)
    test(`collegare la chat apre il bot e la pagina aspetta l'«Avvia», ${language}`, async ({
      page,
      context,
      baseURL,
      browserName,
    }, testInfo) => {
      const it = language === "it";
      const prefix = it ? "" : "/en";
      const id = `telegram-unlinked-${language}-${browserName}-${testInfo.retry}`;
      await useLocalAccount(context, "member", baseURL!, id);
      // Nessun bot reale: Telegram risponde con una pagina vuota.
      await context.route("https://t.me/**", (route) =>
        route.fulfill({ status: 200, contentType: "text/html", body: "<title>Telegram</title>" }),
      );
      await openNotifications(page, prefix, it);
      const popup = page.waitForEvent("popup");
      await page
        .getByRole("button", { name: it ? "Collega Telegram" : "Connect Telegram" })
        .click();
      const bot = await popup;
      await bot.waitForURL(/^https:\/\/t\.me\//u);
      const target = new URL(bot.url());
      expect(target.pathname).toBe("/FiscalBayCollaudoBot");
      expect(target.searchParams.get("start")).toMatch(/^[A-Za-z0-9_-]{43}$/u);
      await bot.close();
      await expect(
        page.getByText(
          it
            ? "Premi «Avvia» nel bot per completare il collegamento. Il link vale 15 minuti."
            : "Press Start in the bot to finish linking. The link is valid for 15 minutes.",
        ),
      ).toBeVisible();
      // Al posto del bot, il collegamento che il consumer scrive dopo l'«Avvia».
      await writeLocalDatabase(
        `INSERT INTO telegram_links (workspace_id, id, chat_id, chat_label, language, linked_at)
          VALUES ('${id}', '${id}', '2', '@nuova_chat', '${language}', '${new Date().toISOString()}')`,
      );
      await expect(page.getByText("@nuova_chat")).toBeVisible({ timeout: 20_000 });
      await expect(
        page
          .getByRole("status")
          .filter({ hasText: it ? "Chat Telegram collegata." : "Telegram chat linked." }),
      ).toBeVisible();
      await expect(
        page.getByRole("switch", {
          name: it ? "Invia notifiche degli ordini" : "Send order notifications",
        }),
      ).toBeChecked();
    });

  for (const language of ["it", "en"] as const)
    test(`anteprima: bot bloccato e consegne non riuscite come nell'area reale, ${language}`, async ({
      page,
    }) => {
      const it = language === "it";
      const prefix = it ? "" : "/en";
      for (const [scenario, failure] of [
        ["telegram-bloccato", "blocked"],
        ["telegram-non-consegnato", "unreachable"],
      ] as const) {
        await open(page, pagePath(prefix, "/anteprima/impostazioni/notifiche"), scenario);
        await expect(page.getByText("Magazzino Vintage")).toBeVisible();
        await expect(deliveryAlert(page, failure, it)).toBeVisible();
        await expect(
          deliveryAlert(page, failure === "blocked" ? "unreachable" : "blocked", it),
        ).toHaveCount(0);
        // Con il bot bloccato l'avviso apre la chat per sbloccarlo.
        await expect(
          page.getByRole("link", {
            name: it ? "Apri il bot in Telegram" : "Open the bot in Telegram",
          }),
        ).toHaveCount(failure === "blocked" ? 1 : 0);
      }
    });

  test("su desktop «Passa a Pro» da Telegram scorre fino al piano", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 720 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "/anteprima/impostazioni/notifiche");
    await expect(page.locator("#settings-notifiche")).toBeInViewport();
    // Il primo collegamento al piano è quello della sezione Telegram, in testa alla pagina.
    await page.getByRole("link", { name: "Passa a Pro", exact: true }).first().click();
    await expect(page).toHaveURL(/\/anteprima\/impostazioni\/piano$/u);
    await expect(page.locator("#settings-piano")).toBeInViewport();
    await expect(page.locator('a[aria-current="true"][href$="/impostazioni/piano"]')).toBeVisible();
    // Il collegamento interno porta anche il focus sul titolo della categoria.
    await expect(page.locator("#settings-piano")).toBeFocused();
  });

  for (const language of ["it", "en"] as const)
    test(`anteprima: Pro senza chat propone il collegamento simulato, ${language}`, async ({
      page,
    }) => {
      const it = language === "it";
      const prefix = it ? "" : "/en";
      await open(page, pagePath(prefix, "/anteprima/impostazioni/notifiche"), "prova-premium");
      await page
        .getByRole("button", { name: it ? "Collega Telegram" : "Connect Telegram" })
        .click();
      await expect(
        page
          .getByRole("status")
          .filter({
            hasText: it ? "Anteprima: l’azione è simulata." : "Preview: this action is simulated.",
          }),
      ).toBeVisible();
    });
});
