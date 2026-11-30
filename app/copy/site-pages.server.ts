import type { GuidePath } from "../app-links";
import type { Language } from "../i18n";

/**
 * Guide richiamate dalle pagine del sito. Percorsi scritti per intero perché lo script delle
 * immagini social legge questi testi con Node, senza risolvere gli import dell'app.
 */
const exportGuidePath = "/guide/esportare-ordini-ebay-excel-csv" satisfies GuidePath;
const comparisonGuidePath = "/guide/confronto-console-venditori-ebay-ready-pro" satisfies GuidePath;
const findGuidePath = "/guide/trovare-codice-fiscale-ordini-ebay" satisfies GuidePath;
const notVisibleGuidePath = "/guide/codice-fiscale-non-visibile-ordine-ebay" satisfies GuidePath;
const invoiceGuidePath = "/guide/codice-fiscale-fattura-elettronica-ebay" satisfies GuidePath;
const probayGuidePath = "/guide/alternativa-probay-codice-fiscale-ebay" satisfies GuidePath;
/** Ordini della demo pubblica, aperti dalla FAQ. */
const demoPath = "/demo/ordini";

/**
 * Testi delle pagine del sito pubblico. Restano sul server: i loader li consegnano già risolti alla
 * pagina, così il JavaScript dell'app e del sito non li scarica. Barra e footer usano i testi
 * comuni dell'interfaccia.
 */
const it = {
  home: {
    title: "Recupera il Codice Fiscale degli acquirenti eBay",
    description:
      "Recupera e gestisci il Codice Fiscale dei tuoi ordini eBay, quando disponibile su eBay, con sincronizzazione automatica, export e notifiche.",
    hero: "FiscalBay: trova e gestisci il Codice Fiscale degli acquirenti eBay.",
    body: "Colleghi il tuo negozio eBay e FiscalBay riporta il Codice Fiscale dell’acquirente, quando disponibile su eBay, pronto da copiare ed esportare. Anche la Partita IVA, se c’è.",
    howItWorks: "Come funziona",
    demo: "Guarda la demo",
    trust: [
      "API ufficiali eBay",
      "Pagamenti sicuri gestiti da Stripe",
      "Nessuna carta per iniziare",
    ],
    steps: [
      {
        title: "Collega eBay",
        body: "Accedi a eBay e autorizzi FiscalBay a leggere i tuoi ordini.",
      },
      {
        title: "FiscalBay legge gli ordini",
        body: "Importa gli ordini recenti, poi legge da solo i nuovi e individua il Codice Fiscale, quando disponibile su eBay.",
      },
      {
        title: "Consulta, copia ed esporta",
        body: "Copi il dato con un clic ed esporti gli ordini. Con Pro ricevi anche le notifiche su Telegram.",
      },
    ],
    showcaseTitle: "Dentro FiscalBay",
    highlights: [
      {
        shot: "scheda",
        title: "Il Codice Fiscale nella scheda dell’ordine",
        body: "Ogni ordine mostra acquirente, indirizzo di fatturazione e Codice Fiscale, quando disponibile su eBay, pronto da copiare con un clic. Se c’è, anche la Partita IVA.",
        premium: false,
      },
      {
        shot: "telegram",
        title: "Ogni nuovo ordine su Telegram",
        body: "Il bot ti scrive appena arriva un ordine, con il Codice Fiscale da copiare direttamente dal messaggio.",
        premium: true,
      },
      {
        shot: "esportazione",
        title: "Un file pronto per la fatturazione",
        body: "Ordini, acquirenti, Codice Fiscale e Partita IVA in CSV o XLSX, da importare nel gestionale o nel software di fatturazione.",
        premium: false,
      },
      {
        shot: "negozi",
        title: "Tutti i tuoi negozi eBay",
        body: "Colleghi più negozi e li tieni aggiornati insieme: per ognuno vedi collegamento, ultima lettura e ordini importati.",
        premium: true,
      },
    ],
    premium: "Pro",
    plansTitle: "Piani",
    freePlan: "Free",
    freePrice: "0 €",
    premiumPlan: "Pro",
    premiumGross: (monthly: string, annual: string) =>
      `${monthly} al mese o ${annual} all’anno con IVA italiana al 22%`,
    premiumBody:
      "Ordini da sbloccare senza limite per ciclo, più negozi, un anno di storico, XLSX e notifiche Telegram.",
    premiumTrial: "Prova di 14 giorni senza carta.",
    freeMonths: (months: number) => `${months} mesi gratis`,
    faqTitle: "Domande frequenti",
    faqLink: "Tutte le domande",
    allFeatures: "Tutte le funzionalità",
    comparisonLink: "FiscalBay, Console venditori eBay e Ready Pro a confronto",
    /** Guide sulla domanda principale e sull'alternativa a ProBay, con l'ancora della loro query. */
    guideLinks: [
      {
        label: "Dove trovare il Codice Fiscale dell’acquirente eBay",
        path: findGuidePath,
        afterIntro: true,
      },
      { label: "Alternativa a ProBay per il Codice Fiscale", path: probayGuidePath },
    ],
    pricingLink: "Vedi i prezzi",
    closing: "Prova FiscalBay con il tuo negozio eBay.",
    freeQuota: (base: number) => `Con il piano Free sblocchi ${base} ordini ogni 7 giorni.`,
    freePromotion: (quota: number, date: string | null, base: number) =>
      date
        ? `Promozione Free: ${quota} ordini da sbloccare ogni 7 giorni nei cicli che iniziano entro il ${date}, poi ${base}.`
        : `Promozione Free per un periodo limitato: ${quota} ordini da sbloccare ogni 7 giorni invece di ${base}.`,
  },
  features: {
    title: "Funzionalità per Codice Fiscale e Partita IVA degli ordini eBay",
    /** Titolo della scheda e dei risultati di ricerca, che comincia dalla parola chiave. */
    metaTitle: "Codice Fiscale e Partita IVA dagli ordini eBay",
    description:
      "Codice Fiscale e Partita IVA dagli ordini eBay, sincronizzazione automatica, ricerca, export CSV e XLSX, notifiche Telegram e più negozi.",
    lead: "Il Codice Fiscale dei tuoi ordini eBay a portata di mano, dal collegamento del negozio all’export.",
    premium: "Pro",
    showcase: [
      {
        shot: "scheda",
        title: "Codice Fiscale e Partita IVA",
        body: "FiscalBay mostra il Codice Fiscale indicato dall’acquirente, quando disponibile su eBay, e la Partita IVA se c’è. Lo copi con un clic, senza spazi e in maiuscolo; quando manca, un modello di messaggio ti aiuta a chiederlo.",
        premium: false,
        guide: {
          label: "FiscalBay, Console venditori eBay e Ready Pro a confronto",
          path: comparisonGuidePath,
        },
      },
      {
        shot: "ordini",
        title: "Ordini in un solo elenco",
        body: "Gli ordini dei tuoi negozi insieme, con ricerca per ordine, acquirente, articolo, SKU o Codice Fiscale e filtri per negozio, periodo, pagamento, spedizione e stato del Codice Fiscale.",
        premium: false,
      },
      {
        shot: "esportazione",
        title: "Export CSV e XLSX",
        body: "Esporti gli ordini in CSV, una riga per ordine o per articolo, pronti per il gestionale o il software di fatturazione. Con Pro anche in XLSX, con le colonne che scegli e le configurazioni salvate.",
        premium: false,
        guide: { label: "Guida all’esportazione", path: exportGuidePath },
      },
      {
        shot: "telegram",
        title: "Notifiche Telegram",
        body: "Ricevi su Telegram i nuovi ordini con il Codice Fiscale, oppure un riepilogo, e lo copi dal messaggio.",
        premium: true,
        guide: { label: "Codice Fiscale non visibile nell’ordine eBay", path: notVisibleGuidePath },
      },
      {
        shot: "negozi",
        title: "Più negozi e un anno di storico",
        body: "Il piano Free ha un negozio attivo, sostituibile ogni 90 giorni, e gli ultimi 30 giorni di ordini. Pro collega più negozi e conserva un anno di storico.",
        premium: true,
      },
    ],
    items: [
      {
        title: "Sincronizzazione automatica",
        body: "Al collegamento importa gli ordini recenti, poi legge da solo i nuovi ordini e gli aggiornamenti, anche quando non sei collegato.",
        premium: false,
      },
      {
        title: "Suggerimenti dagli ordini precedenti",
        body: "Se un acquirente ha già comprato da te, FiscalBay propone Codice Fiscale o Partita IVA dei suoi ordini precedenti, separati da quelli dell’ordine.",
        premium: true,
      },
    ],
    security: "Sola lettura su eBay, token cifrati e dati conservati nell’Unione Europea.",
    securityLink: "Come proteggiamo i dati",
  },

  pricing: {
    title: "Prezzi per il Codice Fiscale degli ordini eBay",
    /** Titolo della scheda e dei risultati di ricerca, che comincia dalla parola chiave. */
    metaTitle: "Prezzi per il Codice Fiscale degli ordini eBay",
    description:
      "Piano Free gratuito e Pro mensile, annuale o a vita per recuperare il Codice Fiscale dagli ordini eBay. Prova Pro di 14 giorni senza carta.",
    lead: "Inizia gratis. Passa a Pro quando ti servono più ordini, più negozi e più storico.",
    free: "Free",
    freePrice: "0 €",
    freeItems: (quota: number | null) => [
      quota === null
        ? "Ordini da sbloccare ogni 7 giorni"
        : `${quota} ordini da sbloccare ogni 7 giorni`,
      "Un negozio eBay attivo",
      "Ultimi 30 giorni di ordini",
      "Export CSV",
    ],
    premium: "Pro",
    premiumItems: [
      "Ordini da sbloccare senza limite per ciclo",
      "Più negozi eBay attivi",
      "Un anno di storico",
      "XLSX e notifiche Telegram",
    ],
    offers: {
      monthly: {
        name: "Mensile",
        period: "al mese",
        note: "Si rinnova ogni mese.",
        choose: "Scegli il mensile",
      },
      annual: {
        name: "Annuale",
        period: "all’anno",
        note: (months: number) => `12 mesi al prezzo di ${months}.`,
        choose: "Scegli l’annuale",
      },
      lifetime: {
        name: "A vita",
        period: "una tantum",
        note: "Pagamento unico, senza rinnovi.",
        choose: "Scegli a vita",
      },
    },
    best: "Più conveniente",
    vat: "+ IVA",
    soldOut: "Esaurito",
    soldOutBody: "I posti a vita sono finiti.",
    owned: "Hai già Pro a vita: tutte le funzioni Pro sono attive, senza rinnovi.",
    ownedLink: "Apri Piano e pagamenti",
    trialTitle: "Prova Pro per 14 giorni",
    trialBody:
      "Senza carta e senza rinnovo automatico. La attivi quando vuoi dopo la prima lettura riuscita di un negozio; alla fine torni al Free e gli ordini sbloccati restano tali.",
    purchaseNote: "Pro si acquista dall’app, dopo la prima lettura riuscita di un negozio.",
    closed: "I nuovi acquisti di Pro e le prove sono sospesi per ora.",
    taxNote:
      "Prezzi IVA esclusa. Stripe gestisce il pagamento e calcola le imposte del tuo paese e il totale, anche nella tua valuta, prima di pagare. Ricevute e fatture arrivano da Stripe.",
    compare: "Confronto dei piani",
    comparisonLink: "FiscalBay, Console venditori eBay e Ready Pro a confronto",
    probayLink: "Alternativa a ProBay per il Codice Fiscale",
    paymentsTitle: "Domande sui pagamenti",
    feature: "Funzione",
    included: "Incluso",
    notIncluded: "Non incluso",
    rows: {
      stores: {
        label: "Negozi eBay attivi",
        free: "1, sostituibile ogni 90 giorni",
        premium: "Più negozi",
      },
      history: { label: "Storico degli ordini", free: "Ultimi 30 giorni", premium: "Un anno" },
      unlocks: {
        label: "Ordini da sbloccare",
        free: (quota: number | null) =>
          quota === null ? "Ogni 7 giorni" : `${quota} ogni 7 giorni`,
        premium: "Senza limite per ciclo",
      },
      browse: "Consultazione, ricerca e filtri",
      csv: "Export CSV",
      xlsx: "XLSX, colonne a scelta e configurazioni",
      suggestions: "Suggerimenti dagli ordini precedenti",
      telegram: "Notifiche Telegram",
      support: "Assistenza",
    },
  },
  security: {
    title: "Sicurezza dei dati dei tuoi ordini eBay",
    /** Titolo della scheda e dei risultati di ricerca, che comincia dalla parola chiave. */
    metaTitle: "Sicurezza dei dati degli ordini eBay",
    description:
      "Come FiscalBay protegge l’accesso al tuo negozio eBay e i dati dei tuoi ordini: sola lettura, token cifrati e dati nell’Unione Europea.",
    lead: "FiscalBay legge i tuoi ordini e non li modifica. Ecco come proteggiamo l’accesso e i dati.",
    summaryTitle: "In breve",
    summary: [
      {
        title: "Solo lettura",
        body: "FiscalBay chiede a eBay soltanto di leggere gli ordini e l’identità del negozio e di avvisarlo dei nuovi ordini.",
      },
      {
        title: "Dati nell’Unione Europea",
        body: "Ordini, Codici Fiscali, Partite IVA e file esportati restano sui server del nostro fornitore di hosting nell’Unione Europea. Pagamenti, assistenza e Telegram seguono i fornitori indicati nell’Informativa privacy.",
      },
      {
        title: "Accesso protetto",
        body: "Passkey, Google, eBay o password, con le sessioni attive sotto il tuo controllo.",
      },
      {
        title: "Pagamenti con Stripe",
        body: "I dati della carta restano a Stripe: FiscalBay non li vede.",
      },
    ],
    detailsTitle: "Nel dettaglio",
    details: [
      {
        title: "Collegamento a eBay",
        body: "Colleghi il negozio dalla pagina di autorizzazione di eBay, senza dare la tua password a FiscalBay. FiscalBay legge ordini e identità del negozio e riceve da eBay l’avviso dei nuovi ordini: non modifica ordini, annunci o messaggi. I token di accesso sono conservati cifrati e puoi revocarli scollegando il negozio o dal tuo account eBay.",
      },
      {
        title: "Chi vede i tuoi dati",
        body: "Ogni account vede soltanto i propri negozi e i propri ordini: ogni pagina, ricerca ed export ricontrolla sul server permessi e piano. Una ricerca per Codice Fiscale non finisce nell’indirizzo della pagina. I file esportati si scaricano soltanto dal tuo account e scadono entro 24 ore.",
      },
      {
        title: "Quanto conserviamo",
        body: "Gli ordini restano consultabili nella finestra del tuo piano: 30 giorni con Free, un anno con Pro. Quando elimini un negozio o l’account, i suoi dati vengono cancellati, salvo i pochi dati minimi indicati nell’Informativa privacy.",
      },
      {
        title: "Accesso all’account",
        body: "Accedi con passkey, Google, eBay oppure email e password. Per collegare un negozio serve l’indirizzo email confermato. In Impostazioni › Account vedi le sessioni attive e chiudi quelle che non riconosci.",
      },
    ],
    notTitle: "Cosa non facciamo",
    not: [
      "Non modifichiamo nulla sul tuo account eBay.",
      "Non ti chiediamo la password di eBay.",
      "Non vendiamo i dati e non li usiamo per pubblicità.",
      "Non usiamo i dati di eBay o degli acquirenti per addestrare intelligenze artificiali.",
    ],
    reportTitle: "Segnala un problema di sicurezza",
    report: "Hai trovato una vulnerabilità? Scrivi a",
  },
  faq: {
    title: "Domande frequenti",
    /**
     * Titolo della scheda e dei risultati di ricerca, con il nome della pagina e poi la parola
     * chiave.
     */
    metaTitle: "Domande frequenti | Codice Fiscale su eBay",
    description:
      "Risposte su FiscalBay: come ottenere Codice Fiscale e Partita IVA dagli ordini eBay, piani, prova Pro, pagamenti, permessi e dati.",
    items: [
      {
        topic: { id: "codice-fiscale", title: "FiscalBay e il Codice Fiscale" },
        q: "Cos’è FiscalBay?",
        a: "Un servizio web che legge i tuoi ordini eBay e ti mostra il Codice Fiscale dell’acquirente, quando disponibile su eBay, pronto da copiare ed esportare.",
      },
      {
        q: "Posso vedere FiscalBay prima di registrarmi?",
        a: "Sì: la demo apre l’app con ordini e negozi di esempio. Non serve registrarsi, lasciare l’email o collegare eBay.",
        guide: { label: "Apri la demo", path: demoPath },
      },
      {
        q: "eBay riporta sempre il Codice Fiscale?",
        a: "No. FiscalBay mostra il dato soltanto quando l’acquirente lo ha indicato ed eBay lo rende disponibile. Ordini senza dato non consumano sblocchi.",
      },
      {
        q: "FiscalBay mostra anche la Partita IVA?",
        a: "Sì: se l’acquirente indica una Partita IVA, la trovi accanto al Codice Fiscale o al suo posto.",
      },
      {
        q: "FiscalBay emette la fattura elettronica?",
        a: "No. FiscalBay ti dà Codice Fiscale e Partita IVA dell’acquirente da usare nel tuo gestionale o nel software di fatturazione, anche con l’export.",
        guide: { label: "Fattura elettronica delle vendite eBay", path: invoiceGuidePath },
      },
      {
        q: "Dove trovo il Codice Fiscale dell’acquirente di un ordine eBay?",
        a: "Quando l’acquirente lo indica, eBay lo associa all’ordine. FiscalBay lo legge con le API ufficiali e lo mostra nella scheda dell’ordine, con ricerca ed export, senza aprire gli ordini uno alla volta su eBay.",
        guide: {
          label: "Dove trovare il Codice Fiscale dell’acquirente eBay",
          path: findGuidePath,
        },
      },
      {
        q: "Posso esportare gli ordini eBay in Excel con il Codice Fiscale?",
        a: "Sì. Con il piano Free esporti in CSV, che Excel apre direttamente; con Pro anche in XLSX, con le colonne che scegli.",
        guide: { label: "Guida all’esportazione", path: exportGuidePath },
      },
      {
        q: "Posso ricevere il Codice Fiscale dei nuovi ordini senza aprire FiscalBay?",
        a: "Sì, con Pro: le notifiche Telegram ti portano ogni nuovo ordine con il Codice Fiscale, quando disponibile su eBay, pronto da copiare.",
      },
      {
        q: "FiscalBay è un’app da installare?",
        a: "No: si apre dal browser, su computer e telefono. Se preferisci un’app, la installi dal browser oppure, su Windows, dal Microsoft Store.",
      },
      {
        topic: { id: "piani", title: "Piani e pagamenti" },
        q: "Serve una carta per iniziare?",
        payment: true,
        a: "No. Il piano Free è gratuito e la prova Pro di 14 giorni non chiede una carta.",
      },
      {
        q: "Cosa succede alla fine della prova?",
        payment: true,
        a: "Torni al Free senza addebiti. Gli ordini con il dato arrivato durante la prova restano sbloccati.",
      },
      {
        q: "Come si paga Pro?",
        payment: true,
        a: "Con Stripe, che gestisce pagamento, imposte, ricevute e fatture. Disdici quando vuoi da Stripe: Pro resta attivo fino alla fine del periodo pagato.",
      },
      {
        q: "Posso chiedere un rimborso?",
        payment: true,
        a: "Recesso e rimborsi seguono le condizioni di Stripe mostrate prima del pagamento, fermi i diritti che la legge ti riconosce come consumatore. Per altri casi scrivi all’assistenza, che li valuta uno per uno. I dettagli sono nei Termini di servizio.",
      },
      {
        q: "Cos’è il piano a vita?",
        payment: true,
        a: "Pro con un pagamento unico, senza rinnovi. I posti sono venti in tutto.",
      },
      {
        q: "Posso collegare più negozi eBay?",
        a: "Con Free hai un negozio attivo, sostituibile ogni 90 giorni. Con Pro colleghi più negozi.",
      },
      {
        topic: { id: "dati", title: "Permessi e dati" },
        q: "Quali permessi chiede FiscalBay su eBay?",
        a: "Soltanto la lettura degli ordini e dell’identità del negozio. FiscalBay non modifica nulla sul tuo account eBay.",
      },
      {
        q: "Dove sono conservati i dati?",
        a: "Ordini, Codici Fiscali, Partite IVA e file esportati sono conservati sui server del nostro fornitore di hosting nell’Unione Europea. Pagamenti, assistenza e Telegram seguono i fornitori indicati nell’Informativa privacy. Quando elimini un negozio o l’account, i suoi dati vengono cancellati, salvo i pochi dati minimi indicati nell’Informativa privacy.",
      },
    ],
    topicsTitle: "Argomenti",
    more: "Non trovi la risposta?",
    support: "Vai al Supporto",
  },
  /** Testi alternativi delle schermate del prodotto, una per immagine. */
  shots: {
    ordini: "Elenco Ordini di FiscalBay con filtri, Codice Fiscale e Partita IVA degli acquirenti",
    scheda: "Scheda di un ordine eBay con acquirente, indirizzo e Codice Fiscale da copiare",
    esportazione: "File degli ordini esportato da FiscalBay con Codice Fiscale e Partita IVA",
    telegram: "Messaggio del bot Telegram di FiscalBay per un nuovo ordine con il Codice Fiscale",
    negozi: "Negozi eBay collegati a FiscalBay con stato, ultima lettura e ordini importati",
    sicurezza: "Metodi di accesso e sessioni attive nelle Impostazioni di FiscalBay",
  },
  legal: {
    description: {
      termini: "Termini di servizio di FiscalBay.",
      privacy: "Informativa privacy di FiscalBay.",
    },
  },
  /** Invito alla demo in home e in Funzionalità. */
  demo: {
    title: "Guarda FiscalBay con ordini di esempio",
    body: "La demo apre l’app con ordini e negozi di esempio: non serve registrarsi, lasciare l’email o collegare eBay.",
    link: "Apri la demo",
  },
};

type SitePagesCopy = typeof it;

const en: SitePagesCopy = {
  home: {
    title: "Get eBay buyers’ tax code (Codice Fiscale)",
    description:
      "Get and manage the tax code (Codice Fiscale) of your eBay orders, when eBay provides it, with automatic sync, export and notifications.",
    hero: "FiscalBay: find and manage your eBay buyers’ tax code (Codice Fiscale).",
    body: "Connect your eBay store and FiscalBay shows the buyer’s tax code (Codice Fiscale), when eBay provides it, ready to copy and export. The VAT number (Partita IVA) too, when there is one.",
    howItWorks: "How it works",
    demo: "See the demo",
    trust: ["Official eBay APIs", "Secure payments handled by Stripe", "No card to get started"],
    steps: [
      { title: "Connect eBay", body: "Sign in to eBay and allow FiscalBay to read your orders." },
      {
        title: "FiscalBay reads your orders",
        body: "It imports your recent orders, then reads new ones on its own and finds the tax code, when eBay provides it.",
      },
      {
        title: "Browse, copy and export",
        body: "Copy the tax code in one click and export your orders. With Pro you also get notifications on Telegram.",
      },
    ],
    showcaseTitle: "Inside FiscalBay",
    highlights: [
      {
        shot: "scheda",
        title: "The tax code on the order card",
        body: "Every order shows the buyer, billing address and tax code, when eBay provides it, ready to copy in one click. The VAT number too, when there is one.",
        premium: false,
      },
      {
        shot: "telegram",
        title: "Every new order on Telegram",
        body: "The bot writes to you as soon as an order arrives, with the tax code to copy straight from the message.",
        premium: true,
      },
      {
        shot: "esportazione",
        title: "A file ready for invoicing",
        body: "Orders, buyers, tax codes and VAT numbers as CSV or XLSX, to import into your management or invoicing software.",
        premium: false,
      },
      {
        shot: "negozi",
        title: "All your eBay stores",
        body: "Connect several stores and keep them up to date together: for each one you see the connection, last read and imported orders.",
        premium: true,
      },
    ],
    premium: "Pro",
    plansTitle: "Plans",
    freePlan: "Free",
    freePrice: "€0",
    premiumPlan: "Pro",
    premiumGross: (monthly, annual) =>
      `${monthly} per month or ${annual} per year with 22% Italian VAT`,
    premiumBody:
      "Unlimited orders to unlock per cycle, more stores, one year of history, XLSX and Telegram notifications.",
    premiumTrial: "14-day trial with no card.",
    freeMonths: (months) => `${months} months free`,
    faqTitle: "Frequently asked questions",
    faqLink: "All questions",
    allFeatures: "All features",
    comparisonLink: "FiscalBay, eBay Seller Hub and Ready Pro compared",
    guideLinks: [
      { label: "Where to find an eBay buyer’s tax code", path: findGuidePath, afterIntro: false },
      { label: "ProBay alternative for the tax code", path: probayGuidePath },
    ],
    pricingLink: "See pricing",
    closing: "Try FiscalBay with your eBay store.",
    freeQuota: (base) => `On the Free plan you unlock ${base} orders every 7 days.`,
    freePromotion: (quota, date, base) =>
      date
        ? `Free promotion: ${quota} orders to unlock every 7 days in cycles starting by ${date}, then ${base}.`
        : `Free promotion for a limited time: ${quota} orders to unlock every 7 days instead of ${base}.`,
  },
  features: {
    title: "Features for your eBay buyers’ tax code and VAT number",
    metaTitle: "eBay buyers’ tax code and VAT number",
    description:
      "Tax code (Codice Fiscale) and VAT number from your eBay orders, automatic sync, search, CSV and XLSX export, Telegram alerts and multiple stores.",
    lead: "The tax code (Codice Fiscale) of your eBay orders at hand, from connecting your store to exporting.",
    premium: "Pro",
    showcase: [
      {
        shot: "scheda",
        title: "Tax code and VAT number",
        body: "FiscalBay shows the tax code (Codice Fiscale) the buyer entered, when eBay provides it, and the VAT number (Partita IVA) when there is one. Copy it in one click, without spaces and in capitals; when it is missing, a message template helps you ask for it.",
        premium: false,
        guide: {
          label: "FiscalBay, eBay Seller Hub and Ready Pro compared",
          path: comparisonGuidePath,
        },
      },
      {
        shot: "ordini",
        title: "All orders in one list",
        body: "Orders from all your stores together, with search by order, buyer, item, SKU or tax code and filters by store, period, payment, shipping and tax code status.",
        premium: false,
      },
      {
        shot: "esportazione",
        title: "CSV and XLSX export",
        body: "Export your orders as CSV, one row per order or per item, ready for your management or invoicing software. With Pro as XLSX too, with the columns you choose and saved configurations.",
        premium: false,
        guide: { label: "Export guide", path: exportGuidePath },
      },
      {
        shot: "telegram",
        title: "Telegram notifications",
        body: "Get new orders with their tax code on Telegram, or a digest, and copy it from the message.",
        premium: true,
        guide: { label: "Tax code not visible on the eBay order", path: notVisibleGuidePath },
      },
      {
        shot: "negozi",
        title: "More stores and a year of history",
        body: "The Free plan has one active store, replaceable every 90 days, and the last 30 days of orders. Pro connects more stores and keeps a year of history.",
        premium: true,
      },
    ],
    items: [
      {
        title: "Automatic sync",
        body: "When you connect, it imports your recent orders, then reads new orders and updates on its own, even when you are not signed in.",
        premium: false,
      },
      {
        title: "Suggestions from earlier orders",
        body: "When a buyer has already bought from you, FiscalBay suggests the tax code or VAT number from their earlier orders, kept apart from the order’s own.",
        premium: true,
      },
    ],
    security: "Read-only access to eBay, encrypted tokens and data stored in the European Union.",
    securityLink: "How we protect your data",
  },

  pricing: {
    title: "Pricing for eBay buyers’ tax codes (Codice Fiscale)",
    metaTitle: "Pricing for eBay tax codes (Codice Fiscale)",
    description:
      "Free plan at no cost and Pro monthly, annual or lifetime to get the tax code (Codice Fiscale) from your eBay orders. 14-day Pro trial with no card.",
    lead: "Start for free. Move to Pro when you need more orders, more stores and more history.",
    free: "Free",
    freePrice: "€0",
    freeItems: (quota) => [
      quota === null ? "Orders to unlock every 7 days" : `${quota} orders to unlock every 7 days`,
      "One active eBay store",
      "Last 30 days of orders",
      "CSV export",
    ],
    premium: "Pro",
    premiumItems: [
      "Unlimited orders to unlock per cycle",
      "More active eBay stores",
      "One year of history",
      "XLSX and Telegram notifications",
    ],
    offers: {
      monthly: {
        name: "Monthly",
        period: "per month",
        note: "Renews every month.",
        choose: "Choose monthly",
      },
      annual: {
        name: "Annual",
        period: "per year",
        note: (months) => `12 months for the price of ${months}.`,
        choose: "Choose annual",
      },
      lifetime: {
        name: "Lifetime",
        period: "one-off",
        note: "One payment, no renewals.",
        choose: "Choose lifetime",
      },
    },
    best: "Best value",
    vat: "+ VAT",
    soldOut: "Sold out",
    soldOutBody: "Lifetime places have run out.",
    owned: "You already have Pro for life: every Pro feature is on, with no renewals.",
    ownedLink: "Open Plan and payments",
    trialTitle: "Try Pro for 14 days",
    trialBody:
      "No card and no automatic renewal. Start it whenever you like after a store’s first successful read; at the end you go back to Free and unlocked orders stay unlocked.",
    purchaseNote: "Pro is bought in the app, after a store’s first successful read.",
    closed: "New Pro purchases and trials are paused for now.",
    taxNote:
      "Prices exclude VAT. Stripe handles payment and works out your country’s taxes and the total, in your currency too, before you pay. Receipts and invoices come from Stripe.",
    compare: "Compare plans",
    comparisonLink: "FiscalBay, eBay Seller Hub and Ready Pro compared",
    probayLink: "ProBay alternative for the tax code",
    paymentsTitle: "Questions about payments",
    feature: "Feature",
    included: "Included",
    notIncluded: "Not included",
    rows: {
      stores: {
        label: "Active eBay stores",
        free: "1, replaceable every 90 days",
        premium: "More stores",
      },
      history: { label: "Order history", free: "Last 30 days", premium: "One year" },
      unlocks: {
        label: "Orders to unlock",
        free: (quota) => (quota === null ? "Every 7 days" : `${quota} every 7 days`),
        premium: "Unlimited per cycle",
      },
      browse: "Browsing, search and filters",
      csv: "CSV export",
      xlsx: "XLSX, chosen columns and configurations",
      suggestions: "Suggestions from earlier orders",
      telegram: "Telegram notifications",
      support: "Support",
    },
  },
  security: {
    title: "Security of your eBay order data",
    metaTitle: "Security of your eBay order data",
    description:
      "How FiscalBay protects access to your eBay store and your order data: read-only access, encrypted tokens and data in the European Union.",
    lead: "FiscalBay reads your orders and never changes them. Here is how we protect access and data.",
    summaryTitle: "In short",
    summary: [
      {
        title: "Read-only",
        body: "FiscalBay only asks eBay to read your orders and your store’s identity, and to notify it of new orders.",
      },
      {
        title: "Data in the European Union",
        body: "Orders, tax codes (Codici Fiscali), VAT numbers (Partite IVA) and exported files stay on our hosting provider’s servers in the European Union. Payments, support and Telegram follow the providers listed in the Privacy policy.",
      },
      {
        title: "Protected sign-in",
        body: "Passkey, Google, eBay or password, with active sessions under your control.",
      },
      {
        title: "Payments with Stripe",
        body: "Card details stay with Stripe: FiscalBay never sees them.",
      },
    ],
    detailsTitle: "In detail",
    details: [
      {
        title: "Connecting to eBay",
        body: "You connect your store from eBay’s authorisation page, without giving your password to FiscalBay. FiscalBay reads orders and your store’s identity and receives eBay’s notice of new orders: it does not change orders, listings or messages. Access tokens are stored encrypted, and you can revoke them by disconnecting the store or from your eBay account.",
      },
      {
        title: "Who sees your data",
        body: "Each account only sees its own stores and orders: every page, search and export checks permissions and plan again on the server. A search by tax code never ends up in the page address. Exported files can only be downloaded from your account and expire within 24 hours.",
      },
      {
        title: "How long we keep data",
        body: "Orders stay available within your plan’s window: 30 days on Free, one year on Pro. When you delete a store or your account, its data is erased, except for the minimal data listed in the Privacy policy.",
      },
      {
        title: "Signing in",
        body: "Sign in with a passkey, Google, eBay or email and password. Connecting a store requires a confirmed email address. In Settings › Account you see your active sessions and close the ones you do not recognise.",
      },
    ],
    notTitle: "What we don’t do",
    not: [
      "We don’t change anything on your eBay account.",
      "We don’t ask for your eBay password.",
      "We don’t sell data or use it for advertising.",
      "We don’t use eBay or buyer data to train artificial intelligence.",
    ],
    reportTitle: "Report a security issue",
    report: "Found a vulnerability? Write to",
  },
  faq: {
    title: "Frequently asked questions",
    metaTitle: "FAQ | Tax code (Codice Fiscale) on eBay",
    description:
      "Answers about FiscalBay: tax code (Codice Fiscale) and VAT number from eBay orders, plans, the Pro trial, payments, permissions and data.",
    items: [
      {
        topic: { id: "codice-fiscale", title: "FiscalBay and the tax code" },
        q: "What is FiscalBay?",
        a: "A web service that reads your eBay orders and shows you the buyer’s tax code (Codice Fiscale), when eBay provides it, ready to copy and export.",
      },
      {
        q: "Can I see FiscalBay before signing up?",
        a: "Yes: the demo opens the app with sample orders and stores. No sign-up, no email and no eBay connection needed.",
        guide: { label: "Open the demo", path: demoPath },
      },
      {
        q: "Does eBay always provide the tax code?",
        a: "No. FiscalBay shows it only when the buyer entered it and eBay makes it available. Orders without it do not use up unlocks.",
      },
      {
        q: "Does FiscalBay show the VAT number too?",
        a: "Yes: when the buyer enters a VAT number (Partita IVA), you find it next to the tax code or in its place.",
      },
      {
        q: "Does FiscalBay issue e-invoices?",
        a: "No. FiscalBay gives you the buyer’s tax code and VAT number to use in your management or invoicing software, including through export.",
        guide: { label: "Italian e-invoices for eBay sales", path: invoiceGuidePath },
      },
      {
        q: "Where do I find the buyer’s tax code for an eBay order?",
        a: "When the buyer enters it, eBay attaches it to the order. FiscalBay reads it through the official APIs and shows it on the order card, with search and export, without opening orders one by one on eBay.",
        guide: { label: "Where to find an eBay buyer’s tax code", path: findGuidePath },
      },
      {
        q: "Can I export eBay orders to Excel with the tax code?",
        a: "Yes. On the Free plan you export to CSV, which Excel opens directly; with Pro also to XLSX, with the columns you choose.",
        guide: { label: "Export guide", path: exportGuidePath },
      },
      {
        q: "Can I get the tax code of new orders without opening FiscalBay?",
        a: "Yes, with Pro: Telegram notifications bring you every new order with the tax code, when eBay provides it, ready to copy.",
      },
      {
        q: "Is FiscalBay an app I need to install?",
        a: "No: it opens in your browser, on computer and phone. If you prefer an app, install it from your browser or, on Windows, from the Microsoft Store.",
      },
      {
        topic: { id: "piani", title: "Plans and payments" },
        q: "Do I need a card to get started?",
        payment: true,
        a: "No. The Free plan costs nothing and the 14-day Pro trial does not ask for a card.",
      },
      {
        q: "What happens when the trial ends?",
        payment: true,
        a: "You go back to Free with no charge. Orders whose tax code or VAT number arrived during the trial stay unlocked.",
      },
      {
        q: "How do I pay for Pro?",
        payment: true,
        a: "With Stripe, which handles payment, taxes, receipts and invoices. Cancel whenever you like from Stripe: Pro stays active until the end of the paid period.",
      },
      {
        q: "Can I get a refund?",
        payment: true,
        a: "Withdrawal and refunds follow Stripe’s terms shown before payment. The rights the law grants you as a consumer are unaffected. For other cases write to support, which assesses them one by one. Details are in the Terms of service.",
      },
      {
        q: "What is the lifetime plan?",
        payment: true,
        a: "Pro with a single payment and no renewals. There are twenty places in total.",
      },
      {
        q: "Can I connect more than one eBay store?",
        a: "On Free you have one active store, replaceable every 90 days. With Pro you connect more stores.",
      },
      {
        topic: { id: "dati", title: "Permissions and data" },
        q: "Which permissions does FiscalBay ask for on eBay?",
        a: "Only reading your orders and your store’s identity. FiscalBay never changes anything on your eBay account.",
      },
      {
        q: "Where is the data stored?",
        a: "Orders, tax codes, VAT numbers and exported files are stored on our hosting provider’s servers in the European Union. Payments, support and Telegram follow the providers listed in the Privacy policy. When you delete a store or your account, its data is erased, except for the minimal data listed in the Privacy policy.",
      },
    ],
    topicsTitle: "Topics",
    more: "Can’t find the answer?",
    support: "Go to Support",
  },
  shots: {
    ordini: "FiscalBay order list with filters and the buyers’ tax codes and VAT numbers",
    scheda: "eBay order card with buyer, address and the tax code to copy",
    esportazione: "Order file exported from FiscalBay with tax codes and VAT numbers",
    telegram: "FiscalBay Telegram bot message for a new order with the tax code",
    negozi: "eBay stores connected to FiscalBay with status, last read and imported orders",
    sicurezza: "Sign-in methods and active sessions in FiscalBay Settings",
  },
  legal: {
    description: { termini: "FiscalBay terms of service.", privacy: "FiscalBay privacy policy." },
  },
  demo: {
    title: "See FiscalBay with sample orders",
    body: "The demo opens the app with sample orders and stores: no sign-up, no email and no eBay connection needed.",
    link: "Open the demo",
  },
};

export const sitePages: Record<Language, SitePagesCopy> = { it, en };
