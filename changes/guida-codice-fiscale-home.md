# Guida al Codice Fiscale dalla home

## Changelog

### Altre modifiche

- **Guida al Codice Fiscale in home.** Nella home italiana il link «Dove trovare il Codice Fiscale dell’acquirente eBay» segue il paragrafo introduttivo, così chi cerca il dato trova subito la guida.
- **Aperture di Crea account.** La console mostra quante volte il modulo si apre dalla home, dalle guide e dalla demo.

## Decisioni

| ID | Ambito | Sintesi della scelta / motivazione | Provenienza | Stato / requisito completo |
|---|---|---|---|---|
| D347 | **Aperture aggregate di Crea account** | Si contano nel Worker le aperture del modulo da home, guide e demo in tre totali per giorno UTC, conservati per 30 giorni, senza cookie o legame con l’account. La demo continua a usare il sito Cloudflare Web Analytics esistente. | Scelta dell’owner del 2026-11-30 per misurare il percorso verso il primo negozio | Confermato · [Console](../docs/product/CHANNELS_AND_ADMIN.md#s15) · [Conservazione](../docs/engineering/DATA_RETENTION.md) |
