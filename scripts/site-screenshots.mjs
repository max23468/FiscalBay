#!/usr/bin/env node
/**
 * Immagini del sito pubblico prese dalle schermate reali dell'anteprima, con i soli dati di
 * esempio: ogni immagine è ritagliata sull'elemento, senza la barra dell'anteprima, in italiano e
 * inglese e nei temi chiaro e scuro. Il messaggio Telegram, che l'app non mostra, è ricostruito con
 * il formato di `orderMessage` sul tema di Telegram. Scrive i WebP in `public/site/` e le
 * dimensioni in `app/site-shots.json`, letto dalle pagine per riservare lo spazio. L'immagine del
 * primo schermo della home ha anche la versione AVIF. Le larghezze si ricavano dal WebP con
 * ImageMagick (`brew install imagemagick`): Chromium non codifica AVIF.
 *
 * Da rieseguire quando cambiano le schermate mostrate dal sito, su una preview locale della build:
 * pnpm build && E2E_PORT=5300 node scripts/local-preview.mjs node node_modules/vite/bin/vite.js
 * preview .cloudflare/preview --config vite.config.ts --port 5300 E2E_PORT=5300 pnpm
 * site:screenshots Senza un indirizzo come argomento vale l'origine della preview locale di
 * `e2e/local-account.ts`: `E2E_PORT`, la porta fissa in CI o quella del worktree. Ogni schermata
 * porta nell'indirizzo una versione ricavata dai suoi file, così il browser la conserva a lungo:
 * `pnpm site:screenshots --resize` rigenera le larghezze dagli originali esistenti. Dopo una
 * modifica a mano dei file, `node scripts/site-screenshots.mjs --versions`.
 *
 * Con `--store [origine]` scrive invece le schermate PNG della scheda del Microsoft Store in
 * `build/microsoft-store/`, fuori dal repository, e l'icona da 300 px della scheda in
 * `docs/brand/logo/exports/` ([procedura](../docs/operations/MICROSOFT_STORE.md)).
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { chromium } from "@playwright/test";

import responsiveWidths from "../app/site-shot-widths.json" with { type: "json" };
import { localOrigin } from "../e2e/local-account.ts";

const base = process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? localOrigin;
const output = "public/site";
const languages = ["it", "en"];
const schemes = ["light", "dark"];

/**
 * Schermate: percorso dell'anteprima, scenario, finestra, elemento da ritagliare e densità. Le
 * pagine intere stanno a densità 1 perché il sito le mostra rimpicciolite; i dettagli a 2. `mobile`
 * cambia la finestra, ed eventualmente il ritaglio, della variante `<nome>-mobile` che il sito usa
 * sotto i 640 px, dove una schermata larga sarebbe illeggibile.
 */
const phone = { width: 390, height: 1400 };
const shots = [
  {
    name: "ordini",
    path: "/anteprima/ordini",
    scenario: "premium",
    avif: true,
    viewport: { width: 1280, height: 800 },
    scale: 1,
    mobile: { viewport: { width: 390, height: 640 }, scale: 2 },
  },
  {
    name: "scheda",
    path: "/anteprima/ordini",
    scenario: "premium",
    // In una colonna la scheda non condivide le righe con quella accanto: nessuno spazio vuoto.
    viewport: { width: 720, height: 1400 },
    element: 'article:has-text("27-10293-84756")',
    scale: 2,
    mobile: { viewport: phone },
  },
  {
    name: "negozi",
    path: "/anteprima/negozi",
    scenario: "premium",
    viewport: { width: 1180, height: 1000 },
    region: ["main h1", "main table"],
    scale: 2,
    // Su smartphone i negozi sono un elenco, non una tabella.
    mobile: { viewport: phone, region: ["main h1", "main ul"] },
  },
  {
    name: "sicurezza",
    path: "/anteprima/impostazioni/account",
    scenario: "premium",
    viewport: { width: 1000, height: 1600 },
    // Il bordo che separa il gruppo dall'email resta fuori dall'immagine.
    hide: { borderTop: 'section[aria-labelledby="security-methods"]' },
    region: [
      'section[aria-labelledby="security-methods"]',
      'section[aria-labelledby="security-sessions"]',
    ],
    scale: 2,
    // Su smartphone le sessioni allungherebbero troppo l'immagine.
    mobile: { viewport: phone, region: ['section[aria-labelledby="security-methods"]'] },
  },
];

/** Messaggio di un nuovo ordine come lo invia il bot, con l'ordine «ord-02» dell'anteprima. */
const telegram = {
  it: {
    title: "Nuovo ordine",
    today: "oggi",
    open: "Apri in FiscalBay",
    ebay: "Apri su eBay",
    copy: "Copia Codice Fiscale",
    total: "189,00 €",
  },
  en: {
    title: "New order",
    today: "today",
    open: "Open in FiscalBay",
    ebay: "Open on eBay",
    copy: "Copy tax code",
    total: "€189.00",
  },
};

/** Immagine dell'articolo del messaggio, letta dalla scheda dell'ordine nell'anteprima. */
let orderImage = "";

function telegramPage(language, scheme) {
  const t = telegram[language];
  const dark = scheme === "dark";
  const colors = dark
    ? {
        chat: "#0e1621",
        bubble: "#182533",
        text: "#f5f5f5",
        muted: "#7f91a4",
        quote: "#6ab3f3",
        button: "rgba(43,82,120,.75)",
        code: "#6ab3f3",
        head: "#17212b",
      }
    : {
        chat: "#c4d6a7",
        bubble: "#ffffff",
        text: "#000000",
        muted: "#7c8b95",
        quote: "#3a8fd6",
        // Più scuro di Telegram: il testo bianco dei pulsanti resta oltre 4,5:1 (5,6:1).
        button: "rgba(0,0,0,.5)",
        code: "#2b6cb0",
        head: "#ffffff",
      };
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body { margin: 0; font: 15px/1.4 -apple-system, "Segoe UI", Roboto, sans-serif; color: ${colors.text}; }
    #shot { width: 420px; background: ${colors.chat}; }
    header { display: flex; gap: 10px; align-items: center; padding: 10px 14px; background: ${colors.head}; }
    header img { width: 38px; height: 38px; border-radius: 50%; }
    header b { display: block; } header span { color: ${colors.muted}; font-size: 13px; }
    .chat { padding: 16px 12px 14px; display: grid; gap: 6px; }
    .bubble { background: ${colors.bubble}; border-radius: 14px 14px 14px 4px; padding: 8px 12px 6px; }
    code { font: 14px ui-monospace, Menlo, monospace; color: ${colors.code}; }
    blockquote { margin: 6px 0 2px; padding: 2px 8px; border-left: 3px solid ${colors.quote}; border-radius: 3px; background: ${colors.quote}1a; }
    .time { text-align: right; color: ${colors.muted}; font-size: 12px; }
    .media { display: block; width: 72px; height: 72px; margin: 6px 0 2px; border-radius: 8px; }
    .row { display: flex; gap: 6px; }
    .row span { flex: 1; text-align: center; padding: 9px 6px; border-radius: 10px; background: ${colors.button}; color: #fff; font-size: 14px; font-weight: 500; }
  </style></head><body><div id="shot">
    <header><img src="${base}/apple-touch-icon.png" alt=""><div><b>FiscalBay</b><span>bot</span></div></header>
    <div class="chat"><div class="bubble">
      🛒 <b>${t.title}</b> · Vintage Garage Italia<br>
      🧾 <code>RSSMRA80A41H501Y</code>
      <blockquote>👤 Maria Rossi<br>💶 <b>${t.total}</b><br>📦 1 × Casco jet anni 60 in fibra rosso restaurato vintage moto scooter taglia M<br>🕑 <i>${t.today} 14:22 · 27-10293-84756</i></blockquote>
      <img class="media" src="${orderImage}" alt="">
      <div class="time">14:22</div>
    </div>
    <div class="row"><span>🔗 ${t.open}</span><span>🛍 ${t.ebay}</span></div>
    <div class="row"><span>📋 ${t.copy}</span></div></div>
  </div></body></html>`;
}

/**
 * File dell'esportazione aperto in un foglio di calcolo: colonne dell'export e ordini
 * dell'anteprima, con il dato fiscale soltanto dove è disponibile.
 */
const sheet = {
  it: {
    file: "fiscalbay-ordini-2026-09-27.xlsx",
    columns: [
      "Numero ordine",
      "Data",
      "Acquirente",
      "Codice Fiscale",
      "Partita IVA",
      "Totale ordine",
    ],
    decimal: ",",
  },
  en: {
    file: "fiscalbay-orders-2026-09-27.xlsx",
    columns: ["Order number", "Date", "Buyer", "Tax code", "VAT number", "Order total"],
    decimal: ".",
  },
};
const sheetRows = [
  ["40-73156-20482", "27/09/2026 14:57", "Giorgio Neri", "NREGRG80A01G337P", "", "165.00"],
  ["27-10293-84756", "27/09/2026 14:22", "Maria Rossi", "RSSMRA80A41H501Y", "", "189.00"],
  ["05-48217-36194", "27/09/2026 12:40", "Luca Bianchi", "BNCLCU75C12F205G", "", "129.00"],
  [
    "16-84213-57096",
    "27/09/2026 12:00",
    "Società Cooperativa Agricola Val di Non",
    "",
    "01234567897",
    "1259.00",
  ],
  [
    "11-60325-94410",
    "25/09/2026 19:40",
    "Elena Galli",
    "GLLLNE82D45A794P",
    "03456789019",
    "212.00",
  ],
];

/**
 * `columns` sceglie le colonne e `compact` tiene i soli ordini con il Codice Fiscale: su smartphone
 * restano ordine, acquirente e Codice Fiscale in un foglio abbastanza stretto da leggersi.
 */
function sheetPage(language, scheme, columns = [0, 1, 2, 3, 4, 5], compact = false) {
  const t = sheet[language];
  const c =
    scheme === "dark"
      ? {
          bg: "#1f1f1f",
          bar: "#2b2b2b",
          grid: "#3a3a3a",
          text: "#e8e8e8",
          head: "#333",
          muted: "#9a9a9a",
          accent: "#4caf7a",
        }
      : {
          bg: "#ffffff",
          bar: "#f3f3f3",
          grid: "#dcdcdc",
          text: "#1f1f1f",
          head: "#f0f0f0",
          muted: "#6b6b6b",
          accent: "#1d7a46",
        };
  const letters = ["", ...columns.map((_, index) => "ABCDEF"[index])];
  const rows = [
    t.columns,
    ...sheetRows
      .filter((row) => !compact || row[3] !== "")
      .map((row) => [...row.slice(0, 5), row[5].replace(".", t.decimal)]),
  ].map((row) => columns.map((column) => row[column]));
  const cellClass = (row, column) =>
    row === 0
      ? ""
      : columns[column] === 5
        ? "num"
        : columns[column] === 3 || columns[column] === 4
          ? "code"
          : "";
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body { margin: 0; font: 13px -apple-system, "Segoe UI", Roboto, sans-serif; color: ${c.text}; }
    #shot { display: inline-block; background: ${c.bg}; border: 1px solid ${c.grid}; }
    .title { display: flex; gap: 8px; align-items: center; padding: 8px 12px; background: ${c.bar}; border-bottom: 1px solid ${c.grid}; }
    .title i { width: 16px; height: 16px; border-radius: 3px; background: ${c.accent}; }
    table { border-collapse: collapse; }
    td, th { border: 1px solid ${c.grid}; padding: 5px 9px; white-space: nowrap; text-align: left; }
    th { background: ${c.head}; color: ${c.muted}; font-weight: 500; text-align: center; }
    tr:nth-child(2) td { font-weight: 600; }
    td.num { text-align: right; } td.code { font-family: ui-monospace, Menlo, monospace; }
  </style></head><body><div id="shot">
    <div class="title"><i></i>${t.file}</div>
    <table><tr>${letters.map((letter) => `<th>${letter}</th>`).join("")}</tr>${rows
      .map(
        (row, index) =>
          `<tr><th>${index + 1}</th>${row
            .map((cell, column) => `<td class="${cellClass(index, column)}">${cell}</td>`)
            .join("")}</tr>`,
      )
      .join("")}</table>
  </div></body></html>`;
}

/** Riquadro che contiene gli elementi indicati, con un margine uniforme. */
async function region(page, selectors, margin = 16) {
  const boxes = await Promise.all(
    selectors.map((selector) => page.locator(selector).first().boundingBox()),
  );
  const left = Math.max(Math.min(...boxes.map((box) => box.x)) - margin, 0);
  const top = Math.max(Math.min(...boxes.map((box) => box.y)) - margin, 0);
  const right = Math.max(...boxes.map((box) => box.x + box.width)) + margin;
  const bottom = Math.max(...boxes.map((box) => box.y + box.height)) + margin;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** WebP dal PNG della schermata, codificato da Chromium: nessuno strumento esterno. */
async function webp(page, png) {
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), {
      width: image.naturalWidth,
      height: image.naturalHeight,
    });
    canvas.getContext("2d").drawImage(image, 0, 0);
    return {
      data: canvas.toDataURL("image/webp", 0.86).split(",")[1],
      width: image.naturalWidth,
      height: image.naturalHeight,
    };
  }, png.toString("base64"));
}

async function capture(browser, shot, language, scheme) {
  const context = await browser.newContext({
    viewport: shot.viewport,
    deviceScaleFactor: shot.scale,
    colorScheme: scheme,
    reducedMotion: "reduce",
    locale: language === "it" ? "it-IT" : "en-GB",
    timezoneId: "Europe/Rome",
  });
  const page = await context.newPage();
  const prefix = language === "it" ? "" : "/en";
  const preview = language === "it" ? "/anteprima" : "/en/preview";
  // Le azioni dell'app rifiutano le richieste senza l'origine del sito, come un browser la invia.
  // Le pagine inglesi si aprono dal percorso italiano con il redirect al nome inglese.
  const scenario = await page.request.post(`${base}${preview}`, {
    form: {
      scenario: shot.scenario,
      redirectTo: `${preview}/${language === "it" ? "ordini" : "orders"}`,
    },
    headers: { origin: new URL(base).origin },
    maxRedirects: 0,
  });
  if (scenario.status() >= 400) throw new Error(`Scenario ${shot.scenario} rifiutato.`);
  await page.goto(`${base}${prefix}${shot.path}`, { waitUntil: "networkidle" });
  await page.locator("#preview-scenario").waitFor();
  // La barra dell'anteprima non fa parte del prodotto.
  await page.evaluate(() => {
    document.querySelector("#preview-scenario")?.closest(".border-b")?.remove();
  });
  // Le barre fisse dell'app stanno nelle sole schermate a tutto schermo.
  if (shot.element || shot.region)
    await page.evaluate(() => {
      for (const element of document.querySelectorAll("body *"))
        if (getComputedStyle(element).position === "fixed") element.remove();
    });
  if (shot.hide?.borderTop)
    await page.locator(shot.hide.borderTop).evaluate((element) => {
      element.style.borderTop = "none";
    });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  if (shot.name === "scheda")
    orderImage = await page.locator(`${shot.element} img`).first().getAttribute("src");
  const png = shot.element
    ? await page.locator(shot.element).first().screenshot({ animations: "disabled" })
    : await page.screenshot({
        animations: "disabled",
        ...(shot.region ? { clip: await region(page, shot.region) } : {}),
      });
  if (shot.png) {
    await context.close();
    return png;
  }
  const encoded = await webp(page, png);
  await context.close();
  return encoded;
}

async function captureHtml(browser, html, scheme) {
  const page = await browser.newPage({ deviceScaleFactor: 2, colorScheme: scheme });
  await page.setContent(html, { waitUntil: "networkidle" });
  const png = await page.locator("#shot").screenshot();
  const encoded = await webp(page, png);
  await page.close();
  return encoded;
}

/** Versione di una schermata per lingua: cambia con il contenuto di una qualsiasi variante. */
const shotVersion = (name, language) => {
  const hash = createHash("sha256");
  const variant = new RegExp(`^${name}-${language}-(?:light|dark)(?:-\\d+)?\\.\\w+$`, "u");
  for (const file of readdirSync(output)
    .filter((file) => variant.test(file))
    .toSorted())
    hash.update(file).update(readFileSync(path.join(output, file)));
  return hash.digest("hex").slice(0, 10);
};

/** Dimensioni salvate più la versione di ogni schermata, dai file presenti in `public/site`. */
const versionedShots = (sizes) =>
  Object.fromEntries(
    Object.entries(sizes).map(([name, byLanguage]) => [
      name,
      Object.fromEntries(
        Object.entries(byLanguage).map(([language, size]) => [
          language,
          { ...size, version: shotVersion(name, language) },
        ]),
      ),
    ]),
  );

/** Produce le varianti anche quando le schermate originali non cambiano. */
const resizeShot = (name, language, scheme, avif) => {
  const file = path.join(output, `${name}-${language}-${scheme}.webp`);
  const convert = (format, quality, width) =>
    execFileSync("magick", [
      file,
      ...(width ? ["-resize", `${width}x`] : []),
      "-quality",
      String(quality),
      file.replace(/\.webp$/u, `${width ? `-${width}` : ""}.${format}`),
    ]);
  if (avif) convert("avif", 60);
  for (const width of responsiveWidths[name]?.widths ?? []) {
    convert("webp", 86, width);
    if (avif) convert("avif", 60, width);
  }
};

if (["--versions", "--resize"].includes(process.argv[2])) {
  const saved = JSON.parse(readFileSync("app/site-shots.json", "utf8"));
  if (process.argv[2] === "--resize")
    for (const name of Object.keys(responsiveWidths))
      for (const language of languages)
        for (const scheme of schemes)
          resizeShot(name, language, scheme, name === "ordini" || name === "ordini-mobile");
  writeFileSync("app/site-shots.json", `${JSON.stringify(versionedShots(saved), null, 2)}\n`);
  process.exit(0);
}

/**
 * Schermate della scheda del Microsoft Store: la finestra dell'app installata a tutto schermo, alla
 * misura minima dello Store (1366×768) e a densità 2, in PNG, nel tema chiaro e nelle due lingue.
 */
const storeShots = [
  { name: "1-ordini", path: "/anteprima/ordini" },
  { name: "2-ordine", path: "/anteprima/ordini/ord-02" },
  { name: "3-negozi", path: "/anteprima/negozi" },
  { name: "4-notifiche", path: "/anteprima/impostazioni/notifiche" },
  { name: "5-esportazione", path: "/anteprima/impostazioni/esportazione" },
].map((shot) => ({
  ...shot,
  scenario: "premium",
  viewport: { width: 1366, height: 768 },
  scale: 2,
  png: true,
}));

if (process.argv.includes("--store")) {
  const browser = await chromium.launch();
  const storeOutput = "build/microsoft-store";
  mkdirSync(storeOutput, { recursive: true });
  for (const language of languages)
    for (const shot of storeShots) {
      const file = path.join(storeOutput, `${language}-${shot.name}.png`);
      writeFileSync(file, await capture(browser, shot, language, "light"));
      console.log(file);
    }
  // Immagini del logo della scheda dagli asset approvati, sul blu del marchio: l'icona quadrata
  // da 300 px, l'immagine della confezione 1:1 con il simbolo e la locandina 9:16 con il logo.
  const svg = (name) =>
    `data:image/svg+xml;base64,${readFileSync(`docs/brand/logo/${name}.svg`).toString("base64")}`;
  const logos = [
    {
      file: "fiscalbay-app-icon-300",
      width: 300,
      height: 300,
      image: "fiscalbay-app-icon",
      size: 1,
    },
    {
      file: "fiscalbay-store-box-2160",
      width: 2160,
      height: 2160,
      image: "fiscalbay-icon-dark",
      size: 0.5,
    },
    {
      file: "fiscalbay-store-poster-1440x2160",
      width: 1440,
      height: 2160,
      image: "fiscalbay-logo-dark",
      size: 0.78,
    },
  ];
  for (const logo of logos) {
    const page = await browser.newPage({ viewport: { width: logo.width, height: logo.height } });
    await page.setContent(
      `<body style="margin:0;height:100vh;display:grid;place-items:center;background:#0E3372"><img src="${svg(logo.image)}" style="width:${logo.size * 100}%"></body>`,
    );
    const file = `docs/brand/logo/exports/${logo.file}.png`;
    writeFileSync(file, await page.screenshot());
    console.log(file);
    await page.close();
  }
  await browser.close();
  process.exit(0);
}

const browser = await chromium.launch();
mkdirSync(output, { recursive: true });
const sizes = {};
const write = async (name, language, scheme, image, scale, avif = false) => {
  const file = `${name}-${language}-${scheme}.webp`;
  const bytes = Buffer.from(image.data, "base64");
  writeFileSync(path.join(output, file), bytes);
  resizeShot(name, language, scheme, avif);
  // Dimensioni CSS della variante chiara: il tema scuro ha la stessa impaginazione.
  if (scheme === "light") {
    sizes[name] ??= {};
    sizes[name][language] = {
      width: Math.round(image.width / scale),
      height: Math.round(image.height / scale),
    };
  }
  console.log(`${file} ${(bytes.length / 1024).toFixed(0)} KiB`);
};
for (const language of languages)
  for (const scheme of schemes) {
    for (const shot of shots) {
      await write(
        shot.name,
        language,
        scheme,
        await capture(browser, shot, language, scheme),
        shot.scale,
        shot.avif,
      );
      if (shot.mobile) {
        const mobile = { ...shot, ...shot.mobile };
        await write(
          `${shot.name}-mobile`,
          language,
          scheme,
          await capture(browser, mobile, language, scheme),
          mobile.scale,
          shot.avif,
        );
      }
    }
    await write(
      "telegram",
      language,
      scheme,
      await captureHtml(browser, telegramPage(language, scheme), scheme),
      2,
    );
    await write(
      "esportazione",
      language,
      scheme,
      await captureHtml(browser, sheetPage(language, scheme), scheme),
      2,
    );
    await write(
      "esportazione-mobile",
      language,
      scheme,
      await captureHtml(browser, sheetPage(language, scheme, [0, 2, 3], true), scheme),
      2,
    );
  }
await browser.close();
writeFileSync("app/site-shots.json", `${JSON.stringify(versionedShots(sizes), null, 2)}\n`);
