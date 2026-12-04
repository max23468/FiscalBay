# Changelog

Modifiche rilevanti di FiscalBay 2.x. Le versioni `rc` sono release candidate interne del test; la Production riceve soltanto versioni pubblicate con il proprio rilascio, con il giorno scritto dalla promozione. Le parti «Novità» e «What's new» di una versione sono la pagina Novità dell'app.

## [2.1.4] - 2026-12-04

### Novità

#### Miglioramenti

- **Tipo di account modificabile.** Nelle Impostazioni dell’account puoi passare tra Privato e Azienda in qualsiasi momento.
- **Elenco ordini oltre 300 voci.** Puoi continuare a sfogliare gli ordini con «Carica altri» anche su elenchi molto lunghi.
- **Export Excel numerico.** Tutti gli importi in XLSX vengono esportati come numeri pronti per somme e formule.
- **Modello messaggi più flessibile.** Puoi salvare il modello nella lingua attiva anche se l’altra scheda è vuota e ripristinare il testo predefinito con un clic.

#### Correzioni

- **Registrazione e azioni account più scorrevoli.** La registrazione e le azioni dell’area personale procedono senza blocchi anti-bot, e i controlli esterni non fermano l’accesso in caso di rallentamenti.
- **Azioni sempre attive con avvisi eBay.** Durante un avviso di errore eBay i pulsanti per sincronizzare, riprovare o ricollegare un negozio restano disponibili.
- **Controlli fiscali più precisi.** La Partita IVA italiana viene riconosciuta anche con il prefisso `IT` e i Codici Fiscali non verificabili dal nome compaiono come nota discreta.

### What's new

#### Improvements

- **Editable account type.** You can switch between Private and Business anytime in Account settings.
- **Order list past 300 items.** You can keep paging through long order lists with “Load more”.
- **Numeric Excel exports.** All monetary amounts in XLSX files export as real numbers ready for formulas.
- **Flexible message template.** You can save the active language template even when the other tab is blank, and reset to the default text in one click.

#### Fixes

- **Smoother sign-up and account actions.** Registration and logged-in actions proceed without anti-bot blocks, and external checks fail open during slowdowns.
- **Manual actions stay enabled on eBay alerts.** Sync, retry, and reconnect buttons stay usable while an eBay warning banner is shown.
- **Clearer tax checks.** Italian VAT numbers with the `IT` prefix are recognised as valid, and name-unverifiable tax codes show as a quiet note.

### Altre modifiche

- Rinnovo automatico dei token eBay scaduti sui webhook ordini, completamento delle immagini oltre il limite per turno e cache del token applicativo.
- Semplificati linter, pipeline CI, controlli del repository e documentazione interna.

## [2.1.3] - 2026-12-03

### Novità

#### Miglioramenti

- **Dati fiscali.** La scheda dell’ordine indica quando mostra un valore precedente e perché. Gli avvisi sul rinnovo dell’autorizzazione eBay specificano quali dati richiedono il nuovo consenso.

### What's new

#### Improvements

- **Tax details.** The order tells you when you’re seeing a previous value and why. eBay reconnection notices explain which details require renewed authorisation.

### Altre modifiche

- Le Guide spiegano come cercare il Codice Fiscale di un ordine, chiederlo all’acquirente ed esportare i dati per il gestionale. Le FAQ precisano quali permessi concedi su eBay.

## [2.1.2] - 2026-12-01

### Novità

#### Correzioni

- **Sincronizzazione eBay.** Se una lettura richiede più tempo, FiscalBay prosegue nei turni successivi dal punto raggiunto.

### What's new

#### Fixes

- **eBay sync.** When a sync needs more time, FiscalBay continues from where it left off on the next run.

### Altre modifiche

- Home e FAQ chiariscono i formati di esportazione e come importare un CSV in Excel. La pagina Sicurezza è più concisa.
- Il sito scarica schermate del prodotto più leggere quando la larghezza e la densità dello schermo lo permettono.

## [2.1.1] - 2026-12-01

### Novità

#### Miglioramenti

- **Dettaglio dell’ordine.** Negozio e marketplace stanno sulla stessa riga, così le due colonne dei dati dell’ordine restano bilanciate.

#### Correzioni

- **Reputazione del venditore.** Il pannello del negozio mostra di nuovo percentuale positiva e valutazioni degli ultimi 12 mesi, che dopo l’aggiornamento della 2.1.0 potevano restare vuote.

### What's new

#### Improvements

- **Order details.** Store and marketplace sit on the same row, so the two columns of order data stay balanced.

#### Fixes

- **Seller reputation.** The store panel shows the positive percentage and the ratings of the last 12 months again, which could stay empty after the 2.1.0 update.

## [2.1.0] - 2026-12-01

### Novità

#### Funzionalità

- **Dati economici dell’ordine.** Il riepilogo dell’ordine mostra spedizione, commissioni eBay, IVA riscossa da eBay, rimborsi e netto, e l’Esportazione li aggiunge dopo il totale dell’ordine.

#### Miglioramenti

- **Reputazione del venditore.** Il pannello del negozio mostra la percentuale positiva e le valutazioni degli ultimi 12 mesi, con il livello del venditore su eBay: Top Rated, sopra o sotto lo standard.
- **Nuova autorizzazione eBay.** Il 30 giugno 2027 eBay spegne le API da cui FiscalBay legge immagini degli articoli, profilo del negozio e acquisti non ancora pagati: i negozi collegati prima trovano nel pannello e negli Ordini l’invito a ricollegarsi.

### What's new

#### Features

- **Order amounts.** The order summary shows shipping, eBay fees, VAT collected by eBay, refunds and net amount, and Export adds them after the order total.

#### Improvements

- **Seller reputation.** The store panel shows the positive percentage and the ratings of the last 12 months, with your seller level on eBay: Top Rated, Above Standard or Below Standard.
- **New eBay authorisation.** On 30 June 2027 eBay switches off the APIs FiscalBay uses to read item images, the store profile and purchases not yet paid: stores connected before see an invitation to reconnect in the store panel and in Orders.

### Altre modifiche

- **API moderne eBay.** Con il nuovo consenso ordini, CF, acquisti prima del checkout, identità dell’acquirente, immagini, negozio e livello del venditore si leggono dalle API moderne di eBay; i negozi collegati prima restano su Trading fino allo spegnimento.
- **Quote e soglie dei dati.** La console legge quote e soglie di trasferimento dei dati dalla App Insights API e segnala i negozi con il consenso da aggiornare.
- **Privacy.** La versione del 2026-12-01 elenca fra i dati dei negozi eBay anche logo, valutazioni e livello del venditore letti con la nuova autorizzazione.

## [2.0.12] - 2026-11-29

### Novità

#### Miglioramenti

- **Filtri attivi in vista.** Sotto i filtri degli Ordini ogni filtro scelto compare accanto alla ricerca, con la sua X per toglierlo; con più filtri «Reimposta filtri» li toglie tutti e lascia la ricerca.
- **Seleziona tutti.** In «Seleziona» la barra in basso sceglie con un clic tutti gli ordini caricati, e «Deseleziona tutti» li toglie.

#### Correzioni

- **Chiusura del dettaglio.** Un doppio clic sulla X del dettaglio di un ordine riporta all’elenco degli Ordini, senza tornare alla pagina aperta prima.
- **Numeri e indirizzi.** L’Esportazione scrive i conteggi con il punto delle migliaia, come gli Ordini, e una provincia che eBay riporta già fra parentesi non ne riceve altre.

### What's new

#### Improvements

- **Active filters in view.** Under the Orders filters every filter you chose appears next to the search, with its own X to remove it; with more than one filter «Reset filters» removes them all and keeps the search.
- **Select all.** In «Select» the bar at the bottom picks every loaded order in one click, and «Deselect all» clears them.

#### Fixes

- **Closing the details.** A double click on the X of an order’s details takes you back to the Orders list, without returning to the page you had open before.
- **Numbers and addresses.** Export writes its counts with the thousands separator, like Orders, and a province that eBay already sends in parentheses does not get another pair.

### Altre modifiche

- **FAQ per argomento.** La FAQ divide le domande in tre argomenti, con l’indice degli argomenti e il rimando al Supporto a lato da 1024 px, al posto della colonna sola con lo spazio vuoto a destra.
- **Tempi di risposta dell’assistenza.** Il Supporto del sito e il modulo dell’app dicono che rispondiamo di solito entro un giorno lavorativo.
- **Rimborsi su Prezzi.** Le domande sui pagamenti di Prezzi e la FAQ spiegano che recesso e rimborsi seguono le condizioni di Stripe e i diritti del consumatore, come nei Termini.
- **Stato senza risultati.** Quando filtri o ricerca non trovano ordini il testo invita a modificare o reimpostare i criteri scelti, senza parlare di ricerca se non ce n’è una.
- **Titoli delle pagine del sito.** Home, Funzionalità, Prezzi, Sicurezza e Guide hanno titolo della scheda e titolo della pagina che cominciano dalla parola cercata dai venditori, per esempio «Prezzi per il Codice Fiscale degli ordini eBay»; l'home parla del Codice Fiscale degli acquirenti eBay.
- **Link alle guide.** Home, Prezzi, FAQ e Funzionalità portano alle guide su dove trovare il Codice Fiscale, sul Codice Fiscale non visibile, sulla fattura elettronica e sull'alternativa a ProBay.
- **Guide e FAQ.** Ogni guida mostra la data di pubblicazione e, se diversa, quella dell'ultimo aggiornamento. Il confronto con ProBay spiega come è stato fatto e quando, e dice che ProBay non si scarica più dagli store. Le domande delle FAQ sono titoli e una nuova domanda spiega che FiscalBay si apre dal browser e si installa anche dal Microsoft Store.
- **Dati strutturati.** L'organizzazione cita la scheda del Microsoft Store; home e Prezzi descrivono FiscalBay come la stessa applicazione, per il web e per Windows.
- **Demo nella guida al Codice Fiscale.** Nella guida italiana «Dove trovare il Codice Fiscale», puoi aprire gli ordini di esempio senza registrarti subito dopo la spiegazione di come i servizi collegati leggono il dato da eBay.
- **Guida al Codice Fiscale in home.** Nella home italiana il link «Dove trovare il Codice Fiscale dell’acquirente eBay» segue il paragrafo introduttivo, così chi cerca il dato trova subito la guida.
- **Aperture di Crea account.** La console mostra quante volte il modulo si apre dalla home, dalle guide e dalla demo.

## [2.0.11] - 2026-11-20

### Novità

#### Funzionalità

- **FiscalBay come app.** Da Chrome o Edge puoi installare FiscalBay dal menu del tuo profilo con «Installa l’app»: si apre in una finestra sua, con le scorciatoie per Ordini, Negozi e Impostazioni sull’icona. Su iPhone, iPad e Safari per Mac la stessa voce spiega come aggiungerla alla schermata Home o al Dock.
- **Notifiche sull’icona.** Nell’app installata l’icona mostra quante notifiche hai da leggere, lo stesso numero della campanella; il numero sparisce quando esci dall’account.
- **FiscalBay nel Microsoft Store.** Su Windows installi FiscalBay dal Microsoft Store: il badge è in home e nel footer, e la voce «Installa l’app» del menu del tuo profilo apre la scheda dello Store.

#### Correzioni

- **Campanella di un account nuovo.** Chi crea l’account non trova più da leggere le Novità dei rilasci usciti prima della registrazione: restano nella pagina Novità, e la campanella e il numero sull’icona dell’app contano soltanto quelle arrivate dopo.

### What's new

#### Features

- **FiscalBay as an app.** In Chrome or Edge you can install FiscalBay from your profile menu with «Install the app»: it opens in its own window, with shortcuts to Orders, Stores and Settings on the icon. On iPhone, iPad and Safari for Mac the same item explains how to add it to the Home Screen or the Dock.
- **Notifications on the icon.** In the installed app the icon shows how many notifications you have to read, the same number as the bell; the number goes away when you sign out.
- **FiscalBay in the Microsoft Store.** On Windows you install FiscalBay from the Microsoft Store: the badge is on the home page and in the footer, and «Install the app» in your profile menu opens the Store listing.

#### Fixes

- **Bell for a new account.** A newly created account no longer finds the What’s new of releases published before sign-up waiting to be read: they stay on the What’s new page, and the bell and the number on the app icon count only those that arrive afterwards.

### Altre modifiche

- **App installabile.** Manifest nelle due lingue con icone maskable e schermate, barra del titolo del colore della barra in alto nei due temi, service worker che non conserva pagine né dati e mostra una pagina «Sei offline» quando manca la rete, CSP con service worker e manifest soltanto dall’origine.
- **Pubblicazione nello Store.** Runbook con account, pacchetto PWABuilder, testi della scheda nelle due lingue, classificazione IARC e note per la certificazione; schermate PNG della scheda e icona da 300 px generate dallo script delle schermate del sito con i dati dell’anteprima.
- **Demo pubblica.** `/demo`, in inglese `/en/demo`, mostra Ordini e Negozi di FiscalBay con dati di esempio, senza registrarsi: ricerca, filtri e dettaglio funzionano, le azioni dicono che nella demo non si salva nulla e la barra «Demo con dati di esempio» porta a «Inizia gratis» con la provenienza della visita.
- **Demo nel sito.** «Demo» è nella barra del sito dopo Funzionalità, con il testo a 13 px sotto i 400 px perché le sei voci stiano in una riga; la home ha «Guarda la demo» al posto di «Come funziona» e un invito sotto i passaggi, Funzionalità e FAQ lo stesso invito, e ogni Guida, dopo «Come ti aiuta FiscalBay», un riquadro con la schermata degli Ordini, la prova Pro di 14 giorni senza carta, «Inizia gratis» e «Guarda la demo». Ogni invito dice che non serve registrarsi, lasciare l’email o collegare eBay.
- **Provenienza dagli annunci.** La provenienza degli iscritti riconosce le etichette `via=google_ads` e `via=meta_ads` nei link degli annunci a pagamento, che valgono più del Referer di Google o di Meta: la console mostra «Annunci Google» e «Annunci Meta» con iscritti, attivazioni e paganti. La tabella della provenienza si ricrea con il nuovo vincolo sulle categorie.
- **Ricerca durante il cambio di pagina.** Se la pagina Ordini arriva mentre si scrive nella ricerca, il testo resta, i suggerimenti restano aperti e il campo conserva il focus, anche nel pannello su smartphone; prima l'arrivo della pagina cancellava il testo e la prova browser della ricerca su smartphone falliva sotto carico.

## [2.0.10] - 2026-11-16

### Novità

#### Miglioramenti

- **Passkey più semplici.** La pagina di accesso propone le passkey salvate direttamente nel campo email, il gestore delle password mostra l'email dell'account e una passkey rimossa smette di comparire tra quelle proposte.
- **Password più chiare.** Un pulsante mostra la password mentre la scrivi e la regola degli 8 caratteri è visibile prima dell'invio.
- **Errori che restano.** Se lo sblocco, l'esportazione o una richiesta sui dati non riesce, il messaggio resta accanto al comando invece di sparire dopo pochi secondi.
- **Tastiera e lettori di schermo.** Il focus segue la sezione scelta nelle Impostazioni e nell'app, il focus da tastiera resta visibile anche con il contrasto elevato di Windows e i pulsanti di conferma spiegano cosa manca invece di restare spenti.
- **Movimento ridotto.** Con «Riduci movimento» attivo, pannelli e scorrimenti compaiono senza spostamenti, conservando le dissolvenze.

#### Correzioni

- **Bozze e ricerca mobile.** Aprire un ordine dalla ricerca chiede conferma prima di lasciare modifiche non salvate; Indietro chiude prima la ricerca. La tabulazione dei filtri segue la loro disposizione anche su mobile e i nuovi ordini aspettano la fine dello scorrimento.
- **Periodi di 6 e 12 mesi.** A fine mese i periodi «Ultimi 6 mesi» e «Ultimi 12 mesi» partono dall'ultimo giorno del mese giusto e non escludono più gli ordini dei primi giorni.

### What's new

#### Improvements

- **Simpler passkeys.** The sign-in page offers your saved passkeys right in the email field, your password manager shows your account email and a removed passkey stops being offered.
- **Clearer passwords.** A button shows the password while you type it and the 8-character rule is visible before you submit.
- **Errors that stay.** If unlocking, exporting or a data request fails, the message stays next to the action instead of disappearing after a few seconds.
- **Keyboard and screen readers.** Focus follows the section you choose in Settings and in the app, the keyboard focus stays visible with Windows high contrast and confirmation buttons explain what is missing instead of staying disabled.
- **Reduced motion.** With «Reduce motion» on, panels and scrolling appear without movement, keeping the fades.

#### Fixes

- **Drafts and mobile search.** Opening an order from search asks for confirmation before leaving unsaved changes; Back closes search first. Filter tab order follows the layout on mobile too, and new orders wait for scrolling to stop.
- **6 and 12 month periods.** At the end of a month, «Last 6 months» and «Last 12 months» start on the last day of the right month and no longer leave out the orders of the first days.

### Altre modifiche

- **Dettaglio dell'ordine alla prima apertura.** Il pannello del dettaglio si carica quando si apre il primo ordine, con la stessa animazione di chiusura e lo stesso ritorno del focus, così la pagina Ordini resta entro il limite del JavaScript iniziale.
- **Pagine pubbliche più rapide.** Tornando indietro tra le pagine pubbliche il browser le ripristina all'istante, e passando su un link del sito precarica la pagina successiva; area dell'account, accesso e console restano escluse.
- **Lettura più comoda.** Pagine legali, Guide, FAQ e Supporto hanno righe più brevi, e intestazione e piè di pagina restano nello schermo anche con un testo più grande.
- **Protezioni del browser.** Gli script eseguono soltanto se firmati dalla pagina o caricati da script firmati, Trusted Types e le violazioni della CSP sono osservati attraverso un endpoint dedicato, e le intestazioni limitano fotocamera, microfono, posizione e l'uso delle risorse da altri siti. Uscendo dall'account il browser svuota i dati salvati dal sito.
- **Misure delle pagine.** Le misure di caricamento si aggiornano per tutta la visita, escludono le schede aperte in background e scompongono l'INP nelle sue parti nella console.
- **HTTPS anche alla prima visita.** L'intestazione HSTS copre anche i sottodomini e chiede l'inserimento di fiscalbay.it nella lista dei browser che aprono il sito soltanto in HTTPS già alla prima visita.

## [2.0.9] - 2026-11-11

### Novità

#### Miglioramenti

- **Codice di conferma automatico.** Su iPhone, iPad e Mac il codice ricevuto in Mail compare sopra la tastiera o sotto il campo: basta toccarlo per confermare l'indirizzo.

### What's new

#### Improvements

- **Automatic confirmation code.** On iPhone, iPad and Mac the code received in Mail appears above the keyboard or under the field: tap it to confirm your address.

### Altre modifiche

- **Guida di confronto.** Una nuova Guida, in italiano e in inglese, mette a confronto FiscalBay, la Console venditori di eBay e Ready Pro: dove si vedono Codice Fiscale e Partita IVA degli acquirenti, ricerca, più negozi, export e fatture, con la data di verifica dei dati.
- **Guida all'export riscritta.** La guida sull'export di Excel e CSV apre con una risposta breve su come raccogliere ed esportare i dati fiscali degli ordini, spiega cosa contiene il file e la differenza tra Free e Pro, e la richiamano FAQ e Funzionalità.
- **Fonti ufficiali.** Le Guide in cui una pagina di eBay o dell'Agenzia delle Entrate conferma ciò che dicono la elencano in fondo all'articolo.
- **Guide collegate.** Ogni Guida porta in fondo alla Guida che risponde alla domanda vicina, con il suo titolo: chi cerca come chiedere il Codice Fiscale, la fattura elettronica o la Partita IVA dell'acquirente arriva alla Guida dedicata.
- **Link puliti per i motori di ricerca.** I crawler dei motori di ricerca e degli assistenti non ricevono più la provenienza nei link interni, quindi seguono soltanto gli indirizzi canonici.
- **Letture più regolari.** Un ordine che eBay restituisce in forma non valida non ferma più la lettura del negozio, e un ordine in attesa della quota di eBay risulta in verifica invece che non riuscito.
- **Eliminazione dei dati del negozio.** «Elimina negozio» rimuove gli ordini a lotti, anche per i negozi più grandi, insieme alle preferenze e alle consegne Telegram del negozio.
- **Notifiche Telegram.** Con il riepilogo giornaliero il messaggio di importazione completata parte subito, senza attendere il riepilogo successivo.
- **Lingua delle email.** Il preavviso di inattività e l'avviso di sicurezza arrivano nella lingua scelta nelle Impostazioni.
- **Accesso.** I tentativi ripetuti di accesso con password sono limitati allo stesso modo anche fuori dal modulo.
- **Titoli e descrizioni della misura giusta.** I titoli delle pagine pubbliche stanno entro 60 caratteri con « | FiscalBay» e le descrizioni entro 150, così Google li mostra interi; le descrizioni troppo corte di Supporto, Domande frequenti e di una Guida inglese dicono di più. Le pagine più toccate sono quelle inglesi. Le immagini di condivisione riportano i nuovi titoli e un test rifiuta quelli troppo lunghi.
- **Funzionalità più rapida all'apertura.** La prima schermata della pagina, visibile senza scorrere, si carica subito invece che in differita.

## [2.0.8] - 2026-11-08

### Novità

#### Miglioramenti

- **Pagine più rapide.** Ordini, Negozi e Impostazioni si aprono più velocemente e il sito si carica prima quando ci torni.
- **Conferma con un codice.** Dopo la registrazione puoi inserire il codice di 6 cifre ricevuto via email, senza cambiare scheda, oppure aprire il link come prima.
- **Un solo passaggio con eBay.** Chi si registra con eBay autorizza insieme account e negozio: il negozio si collega da solo appena l'email è confermata.
- **Registrazione più veloce.** Il pulsante «Registrati» risponde prima, perché i controlli di sicurezza partono mentre compili il modulo.

### What's new

#### Improvements

- **Faster pages.** Orders, Stores and Settings open more quickly, and the site loads sooner when you come back.
- **Confirm with a code.** After signing up you can enter the 6-digit code from the email without changing tab, or open the link as before.
- **One step with eBay.** When you sign up with eBay you authorize account and store together: the store connects by itself as soon as your email is confirmed.
- **Faster sign-up.** The «Sign up» button responds sooner, because the security checks start while you fill in the form.

### Altre modifiche

- **Import degli ordini più leggero.** Ogni ordine letto da eBay cerca i propri precedenti con gli indici, senza scorrere tutti gli ordini del negozio. Gli ambienti distribuiti non inviano più email ai domini `.invalid` degli account di prova.
- **Qualifica più rapida.** Il candidato prova in modo incrementale i soli moduli critici modificati; i moduli che li importano restano alla campagna settimanale.
- **Caricamento e letture più leggeri.** Font e testi partono con il documento, le schermate del sito restano nella cache del browser, le Impostazioni portano subito soltanto la categoria aperta e il codice di una pagina si prepara al passaggio sul suo link. L'apertura di una pagina dell'area riservata fa meno letture e scritture sul database.
- **Core Web Vitals reali.** I report del browser di Ordini e Negozi aggiungono INP e CLS, che la console mostra accanto a LCP. La build rifiuta la perdita della cache permanente degli asset e le prove limitano il peso dei documenti.
- **Promozioni più rapide per i soli testi.** Un commit che cambia soltanto documenti, voci del changelog o test riusa la certificazione dell'antenato qualificato.
- **Worker vicino al database.** Smart Placement è attivo anche in Production, su decisione dell'owner, senza attendere la misura sul test.
- **Guida sull'alternativa a ProBay.** Una nuova Guida, in italiano e in inglese, spiega come leggere il Codice Fiscale degli acquirenti eBay quando ProBay non è più disponibile o non funziona, e confronta le due soluzioni.
- **Esempi più realistici.** Le schermate del sito e l'anteprima mostrano articoli da collezione con immagine, titoli come quelli delle inserzioni e contatti credibili.
- **Provenienza dalla ricerca.** Chi arriva da un motore di ricerca su un indirizzo salvato con la provenienza interna viene attribuito al motore, non agli arrivi diretti.
- **Marchio nel titolo della home.** Il titolo principale della home, in italiano e in inglese, comincia con «FiscalBay», così chi cerca il nome del servizio trova il sito. Anche l'immagine di condivisione della home riporta il nuovo titolo.

## [2.0.7] - 2026-11-07

### Novità

#### Miglioramenti

- **Sincronizzazione dei negozi.** Dopo «Sincronizza ordini recenti» la pagina Negozi eBay mostra la lettura in corso e si aggiorna da sola con l'esito.
- **Ricerca con i filtri.** Dalla pagina Ordini la ricerca in alto tiene i filtri attivi, anche nei suggerimenti e nel numero dei risultati.
- **Esportazione più chiara.** Quando esporti dagli Ordini vedi quali filtri e quale ricerca compongono il file.

#### Correzioni

- **Suggerimenti dagli ordini precedenti.** Quando FiscalBay non può proporre un Codice Fiscale da un ordine precedente, il dettaglio dell'ordine spiega il motivo in parole semplici.
- **Numeri più leggibili.** Il numero degli ordini usa il separatore delle migliaia, per esempio 1.094.
- **Pagina Novità su Safari.** Le voci di una versione con un solo gruppo stanno una accanto all'altra, senza uno spazio vuoto in mezzo.
- **«Elimina tutte» sempre disponibile.** Dopo aver eliminato una notifica, «Elimina tutte» resta nel menu accanto ad «Annulla».
- **Partita IVA con il suo nome.** Quando l'acquirente scrive la Partita IVA nel campo del Codice Fiscale, FiscalBay la chiama Partita IVA negli ordini, nell'export e su Telegram, dove si copia con un tocco e dà il titolo alla notifica.
- **Nomi più chiari.** Filtri, export, prova e bot nominano Codice Fiscale e Partita IVA quando valgono per entrambi, e le etichette di controllo dicono se riguardano il CF o la P. IVA.

### What's new

#### Improvements

- **Store sync.** After “Sync recent orders” the eBay stores page shows the read in progress and updates by itself with the result.
- **Search with filters.** From the Orders page the search at the top keeps the active filters, in suggestions and in the result count too.
- **Clearer export.** When you export from Orders you see which filters and search make up the file.

#### Fixes

- **Suggestions from previous orders.** When FiscalBay cannot suggest a tax code from a previous order, the order details explain why in plain words.
- **Easier-to-read numbers.** Order counts use a thousands separator, for example 1,094.
- **What's new page in Safari.** The entries of a version with a single group sit next to each other, without an empty gap between them.
- **“Delete all” always available.** After you delete a notification, “Delete all” stays in the menu next to “Undo”.
- **VAT numbers named correctly.** When the buyer enters a VAT number (Partita IVA) in the tax code (Codice Fiscale) field, FiscalBay calls it a VAT number in orders, exports and Telegram, where you can copy it with one tap and it titles the notification.
- **Clearer names.** Filters, exports, the trial and the bot mention both the tax code and the VAT number when they apply to both, and check labels say which one they refer to. In English, app, site and guides use “tax code” and “VAT number”.

### Altre modifiche

- **Prezzi.** Chi ha già Premium a vita vede il piano attivo al posto delle offerte, e i pulsanti dei tre piani stanno alla stessa altezza.
- **Il piano a pagamento si chiama Pro.** App, sito, guide, email, Telegram, console e prodotto Stripe usano il nome Pro al posto di Premium; Termini e Privacy passano alla versione del 6 novembre 2026 con il solo cambio del nome. La pagina Novità non lo annuncia, per scelta dell'owner.
- **Controllo di sicurezza settimanale.** Un workflow pianificato ricontrolla ogni settimana avvisi delle dipendenze distribuite, firme dei pacchetti, protezione di `develop` e `main` e alert aperti del repository, anche senza nuove PR.
- **Pubblicazione meno in coda.** I coordinatori di `Pubblica` e `Promuovi` girano sul Mac dell'owner quando è acceso, una qualifica automatica superata lascia il posto a quella della testa più recente, i job paralleli di PR e qualifiche hanno un tetto e `Promuovi` su un commit certificato non attende altri controlli.
- **Cancellazioni eBay degli acquirenti più affidabili.** Gli ordini che eBay non collega a un identificativo stabile dell'acquirente rileggono ogni settimana il suo nome utente, così una richiesta di cancellazione trova anche gli ordini più vecchi. Il dossier sulle lacune delle API eBay raccoglie le richieste da inviare a eBay.
- **Motivi di uscita.** La disdetta dal portale Stripe e la cancellazione dell'account raccolgono un motivo da un elenco chiuso e un commento, entrambi facoltativi; avvisi Telegram, pagina Commerciale della console e comando `/uscite` li mostrano. Privacy IT/EN `2026-11-07`.
- **Meno chiamate a eBay.** I negozi senza fatture combinate dal venditore rileggono Trading ogni sei ore anziché ogni due, i dati fiscali Trading si chiedono a gruppi e non si ripetono per un ordine già pagato, e i negozi di uno spazio che nessuno segue si leggono ogni due ore. Gli ordini nuovi continuano ad arrivare subito con l'avviso di eBay.

## [2.0.6] - 2026-11-06

### Novità

#### Miglioramenti

- **Notifiche da eliminare.** Nella campanella puoi eliminare una notifica o tutte insieme, con «Annulla» per qualche secondo. Una notifica eliminata non torna; se lo stesso problema si ripresenta più avanti, arriva una notifica nuova.
- **Campanella più leggibile.** Ogni tipo di notifica ha la sua icona, la campanella mostra quante sono da leggere, e titolo e azioni restano in vista mentre l'elenco scorre. La notifica delle Novità indica la versione.

### What's new

#### Improvements

- **Notifications you can delete.** In the bell you can delete one notification or all of them, with “Undo” for a few seconds. A deleted notification does not come back; if the same problem happens again later, you get a new notification.
- **A clearer bell.** Each kind of notification has its own icon, the bell shows how many are unread, and the title and actions stay in view while the list scrolls. The What's new notification shows the version.

## [2.0.5] - 2026-11-05

### Novità

#### Miglioramenti

- **Offerta scelta in evidenza.** Se scegli un'offerta Pro prima di registrarti, la pagina Piano te la mostra in evidenza.
- **Indirizzi in inglese.** In inglese anche le pagine dell'app hanno indirizzi in inglese; i vecchi indirizzi portano a quelli nuovi.

#### Correzioni

- **Negozi su schermi stretti.** L'ultima sincronizzazione di un negozio va a capo invece di uscire dalla pagina.

### What's new

#### Improvements

- **Chosen offer highlighted.** If you choose a Pro offer before signing up, the Plan page highlights it.
- **English addresses.** In English, app pages have English addresses too; old addresses lead to the new ones.

#### Fixes

- **Stores on narrow screens.** A store's last sync wraps instead of running off the page.

### Altre modifiche

- Sito pubblico: Guide per i venditori eBay, «Inizia gratis» nella barra accanto ad «Accedi», un pulsante per ogni offerta Premium e domande sui pagamenti in Prezzi, «Vai al contenuto principale» e listino di riserva per Home e Prezzi durante un disservizio.
- La barra del sito porta le pagine nella seconda riga fino a 1024 px e mostra «Accedi» da 440 px, così «Inizia gratis» non esce dallo schermo a nessuna larghezza.
- Le prove delle pagine misurano lo scorrimento orizzontale a ogni bordo dei breakpoint, da 320 a 1280 px, già nelle PR: prima le larghezze fra 390 e 1280 px si provavano soltanto nella qualifica del candidato.
- Home e Prezzi arrivano da una copia di un minuto nella cache di Cloudflare a chi non ha cookie, con il listino di riserva senza database; i vecchi indirizzi inglesi rispondono 301, o 308 ai moduli.
- Titoli con la parola chiave davanti, offerte e articoli nei dati strutturati, un'immagine social per pagina, `lastmod` nella sitemap, manifest con icone e colore del tema, immagine principale in AVIF a più larghezze e trenta giorni di cache per le immagini del sito; `security.txt` pubblicato.
- Il testo inglese segue la regola del 27 settembre: «Codice Fiscale» in titoli ed etichette, «tax code» nelle frasi.
- Un hook degli agenti ferma reset, stash, push forzati, Wrangler fuori dai casi ammessi, modifiche di migration applicate ed em dash; `verify:repo` controlla anche gli indirizzi degli account delle verifiche live e la scadenza di `security.txt`.
- Le decisioni superate per intero passano in un archivio e le operazioni sono divise in runbook.
- La mutation divide un modulo in parti di al più 150 mutanti anche quando i tagli fra le funzioni le sbilanciano: una parte troppo grande superava il limite di 60 minuti del job.
- Console su smartphone: email, identificativi ed etichette di stato vanno a capo nelle schede invece di uscire, e i campi data delle promozioni non allargano più il pannello. Le prove delle pagine misurano i bordi dei breakpoint con i pannelli richiudibili aperti.
- Sito pubblico: Guide riscritte, con un riquadro su come FiscalBay risolve il problema, la schermata della funzione e il menu di tutte le guide; titoli brevi per i risultati di ricerca e dati strutturati del percorso. Le Guide passano dal footer alla barra.
- La barra del sito mostra «Accedi» a ogni larghezza: sotto i 1024 px la lingua mostra soltanto il codice dell'altra e sotto i 360 px passa nel footer.
- Le Novità dell'app contengono soltanto i cambi dell'area dell'app: le voci sul sito pubblico passano nelle altre modifiche.
- Sotto i 640 px le pagine della seconda riga della barra del sito si distribuiscono con spazi uguali, anche ai lati, invece di restare raccolte a sinistra.
- Una versione nuova nasce soltanto da Novità per gli utenti dell'app: i cambi del sito pubblico, della console o interni vanno in Production con la versione già pubblicata, senza tag né release. La 2.0.6, pubblicata senza Novità, è ritirata: le sue voci passano nella 2.0.5, release e tag `v2.0.6` sono eliminati e la prossima versione con Novità sarà la 2.0.6. La 2.0.7, aperta per la sola barra del sito, è richiusa.
- Un cambio del changelog o dei frammenti distribuisce soltanto se cambia ciò che la pagina Novità mostra: le altre modifiche restano documentazione, senza deploy test né qualifica, e la loro PR si unisce in pochi minuti.
- Alla creazione dell'account si salvano la categoria del canale da cui si è arrivati sul sito e la prima pagina vista, senza cookie né dati salvati nel browser; la console ne mostra gli aggregati e l'esportazione dei dati dell'account li include.
- Funzionalità, Prezzi, Sicurezza e Domande frequenti tornano ad avere il solo nome della pagina come titolo; il titolo della scheda di queste pagine, di Supporto e delle Guide mette il nome della pagina e poi «Codice Fiscale degli ordini eBay».

## [2.0.4] - 2026-11-05

### Novità

#### Miglioramenti

- **Ultimo metodo di accesso.** La pagina di accesso segna Google, eBay o la passkey quando li hai usati per l'ultimo accesso da questo browser.
- **Password violate rifiutate sempre.** Una nuova password che compare in violazioni di dati note viene rifiutata anche quando il controllo nel browser non può partire.
- **Accesso più protetto.** Dopo alcuni tentativi non riusciti, l'accesso con password chiede una breve verifica di sicurezza.

### What's new

#### Improvements

- **Last sign-in method.** The sign-in page marks Google, eBay or your passkey when you used it for your last sign-in on this browser.
- **Breached passwords always refused.** A new password that appears in known data breaches is refused even when the check in your browser cannot run.
- **Better protected sign-in.** After a few failed attempts, signing in with a password asks for a short security check.

### Altre modifiche

- La preparazione dell'accesso con passkey ha il limite per IP e la pulizia delle tabelle di Auth usa indici sulla scadenza.
- La regola di zona contro le raffiche copre anche le pagine di accesso e assistenza.
- Il token tecnico della console scade dopo 90 giorni e dieci token rifiutati dallo stesso IP bloccano i tentativi per 15 minuti.
- I token dei negozi eBay si cifrano con un segreto proprio, separato da quello di Auth; quelli cifrati con la chiave precedente si ricifrano al rinnovo.
- Stripe usa una versione dell'API fissata, un timeout di 8 secondi nelle richieste dell'utente e chiavi di idempotenza su sessioni di pagamento e coupon.

## [2.0.3] - 2026-11-04

### Novità

#### Miglioramenti

- **Storico dopo il passaggio a Pro.** Gli ordini eliminati alla scadenza della finestra Free tornano quando attivi Pro e l'importazione arriva al loro periodo.
- **Indirizzo nell'export.** Se eBay non fornisce l'indirizzo di fatturazione, il file riporta quello di spedizione.

#### Correzioni

- **Lettura degli ordini.** La lettura si conclude anche quando molti ordini cambiano mentre FiscalBay li legge, e dopo una pausa recupera tutti gli ordini modificati nel frattempo.
- **Negozio da ricollegare.** Se eBay rifiuta più volte le credenziali, la pagina Negozi chiede di ricollegare il negozio.

### What's new

#### Improvements

- **History after upgrading to Pro.** Orders deleted when the Free window ended come back when you activate Pro and the import reaches their period.
- **Address in the export.** If eBay does not provide the billing address, the file shows the shipping address.

#### Fixes

- **Order reading.** Reading completes even when many orders change while FiscalBay reads them, and after a pause it recovers every order modified in the meantime.
- **Store to reconnect.** If eBay rejects the credentials several times, the Stores page asks you to reconnect the store.

### Altre modifiche

- Gli ordini si leggono per tratti di tempo da 200 ordini e Trading per finestre di trenta giorni concatenate; nessuna ricerca fiscale su Trading oltre i novanta giorni e l'immagine di un'inserzione si legge una volta.
- La sottoscrizione agli ordini di eBay si ricontrolla ogni settimana; i webhook di eBay, Stripe e Telegram hanno una coda propria e un messaggio perso si riprende dopo due ore.
- Le richieste HTTP non scrivono più nel registro delle attività; la CPU per invocazione è limitata a 30 secondi e l'ID Telegram dell'owner è un segreto.
- Le chiamate alla Bot API passano da un Worker separato con il token del bot, e le tracce del Worker principale sono accese.
- La pulizia degli ordini scaduti procede a blocchi e le chiavi anti-reimport si eliminano dopo due anni.

## [2.0.2] - 2026-11-03

### Novità

#### Miglioramenti

- **Password più sicure.** Se scegli una password che compare in violazioni di dati note, FiscalBay ti chiede di sceglierne un'altra. Se accedi con una password trapelata, un avviso ti invita a cambiarla da Impostazioni › Account.
- **Pagine più rapide.** Alle visite successive il browser riusa i file già scaricati, così le pagine si aprono prima.

### What's new

#### Improvements

- **Safer passwords.** If you choose a password that appears in known data breaches, FiscalBay asks you to pick another one. If you sign in with a leaked password, a notice invites you to change it from Settings › Account.
- **Faster pages.** On later visits your browser reuses the files it already downloaded, so pages open sooner.

### Altre modifiche

- Il robots.txt della Production ammette ricerca, risposte degli assistenti AI e addestramento con i Content Signals, e `/llms.txt` descrive il servizio con le pagine pubbliche.
- I Monitor di Cloudflare avvisano l'owner per email di cron fermo, eccezioni, messaggi nella coda dei falliti, spazio D1 ed email non consegnate; le protezioni della zona attivano il rilevamento delle credenziali trapelate.
- Il collaudo remoto indica le richieste ancora aperte quando l'attesa della rete non finisce.

## [2.0.1] - 2026-11-01

### Novità

#### Funzionalità

- **Pagina Novità.** Raccoglie le funzionalità, i miglioramenti e le correzioni di ogni versione. Si apre dal menu del profilo e la campanella segnala ogni nuova versione.

#### Miglioramenti

- **Impostazioni dell'account.** Dati personali, email, metodi di accesso e sessioni sono riuniti nella sezione Account, che si apre dal menu del profilo.

#### Correzioni

- **Totale degli ordini.** Ordini ed Esportazione mostrano l'importo incassato, senza la tariffa di protezione acquisti che l'acquirente paga a eBay.
- **Navigazione dagli Ordini.** Dalla pagina Ordini, una voce del menu o della navigazione apre sempre la pagina scelta, senza restare sull'elenco.

### What's new

#### Features

- **What's new page.** It collects the features, improvements and fixes of each version. Open it from the profile menu; the bell announces each new version.

#### Improvements

- **Account settings.** Personal details, email, sign-in methods and sessions are together in the Account section, opened from the profile menu.

#### Fixes

- **Order total.** Orders and Export show the amount you receive, without the buyer protection fee the buyer pays to eBay.
- **Navigation from Orders.** From the Orders page, a menu or navigation item always opens the chosen page instead of staying on the list.

### Altre modifiche

- Console: gli avvisi commerciali del Control Center Telegram si aprono con il titolare dell'account (nome, ragione sociale, email e metodi di accesso) e «Account cancellato» conserva i dati del titolare salvati alla richiesta. La Privacy, nella versione `2026-11-01`, indica Telegram anche per gli avvisi interni sull'uso del servizio.
- La pagina Novità e la campanella si ricavano dalle parti «Novità» e «What's new» di questo changelog; la promozione su `main` scrive il giorno della versione.

## [2.0.0] - 2026-11-01

Prima versione di FiscalBay 2.0, applicazione web su Cloudflare che sostituisce la 1.x. Contiene la `2.0.0-rc.12` provata sul test.

### Novità

#### Funzionalità

- **Nuova FiscalBay.** Un'app web in italiano e in inglese, da usare nel browser su computer e smartphone.
- **Ordini con Codice Fiscale e Partita IVA.** Gli ordini eBay arrivano con il Codice Fiscale o la Partita IVA già controllati, con ricerca e filtri.
- **Negozi eBay.** Colleghi uno o più negozi in sola lettura: FiscalBay legge gli ordini senza modificarli e mostra i nuovi appena arrivano.
- **Messaggi all'acquirente.** Un messaggio già scritto, in italiano o in inglese, per chiedere il Codice Fiscale.
- **Esportazione.** Gli ordini si scaricano in CSV, Excel o ZIP.
- **Telegram.** Il bot segnala i nuovi ordini e risponde ai comandi del tuo account.
- **Accesso e piani.** Accedi con email, Google, passkey o eBay; i piani sono Free, prova gratuita e Pro.

### What's new

#### Features

- **New FiscalBay.** A web app in Italian and English, to use in the browser on computer and smartphone.
- **Orders with tax code and VAT number.** eBay orders arrive with tax code (Codice Fiscale) or VAT number (Partita IVA) already checked, with search and filters.
- **eBay stores.** Connect one or more stores read-only: FiscalBay reads orders without changing them and shows new ones as soon as they arrive.
- **Buyer messages.** A ready-made message, in Italian or English, to ask for the tax code.
- **Export.** Orders can be downloaded as CSV, Excel or ZIP.
- **Telegram.** The bot announces new orders and answers the commands of your account.
- **Sign-in and plans.** Sign in with email, Google, passkey or eBay; plans are Free, free trial and Pro.

### Contenuto

- Account con email e password, Google, passkey e accesso con eBay; sessioni revocabili, verifica dell'email e MFA per l'amministrazione.
- Collegamento dei negozi eBay in sola lettura, con pausa, ricollegamento e scollegamento; i nuovi ordini arrivano con l'avviso di eBay.
- Ordini importati da eBay con controllo dell'identificativo fiscale, ricerca, filtri, dettaglio e sblocco per ordine entro la quota del piano.
- Messaggi all'acquirente in italiano e inglese da copiare, con suggerimenti.
- Esportazione CSV, XLSX e ZIP con file privati a scadenza.
- Bot Telegram per avvisi e comandi del proprio account, con la notifica di un nuovo ordine appena eBay lo segnala.
- Piano Free, con la promozione di lancio attiva fino alla sua chiusura, prova e abbonamento Premium con Stripe Managed Payments, lifetime, concessioni e lista d'attesa.
- Sito pubblico in italiano e inglese, Termini e Privacy, assistenza e cancellazione self-service dell'account.
- Email leggibili anche nei client in tema scuro.
- Console di amministrazione con indicatori, metriche tecniche e quote eBay.
- Protezioni dei moduli, limiti delle richieste, protezioni della zona, log conservati in UE e ripristino dei dati con servizio sospeso.

## [2.0.0-rc.12]

- Le email di FiscalBay restano leggibili nei client in tema scuro, come Mail di Apple: prima il titolo e il testo principale diventavano scuri su sfondo scuro.
- Su desktop, «Passa a Premium» dalla sezione Telegram delle Impostazioni porta al piano: prima cambiava l'indirizzo senza scorrere.

## [2.0.0-rc.11]

- La notifica Telegram di un nuovo ordine arrivato con l'avviso eBay parte subito, insieme alla lettura dell'ordine, invece che con il controllo successivo dei dieci minuti.
- Sito: le pagine pubbliche contano visite e tempi di caricamento con Cloudflare Web Analytics, senza cookie, quando l'ambiente ha il suo token; accesso, app e console restano fuori. La Privacy descrive le statistiche e i cookie tecnici che ricordano una scelta.
- Sul solo ambiente di test l'accesso invia i suoi eventi alla dashboard di Better Auth; la Production resta senza.

## [2.0.0-rc.10]

- Registrazione: «Registrati come» al posto di «Ti registri come» e consenso a novità e offerte senza ripetizioni («Ricevi novità e offerte via email»). Il testo del consenso cambia, quindi cambia la versione registrata con la scelta.

## [2.0.0-rc.9]

- Nessuna modifica di comportamento: la periodicità degli abbonamenti torna fra le regole provate dal mutation test, in un modulo proprio.

## [2.0.0-rc.8]

- Promozione Free senza data di fine: dalla console si crea lasciando vuota la fine e resta attiva finché non si termina o non riceve una data. Senza fine home e Prezzi la annunciano per un periodo limitato; con la fine programmata mostrano la data.

## [2.0.0-rc.7]

- Nessuna modifica di comportamento: le prove dell'ingresso eBay controllano il motivo dei rifiuti, e la cifratura dei token del negozio e lo schema del rinnovo si calcolano a ogni uso, così il mutation test li prova con le sole prove che li coprono.

## [2.0.0-rc.6]

- Dalla console un posto lifetime rimasto senza spazio non si riprende più se la sua vendita è stata rimborsata per intero o persa in disputa: FiscalBay la rilegge su Stripe prima di concedere il diritto.
- Sito: su smartphone selettore della lingua alto come «Accedi» e riga delle pagine allineata al logo; nella home Mensile e Annuale affiancati, con l'annuale in evidenza e i mesi gratuiti.

## [2.0.0-rc.5]

- La revoca del consenso inviata da eBay con valori segnaposto non viene più rifiutata, e il log del Worker indica se un avviso eBay è stato rifiutato per la firma o per lo schema.

## [2.0.0-rc.4]

- I negozi collegati ricevono da eBay l'avviso dei nuovi ordini: il collegamento chiede anche lo scope delle notifiche, FiscalBay sottoscrive il negozio dopo la prima lettura e toglie la sottoscrizione allo scollegamento. I negozi già collegati la ricevono dopo un nuovo collegamento.
- Un avviso eBay di un venditore senza negozio attivo non viene più rifiutato.

## [2.0.0-rc.3]

- Nessuna modifica di comportamento: nuove prove per l'escape del testo HTML e XML, la chat con il bot Telegram e l'elenco Ordini in arrivo, stati di pagamento provati in testa alla suite degli ordini ed esclusione del separatore delle query degli stati ripristinata.

## [2.0.0-rc.2]

- L'avviso all'owner per una disputa aperta parte soltanto dall'evento di apertura su un abbonamento o un lifetime; nuove prove per la disputa e per le prime righe dell'Esportazione.

## [2.0.0-rc.1]

Prima release candidate di FiscalBay 2.0, applicazione web su Cloudflare che sostituisce la 1.x.

- Account con email e password, Google, passkey e accesso con eBay; sessioni revocabili, verifica dell'email e MFA per l'amministrazione.
- Collegamento dei negozi eBay in sola lettura, con pausa, ricollegamento e scollegamento.
- Ordini importati da eBay con controllo dell'identificativo fiscale, ricerca, filtri, dettaglio e sblocco per ordine entro la quota del piano.
- Messaggi all'acquirente in italiano e inglese da copiare, con suggerimenti.
- Esportazione CSV, XLSX e ZIP con file privati a scadenza.
- Bot Telegram per avvisi e comandi del proprio account.
- Piano Free, prova e abbonamento Premium con Stripe Managed Payments, lifetime, concessioni e lista d'attesa.
- Sito pubblico in italiano e inglese, Termini e Privacy, Novità, assistenza e cancellazione self-service dell'account.
- Console di amministrazione con indicatori, metriche tecniche e quote eBay.
- Protezioni dei moduli, limiti delle richieste, protezioni della zona, log conservati in UE e ripristino dei dati con servizio sospeso.
