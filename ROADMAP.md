---
repo: LightYagami28/SaphhiLight
tags: [roadmap]
---
# Roadmap

## Obiettivo
Bot Discord self-hosted multi-funzione con dashboard web: moderazione, automoderazione, comandi personalizzati, ruoli, log, notifiche social e sistema di ricorso, scritto in TypeScript con discord.js v14.

## Fatto recente
- Nucleo del bot e dashboard completati; 812 test (piano di manutenzione del 22/12).
- PR #28 e #29 unite; aggiornamento a helmet 9.
- Roadmap del repo con 8 prossimi passi e decisioni aperte.

## In corso
- Nessuna PR aperta.
- Valutazione del passaggio a ESM: oggi il progetto è CommonJS.

## Prossimi passi
1. Portare la copertura al 100%, estraendo la logica testabile da `src/bot/index.ts` e `src/dashboard/index.ts` invece di escluderli.
2. Test per le rotte della dashboard ancora scoperte.
3. Controllo di accessibilità (axe) su dashboard e modulo di ricorso.
4. Definire l'informativa privacy e il periodo di conservazione di ricorsi e casi di moderazione.
5. Immagini di benvenuto animate.
6. Condivisione dei template tra server.
7. PostgreSQL opzionale al posto di SQLite per installazioni multi-host.
8. Creare il progetto SonarCloud (`LightYagami28_SaphhiLight`) o passare allo scanner SAST interno.
9. Major arretrate: da definire con un controllo aggiornato delle dipendenze (helmet 9 già fatto).

## Problemi noti
- I punti d'ingresso del bot e della dashboard sono esclusi dalla copertura.
- Le notifiche TikTok sono best effort (scraping fragile).
- Il passaggio a ESM è da valutare.

## Blocchi
- Token e applicazione Discord necessari per la prova reale.
- Progetto SonarCloud da creare.
- Decisioni del titolare su conservazione dei dati, esclusioni di copertura e PostgreSQL.

## Fuori ambito
Servizi di ricorso di terzi (i ricorsi sono integrati), creazione automatica delle applicazioni Discord per i bot brandizzati (Discord non lo permette: ogni server brandizzato richiede applicazione e token propri), marketplace pubblico di template.
