# AirCast 1.3.1 per Windows · Codice e verifiche

## Compilazione

Estrarre l’archivio in una cartella scrivibile. Su Windows x64 con Node.js 24 e npm 11 avviare `COMPILA.cmd`. La compilazione richiede Internet per le dipendenze. Produce `dist\AirCast.exe`. Il programma distribuito qui è rinominato `AirCast-1.3.1.exe`. La distribuzione locale non è firmata digitalmente.

Per sviluppare, dopo la compilazione eseguire `node_modules\electron\dist\electron.exe .` dalla radice del progetto. Le prove automatiche vanno eseguite in una cartella di lavoro separata con spazio per i file temporanei anche nella cartella superiore.

## Funzionamento

- Il profilo utente resta in `%APPDATA%\AirCast`. Le preferenze della 1.3 vengono riutilizzate. La gestione dei dati di abbinamento resta invariata.
- Il modulo AudioWorklet viene incluso nella build come risorsa locale separata. Invia blocchi stereo e indici di campione al worker tramite una porta dedicata. L’elaborazione a 44,1 kHz evita il ricampionamento. Per altre frequenze il worker utilizza un filtro polifase a 64 coefficienti. Il percorso di compatibilità in caso di indisponibilità dell’AudioWorklet rimane visibile nella diagnostica.
- Il clock audio trae origine dal tempo di AudioContext, riportato sullo stesso asse temporale del video. La conversione ALAC lavora su 352 campioni per canale. Il buffer di Cinema punta a 4–9 pacchetti e limita la coda a 16. In caso di congestione non recuperabile può scartare pacchetti per evitare ritardi crescenti.
- La regolazione positiva ritarda i campioni tramite un buffer circolare. Il passaggio tra valori usa una breve dissolvenza. La regolazione negativa sposta in avanti l’orario di presentazione del video nei pacchetti AirPlay. L’effetto di quest’ultima dipende dal ricevitore.
- Cinema limita a due gli ingressi in attesa di codifica. In caso di carico persistente riduce per prima cosa il bitrate e torna gradualmente al bitrate iniziale quando il flusso si stabilizza. Bassa latenza limita la coda a un ingresso e usa un buffer audio più corto.
- L’interfaccia espone qualità, modalità, audio locale, regolazione del labiale e statistiche di sessione. Le tracce utente non vengono scritte su disco.

## Continuità audio

La traccia del monitor appartiene alla sessione e viene rilasciata quando finisce la condivisione. Il modulo di acquisizione invia zeri se manca un ingresso. Se smettono di arrivare blocchi, il processo principale mantiene la cadenza dei pacchetti dopo un margine di 40 ms a coda vuota. Al primo blocco sonoro dopo almeno 750 ms di silenzio o dopo il riavvio del motore, invia un nuovo riferimento temporale senza azzerare la sequenza RTP.

Dopo 2,5 s senza callback su una traccia attiva e non silenziata dalla sorgente, il programma può ricreare il motore audio fino a due volte. Il controllo si basa sull’arrivo dei campioni, compresi quelli silenziosi. Il pulsante di ripristino ricrea solo il percorso audio. Ogni tentativo riutilizza la stessa traccia, ignora i messaggi dei vecchi worker e mantiene lo stato del cursore e del silenziamento.

## Prove ripetibili

Eseguire i comandi dalla radice del progetto. Per gli script Electron, il percorso indicato è quello previsto dopo la compilazione. Le prove usano schermi e ricevitori simulati. Il test di avvio esegue anche la ricerca AirPlay locale senza iniziare una sessione.

```powershell
npm.cmd run typecheck
npm.cmd test
node_modules\electron\dist\electron.exe check-release.cjs
node_modules\electron\dist\electron.exe smoke.cjs --packed
node_modules\electron\dist\electron.exe smoke.cjs --soak
```

- Il test di avvio usa un profilo temporaneo isolato e controlla che la modalità Cinema, il cursore, le preferenze e il cronometro funzionino dopo il caricamento dell’archivio.
- Il test breve usa l’interfaccia e il preload impacchettati. Controlla PIN, video, audio, selezione del profilo, azzeramento e disconnessione. Il test di durata genera fotogrammi e un segnale interno per almeno 900 secondi. Rileva avanzamento e scarti ogni 15 secondi in `../soak13clock.log`. Gli script di simulazione sostituiscono il ricevitore fisico e la cattura del desktop. I conteggi non misurano il pannello TV né il Wi-Fi.
- Le seguenti verifiche opzionali richiedono FFmpeg sul PATH. La prima decodifica campioni di prova casuali tramite un contenitore CAF in memoria. Le altre generano un WebM locale temporaneo con marcatori visivi e brevi rumori sintetici e lo riproducono in un lettore nascosto. Verificano la decodifica dei fotogrammi H.264 e confrontano i riferimenti temporali dei marcatori prima della trasmissione. Non vengono letti file personali.

```powershell
node verify-alac.mjs
node_modules\electron\dist\electron.exe check-playback.cjs --packed
node_modules\electron\dist\electron.exe check-playback.cjs --packed --offset
```

Per verificare il cambio di lettore con FFmpeg disponibile, eseguire `node_modules\electron\dist\electron.exe check-switch.cjs --packed`. Con due lettori HTML nello stesso browser, lo script alterna video di prova e pause da 10, 30, 60 e 120 secondi. Poi chiude il contesto audio per simulare un blocco e verifica il recupero automatico e manuale, il silenziamento e il rilascio delle tracce. Il riepilogo è in `../switch131.log`. Aggiungere `--quick` per la variante breve con due pause di due secondi.

## Componenti distribuiti

- La cartella tools/fpsap-helper include il wrapper Go originale, go.mod, go.sum, il binario fornito da AirSpan e l'archivio sorgente della dipendenza alla versione v1.1.0 (commit 1ed575c551f8194bb7703997fd386bbd87e33439). Per ricostruire il componente con Go 1.27 o successivo, estrarre source-1.1.0.zip in tools/fpsap-helper e, in tale cartella, usare i comandi seguenti.

```powershell
go mod edit -replace github.com/objevovat/fairplay-sap-core-airplay2-sender-authentication-handshake=./airplay-helper-1.1.0
go build -o fairplay-helper.exe .
```

Dopo aver ricostruito il componente, ricompilare l'app. Consultare LICENSE, THIRD-PARTY-NOTICES.md e la cartella licenses. La licenza e gli avvisi di AirSpan provengono dal repository ufficiale. Alcune dipendenze elencate dal progetto a monte sono utilizzate solo nella versione originale o in fase di sviluppo.
