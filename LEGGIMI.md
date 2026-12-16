# AirCast 1.3.1 · Film e serie sulla TV

## Primo collegamento

1. Quando hai finito di trasmettere, chiudi la vecchia versione. Apri **AirCast-1.3.1.exe**. Il primo avvio può richiedere qualche secondo. Questa build locale è priva di firma digitale.
2. Accendi la Samsung e abilita Apple AirPlay dal menu Generali o Connessione. Collega TV e PC alla stessa rete domestica. Se la TV non appare, premi **Aggiorna**.
3. Scegli la TV e il monitor. Per un film, parti da **Cinema**, **1080p / 60 fps**, **Audio del PC** e **Audio solo sulla TV** attivi, con il cursore a **0 ms**.
4. Premi **Avvia trasmissione** e, se serve, inserisci il PIN della TV. Riproduci il file o apri il servizio di streaming sul monitor scelto. AirCast mostra l’intero monitor, comprese le notifiche, e invia l’uscita audio predefinita. Il microfono resta escluso.
5. Riduci AirCast a icona durante la visione. Usa **Interrompi** o chiudi l’app per terminare. Il rilascio dell’audio locale è gestito da Windows e Chromium.

## Se cambi sito o metti in pausa

Puoi passare da un lettore all’altro lasciando AirCast collegata. Durante le pause AirCast mantiene la traccia aperta e continua a inviare silenzio. Quando ricomincia il suono, aggiorna la sincronizzazione con la TV. Il contatore dei pacchetti può quindi aumentare anche quando non senti nulla.

Se il video continua e l’audio non torna, controlla il volume del lettore e che la scheda del browser sia attiva per l’audio. Attendi qualche secondo per il recupero automatico. Se serve, apri **Dettagli della trasmissione** sotto il pulsante rosso, scorri in basso e premi **Ripristina audio**. La trasmissione video prosegue e restano impostati il cursore, il silenziamento e la scelta dell’uscita TV.

**Acquisizione attiva** indica che AirCast riceve campioni sul PC, anche silenziosi. Se leggi **Traccia terminata**, Windows ha chiuso la sorgente. In quel caso usa **Interrompi** e avvia di nuovo la trasmissione.

## Se la voce arriva prima delle labbra

Scegli una scena con un primo piano e dialoghi chiari. Mantieni la stessa scena per il confronto.

| Cosa osservi sulla TV | Quale regolazione provare |
|---|---|
| La voce anticipa un po’ le labbra | Sposta il cursore a destra, inizialmente a **+20 ms**. |
| Le labbra si muovono prima che tu senta la voce | Sposta il cursore a sinistra, inizialmente a **−20 ms**. |
| Voce e labbra coincidono ma i comandi del PC si vedono in ritardo | Lascia il cursore a zero. Per il desktop prova **Bassa latenza**. |
| I dialoghi sono ancora metallici | Confronta la stessa scena a 1080p / 30 fps in Cinema e controlla i dettagli della trasmissione. |

Puoi regolare il cursore durante la riproduzione, da −500 a +500 ms a passi di 10 ms. I valori positivi ritardano il suono. Quelli negativi chiedono alla TV di ritardare il video. **Azzera** riporta il cursore a 0 ms. Le modifiche si salvano automaticamente.

## Scegli la modalità

**Cinema** privilegia la continuità del suono. Se il PC o la rete rallentano, regola il buffer audio e riduce la quantità di dati video mantenendo la risoluzione scelta. **Bassa latenza** dà priorità alla risposta del desktop e lascia meno margine contro i rallentamenti. Interrompi la trasmissione per cambiare profilo, qualità o monitor.

Il formato in alto indica il limite negoziato. In basso, **Invio dal PC** stima gli fps trasmessi negli ultimi due secondi. Un film a 24 fotogrammi al secondo, un desktop fermo o una TV limitata a 30 fps possono dare un valore inferiore a 60.

## Leggi i dettagli della trasmissione

Apri **Dettagli della trasmissione** durante la visione. Le misure si riferiscono al PC.

- **AudioWorklet** identifica il percorso audio principale. **Compatibilità** indica il percorso alternativo. La dicitura **filtri non dichiarati** significa che il dispositivo non ha restituito tutte le informazioni richieste.
- Se aumentano rapidamente gli **scarti** o le **richieste di reinvio**, confronta 1080p / 30 fps e, se disponibile, il collegamento del PC al router via Ethernet.
- Se aumentano i **campioni oltre soglia**, abbassa il volume nel lettore del PC e regola poi il volume sulla TV.
- **Audio solo sulla TV** riguarda l’uscita audio predefinita di Windows. Le app indirizzate ad altre uscite potrebbero continuare a sentirsi sul PC. Per inviare solo il video, disattiva **Audio del PC** prima dell’avvio. Durante una trasmissione con audio, il medesimo interruttore silenzia o riattiva il suono inviato.

Per stimare il ritardo visivo tra PC e TV apri **Cronometro-AirCast-1.3.1.html** con il browser sul monitor condiviso. Fotografa i due schermi insieme e annota tre differenze per modalità. Il cronometro confronta le mediane localmente senza inviare dati.

Alcuni servizi possono limitare il mirroring di contenuti protetti. Un filmato bloccato può apparire nero o privo di audio. In quel caso usa l’app ufficiale disponibile sulla TV.

## Informazioni

AirCast conserva le preferenze in `%APPDATA%\AirCast\trasmissione.json` e gli abbinamenti cifrati nello stesso profilo. La versione 1.3 resta disponibile come eseguibile separato. Per tornare alla 1.3, chiudi la 1.3.1 prima di avviarla.

Basato su [AirSpan 1.0.1](https://github.com/DiznyP/AirSpan/releases/tag/v1.0.1). Le licenze e il codice dell’helper sono inclusi nel pacchetto sorgente. AirCast è indipendente da Apple e Samsung.
