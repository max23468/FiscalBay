# API moderne eBay

## Changelog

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

## Decisioni

| ID | Ambito | Sintesi della scelta / motivazione | Provenienza | Stato / requisito completo |
|---|---|---|---|---|
| D348 | **API moderne eBay come 2.1** | Tutte le chiamate Trading (`GetOrders`, `GetItem`, `GetStore`, `GetUser`) passano alle API moderne nella prossima versione, la 2.1, che va in Production con l'anticipo utile al nuovo consenso dei negozi; Comunicazioni, Ordini, Dati, Crescita e Team scalano a 2.2-2.6 senza cambiare contenuto. La stessa versione legge le quote dell'applicazione e le soglie di trasferimento dei dati dalla App Insights API, con il solo token dell'applicazione, e verifica il nuovo campo `externalIds` dell'acquirente di Fulfillment. Scartati: la migrazione dopo le altre versioni, per la scadenza, e dentro la 2.1 Comunicazioni, che avrebbe unito due contesti. | Email di eBay agli sviluppatori del 2026-11-30, che chiede di abbandonare ogni API Traditional entro il 2027-06-30 senza eccezioni; scelte owner del 2026-11-30 | Confermato · [Roadmap](../docs/ROADMAP.md#versione-2-1) |
| D349 | **Un solo nuovo consenso dei negozi** | Collegamento, reconnect e registrazione con eBay chiedono anche `sell.order.read`, `sell.commitment.read`, `sell.listing.read`, `sell.stores` e `sell.analytics.readonly`; i negozi già collegati sono invitati a ricollegarsi e fino ad allora leggono da Trading. Gli acquisti prima del checkout tornano dalla Item Commitment API e l'identificativo immutabile dell'acquirente dalla Order API GraphQL abbina cancellazioni eBay e acquirenti ricorrenti, con lo username di D319 per i negozi senza il nuovo consenso. `sell.stores` è l'unico scope che consente modifiche: serve soltanto a leggere il logo del negozio con `getStore` e FiscalBay non chiama metodi di scrittura. Il CF resta da Fulfillment `getOrder`, perché la Order API GraphQL non lo espone. La Privacy del 2026-12-01 elenca logo, valutazioni e livello del venditore; i Termini restano alla versione 2026-11-06. Scartati: nessun nuovo consenso, che toglieva immagini, negozio e Top Rated, e il solo `sell.stores.readonly`, che dà nome e indirizzo del negozio ma non il logo. | Verifica dello schema GraphQL unificato e delle pagine dei metodi eBay del 2026-11-30; scelte owner del 2026-11-30 e, per Termini e Privacy, del 2026-12-01 | Confermato · [Roadmap](../docs/ROADMAP.md#2-1-01) |
| D350 | **Reputazione del venditore senza Trading** | Il pannello del negozio mostra percentuale positiva e numero di valutazioni degli ultimi 12 mesi dalla Feedback API, letti con il token dell'applicazione e senza consenso del negozio, e il livello del venditore (Top Rated, sopra o sotto gli standard) dal profilo degli standard della Analytics API. Il punteggio feedback esce dal pannello: nessuna API moderna lo restituisce. Scartati: la sola percentuale positiva e nessun dato di reputazione. | Guida eBay alla migrazione, che non porta feedback e Top Rated nella User API, e specifiche di Feedback e Analytics del 2026-11-30; scelta owner del 2026-11-30 | Confermato · [Roadmap](../docs/ROADMAP.md#2-1-04) |
