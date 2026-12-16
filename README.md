# AirCast

AirCast trasmette lo schermo e l'audio di un PC Windows a una TV compatibile con AirPlay sulla stessa rete locale. Offre un profilo Cinema, un profilo a bassa latenza, Full HD fino a 60 fps, sincronizzazione audio regolabile e recupero dell'audio durante le pause o i cambi di lettore.

## Installazione

Scarica l'eseguibile dalla sezione Releases, oppure compila il progetto su Windows x64 con Node.js 24 e npm 11 eseguendo `COMPILA.cmd`. La build locale produce `dist/AirCast.exe`.

Accendi AirPlay sulla TV, avvia AirCast, seleziona TV e monitor e premi **Avvia trasmissione**. Se richiesto, inserisci il codice mostrato sulla TV. Per i film, usa il profilo Cinema e tieni attive le opzioni **Audio del PC** e **Audio solo sulla TV**. In caso di audio interrotto, apri **Dettagli della trasmissione** e premi **Ripristina audio**.

La qualità effettiva dipende dalla TV, dalla rete e dalla potenza del PC. Alcuni servizi limitano la condivisione dei contenuti protetti.

## Sviluppo e verifiche

`npm.cmd ci` installa le dipendenze. `npm.cmd run typecheck`, `npm.cmd test` e `npm.cmd run build` verificano il progetto. `check-switch.cjs` prova le pause e i cambi di lettore con media sintetici e una TV simulata. I dettagli tecnici e gli altri comandi sono in [SORGENTI.md](SORGENTI.md). La [guida d'uso](LEGGIMI.md) spiega impostazioni e sincronizzazione.

## Privacy e licenze

La trasmissione resta sulla rete locale. AirCast salva preferenze e dati di abbinamento nel profilo dell'app sul PC. Il repository non contiene dati di abbinamento, registrazioni dello schermo, log personali o profili utente.

Il progetto deriva da [AirSpan 1.0.1](https://github.com/DiznyP/AirSpan/releases/tag/v1.0.1). Vedi [LICENSE](LICENSE), [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) e la cartella [licenses](licenses) per licenze e attribuzioni. AirCast è indipendente da Apple e dai produttori delle TV.

