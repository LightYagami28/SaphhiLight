# SPEC: SaphhiLight

## Obiettivo

Il progetto è finito quando il bot Discord multiuso e la sua dashboard web
coprono tutte le funzioni dichiarate nel README senza avvisi in lint, build e
test, con coverage 100%, SonarCloud A/A/A, dipendenze all'ultima versione e un
processo di deploy documentato e ripetibile. È un'implementazione indipendente,
non affiliata ad altri bot.

## Stato attuale verificato

Letto dai file il 2026-11-11, ramo `master`. Software proprietario (`LICENSE`,
`"license": "UNLICENSED"`), repo privato.

| Componente | Versione dichiarata | File |
| --- | --- | --- |
| Node.js | `>=26` (CI e `.nvmrc`: 26) | `package.json`, `.nvmrc`, `ci.yml` |
| TypeScript | ^7.0.2 | `package.json` |
| discord.js | ^14.28.1 | `package.json` |
| Express | ^5.3.0 | `package.json` |
| EJS | ^7.0.2 | `package.json` |
| better-sqlite3 | ^13.0.3 | `package.json` |
| undici | ^8.12.4 (forzato anche sulle dipendenze transitive con `overrides`) | `package.json` |
| dotenv | ^18.0.10 | `package.json` |
| stripe | ^23.1.0 | `package.json` |
| @supabase/supabase-js | ^2.119.0 | `package.json` |
| @supabase/server | ^1.9.2 | `package.json` |
| helmet | ^8.3.0 | `package.json` |
| express-rate-limit | ^8.7.4 | `package.json` |
| express-session | ^1.19.0 | `package.json` |
| csrf-csrf | ^4.1.0 | `package.json` |
| node-cron | ^4.6.0 | `package.json` |
| tsx | ^4.23.15 (dev) | `package.json` |
| actions/checkout, actions/setup-node | v7.0.1, v7.1.0 (SHA) | `ci.yml` |
| SonarSource/sonarqube-scan-action | v8.4.1 (SHA) | `ci.yml` |

Funzioni presenti nel codice:

- Comandi slash: `src/bot/commands/config` (13: appealform, automod, branding,
  customcommand, general, joinroles, logging, modsettings, reactionroles,
  roleconnections, social, template, welcome), `moderation` (18, tra cui ban,
  kick, mute, warn, case, purge, lock, report, appeals), `utility` (help, ping,
  prefix).
- Moduli del bot: AutoMod (motore, Join Guard, moderazione AI con OpenAI),
  logging, moderazione con casi, role connections, social (YouTube, Twitch,
  TikTok), template, benvenuto.
- Dashboard (`src/dashboard`): Express 5 con viste EJS, route `auth`, `guilds`,
  `appeal`, `stripeWebhook`, `api/*` (appeals, branding, external, general,
  logging, moderation, modules), middleware `csrf`, `requireAuth`,
  `requireGuildAccess`.
- Database: SQLite, migrazioni `001_init.sql` e `002_dashboard_sessions.sql`,
  repository per dominio in `src/database/repositories`, backup giornaliero
  (`backupScheduler.ts`, predefinito `0 3 * * *`, conservazione 14 giorni).
- Intervalli di polling predefiniti: YouTube 120 s, Twitch 90 s, TikTok 180 s
  (`src/shared/env.ts`).
- Test: 30 file in `tests/`, eseguiti con `scripts/coverage.mjs`.
- CI (`ci.yml`): `npm ci --ignore-scripts`, lint, build, `test:coverage`,
  scansione SonarCloud (se `SONAR_TOKEN` presente), `npm audit --omit=dev`.

Incongruenze trovate:

- Il vecchio SPEC indicava `@supabase/supabase-js` 2.118; `package.json`
  dichiara ^2.119.0.
- Il README parla di sei variabili `STRIPE_PRICE_TIER_*`; `.env.example` ne ha
  otto (small, medium, large, xlarge, ciascuna mensile e annuale).
- `sonar.coverage.exclusions` esclude `src/bot/index.ts`,
  `src/bot/deploy-commands.ts`, `src/dashboard/index.ts` e `src/types/**`: in
  contrasto con coverage 100% (vedi decisioni aperte).
- Stato dei controlli (lint, build, test, audit) nel momento della stesura: vedi
  «Verifica eseguita».

## Architettura

```text
src/bot/        client discord.js, commands/, events/, handlers/, modules/, runner.ts (bot con marchio dedicato)
src/dashboard/  app Express 5, EJS, route, middleware, store di sessione su SQLite
src/database/   better-sqlite3, migrations/, repositories/, backupScheduler.ts
src/shared/     env, crypto AES-256-GCM, guildSafety, time, variables
scripts/        coverage.mjs, resolve-path-aliases.mjs, copy-assets.js
```

Due processi (`start:bot`, `start:dashboard`) condividono lo stesso file SQLite:
un solo host. La build resta CommonJS e riscrive gli alias di percorso con
`scripts/resolve-path-aliases.mjs`.

Flussi:

1. Accesso alla dashboard: OAuth2 Discord, sessione rigenerata al login, token
   cifrati a riposo.
2. Configurazione server: ogni richiesta con ID server riverifica «Manage
   Server» sull'API Discord.
3. Moderazione: comando slash, controlli di gerarchia (`guildSafety`), azione,
   riga del caso, log.
4. Fatturazione: Stripe Checkout, webhook con firma verificata, stato della
   sottoscrizione del marchio.
5. Backup: cron, copia SQLite, cifratura, Supabase Storage, rimozione dei vecchi
   backup.

Dati: configurazione per server, casi di moderazione, regole AutoMod, comandi e
template, ruoli, logging, social, branding, appelli, sessioni. Contengono ID
utente Discord, token OAuth cifrati e testo degli appelli (dati personali).

Interfacce: route `/auth`, `/guilds`, `/api`, `/appeal`; webhook `POST
/webhooks/stripe`; configurazione da variabili d'ambiente (`.env.example`).

## Requisiti funzionali

1. Moderazione con casi (warn, mute, kick, ban, lock, purge, report) rispetta la
   gerarchia dei ruoli. Accettazione: `tests/bot-moderation.test.ts` passa; un
   moderatore non può agire su un ruolo pari o superiore.
2. AutoMod: parole chiave, spam, spam di menzioni, filtri invito/link, Join
   Guard, AI via OpenAI. Accettazione: test del motore passano; senza
   `OPENAI_API_KEY` la regola AI non scatta.
3. Comandi personalizzati e template di messaggio. Accettazione:
   `tests/commands-config-content.test.ts` passa.
4. Ruoli all'ingresso, ruoli a reazione, messaggi di benvenuto, role
   connections. Accettazione: `tests/commands-config-roles.test.ts` e
   `tests/bot-modules.test.ts` passano.
5. Notifiche social: YouTube (feed Atom), Twitch (API Helix), TikTok (best
   effort). Accettazione: test del parser YouTube passano; un errore di fonte
   non ferma lo scheduler.
6. Dashboard con login Discord e controllo permessi in tempo reale.
   Accettazione: una richiesta con ID server non gestito dall'utente riceve un
   rifiuto.
7. Custom Branding: istanza bot dedicata per server (`BRANDED_BOT_INSTANCES`)
   con fatturazione Stripe. Accettazione: il webhook con firma non valida è
   rifiutato e non cambia stato.
8. Appelli: modulo pubblico web e comando di revisione su Discord. Accettazione
   (`src/dashboard/routes/appeal.ts`): senza login la risposta è 401, con utente
   bloccato 403, senza punizione attiva 400.
9. Backup giornaliero cifrato su Supabase Storage con retention. Accettazione:
   dopo `BACKUP_RETENTION_DAYS` i file più vecchi sono rimossi; senza
   credenziali Supabase lo scheduler non parte e registra un avviso.
10. Le funzioni opzionali (Stripe, Supabase, Twitch, OpenAI) degradano senza
    errori se le variabili mancano. Accettazione: avvio con solo le variabili
    obbligatorie riuscito.
11. Bot e dashboard rifiutano l'avvio senza `SESSION_SECRET` e `ENCRYPTION_KEY`
    reali. Accettazione: test su `src/shared/env.ts`.

## Requisiti non funzionali

- Sicurezza: query parametrizzate, cookie httpOnly `SameSite=Lax`, CSRF, Helmet,
  rate limit (API 120 richieste/min per IP), AES-256-GCM per i segreti a riposo,
  firma Stripe verificata, nessun segreto nel repo (`.env.example` ha solo
  nomi). `npm audit` pulito. Dettagli in `SECURITY.md`.
- Privacy/GDPR: il bot tratta ID utente Discord, contenuti dei messaggi moderati
  e testi degli appelli. Informativa, tempi di conservazione e cancellazione su
  richiesta: da definire e confermare con il proprietario.
- Accessibilità: le viste EJS della dashboard e il modulo di appello rispettano
  WCAG 2.2 AA (etichette, contrasto, tastiera, `lang`). Verifica: da confermare.
- Prestazioni: polling con intervalli configurabili; SQLite su un solo host
  (limite noto).
- Qualità: coverage 100%, SonarCloud A/A/A e hotspot A, zero avvisi in `npm run
  lint`, build e test, dipendenze all'ultima versione.

## Politica sulle dipendenze

Il codice piccolo e testabile resta interno: il parser del feed Atom di YouTube
(`src/bot/modules/social/youtubeFeed.ts`, con test) ha sostituito
`fast-xml-parser`. Restano per scelta: discord.js, Express, EJS, Stripe SDK,
Supabase JS e better-sqlite3 (client di piattaforma o motori); helmet,
csrf-csrf, express-session e express-rate-limit (critiche per la sicurezza, da
non reimplementare); undici (client HTTP con timeout e controllo degli agenti
assenti nel `fetch` integrato); node-cron e dotenv (piccole e già collaudate).

## Roadmap

1. Misurare lo stato: `npm ci --ignore-scripts && npm run lint && npm run build
   && npm run test:coverage` e annotare l'esito.
2. Portare la coverage al 100% rimuovendo le esclusioni dove possibile (estrarre
   da `src/bot/index.ts` e `src/dashboard/index.ts` la logica testabile).
3. Aggiungere test per le route della dashboard non coperte.
4. Controllo di accessibilità (axe) sulle viste e sul modulo di appello.
5. Definire informativa privacy e conservazione dei dati degli appelli e dei
   casi.
6. Immagini di benvenuto animate.
7. Condivisione dei template tra server.
8. PostgreSQL opzionale al posto di SQLite per più host.

## Fuori ambito

- Integrazione con servizi di appello di terzi (l'equivalente è interno).
- Creazione automatica di applicazioni bot Discord per i marchi: Discord non lo
  consente, ogni server con marchio richiede una propria applicazione e un
  proprio token.
- Mercato pubblico dei template.

## Decisioni aperte per il proprietario

- Mantenere le esclusioni di coverage sui punti d'ingresso o riscriverli per
  testarli.
- TikTok resta best effort (scraping fragile) o viene rimosso.
- Tempi di conservazione dei dati e testo dell'informativa.
- Passare a PostgreSQL quando serve più di un host.

## Come verificare

```bash
npm ci --ignore-scripts
npm run lint
npm run build
npm run test:coverage
npm audit --omit=dev
```

`npm test` esegue i test senza coverage (`scripts/coverage.mjs --no-coverage`).
Per sviluppare: copiare `.env.example` in `.env`, poi `npm run deploy-commands`,
`npm run dev:bot`, `npm run dev:dashboard` (vedi `docs/sviluppo.md`).

### Verifica eseguita

Il 2026-11-11 con Node.js 26 su una copia pulita del ramo (`npm ci
--ignore-scripts`): `npm run lint` e `npm run build` terminano con codice 0,
`npm run test:coverage` termina con codice 0 e riporta 100,00% di istruzioni,
rami e funzioni su tutti i file misurati, `npm audit --omit=dev` riporta «found
0 vulnerabilities».
