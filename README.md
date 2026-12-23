# SaphhiLight
![Linguaggio](https://img.shields.io/badge/Linguaggio-TypeScript-3178C6?logo=typescript&logoColor=white) ![Licenza](https://img.shields.io/badge/Licenza-Proprietaria-red) ![Versione](https://img.shields.io/badge/Versione-0.1.0-blue)

A free, self-hosted, highly customizable multi-purpose Discord bot with a full web dashboard —
moderation with a case system, auto-moderation (keyword/spam/AI), custom commands & message
templates, join roles, reaction roles, welcome messages, role connections, logging, social
notifications (YouTube/Twitch/TikTok), Custom Branding (dedicated bot instances), and an in-house
punishment appeals system. Built in TypeScript on discord.js v14. Proprietary software, all rights reserved (see [LICENSE](LICENSE)).

Inspired by the feature set documented at [docs.sapph.xyz](https://docs.sapph.xyz) — this is an
independent, from-scratch implementation, not affiliated with that project.

## Indice

- [Stack](#stack)
- [Cosa è implementato](#whats-implemented-vs-intentionally-out-of-scope)
- [Setup](#setup)
- [Configurazione](#configuring-the-bot)
- [Sicurezza](#security-notes)
- [Backup e billing](#daily-backups-supabase)
- [Requisiti](#requirements)
- [Test e controlli di qualità](#testing-and-quality-checks)
- [Documentazione](#documentazione)
- [Licenza](#license)
- [Crediti](#crediti)

## Stack

- **Bot:** Node.js >= 26 + TypeScript 7 + [discord.js](https://discord.js.org) v14
- **Dashboard:** Express 5 + EJS 7 + vanilla JS (no frontend build step)
- **Database:** SQLite via `better-sqlite3` (single file, zero external DB to run)
- **Billing:** Stripe Checkout + webhooks (Custom Branding subscriptions)
- **Backups:** Supabase Storage (daily, encrypted)

## What's implemented vs. intentionally out of scope

| Area | Status |
|---|---|
| Moderation (warn/mute/kick/ban, cases, immune roles, lock/purge, reports) | ✅ Full |
| Auto Moderation (keyword, spam, mention-spam, invite/link filters, Join Guard) | ✅ Full |
| AI AutoMod | ✅ via OpenAI's moderation endpoint if `OPENAI_API_KEY` is set; otherwise the rule type simply never triggers |
| Custom commands, message templates (buttons/select menus) | ✅ Full |
| Join Roles, Reaction Roles, Welcome Messages, Role Connections | ✅ Full |
| Logging | ✅ Full (per-category channels, ignore lists) |
| YouTube / Twitch notifications | ✅ Full (RSS feed / Helix API polling) |
| TikTok notifications | ⚠️ Best-effort only — TikTok has no public API for this; it scrapes the public profile page, which can break if TikTok changes their site |
| Custom Branding (dedicated bot instance per server) | ✅ Real multi-token bot runner + Stripe billing, but **you must create your own bot application per branded server** in the Discord Developer Portal and paste its token in — Discord doesn't allow minting bot accounts programmatically |
| Appeals | ✅ In-house equivalent (public web form + Discord review command), **not** an integration with the third-party `appeal.gg` service |
| Dynamic/animated welcome images | ❌ Not implemented (plain text/embed welcome messages only) |
| Message Kit marketplace | ❌ Not implemented (use `/template` export by copying its DB row manually if you want to share one) |

## Setup

### 1. Discord application

1. Create an application at the [Discord Developer Portal](https://discord.com/developers/applications).
2. **Bot** tab: create a bot, copy the token → `DISCORD_TOKEN`. Enable the **Server Members**,
   **Message Content**, and **Presence** privileged intents.
3. **OAuth2** tab: copy Client ID/Secret → `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET`. Add a
   redirect URL matching `DISCORD_OAUTH_REDIRECT_URI` (e.g. `http://localhost:3000/auth/discord/callback`).
4. Invite the bot with the `bot` + `applications.commands` scopes and at least: Manage Roles,
   Manage Channels, Kick/Ban Members, Moderate Members, Manage Messages, Read/Send Messages,
   Manage Webhooks.
5. **Important:** move the bot's role above any role it needs to manage (Discord permissions
   alone aren't enough for role-based features).

### 2. Environment

```bash
cp .env.example .env
```

Fill in at minimum `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, and a random
`SESSION_SECRET` / `ENCRYPTION_KEY` (`openssl rand -hex 32`). Everything else (Stripe, Supabase,
Twitch, OpenAI) is optional — those features degrade gracefully (log a warning / return 503) if
left unset.

### 3. Install & run

```bash
npm install
npm run deploy-commands   # registers slash commands (set DEV_GUILD_IDS for instant registration while developing)
npm run dev:bot           # bot, with hot reload
npm run dev:dashboard     # dashboard, with hot reload — http://localhost:3000
```

Production:

```bash
npm run build
npm run start:bot
npm run start:dashboard
```

The SQLite database is created automatically at `DATABASE_PATH` (default `./data/saphhilight.sqlite`)
on first run, migrations included.

## Configuring the bot

Every module is configurable two ways:

- **Discord slash commands:** `/general`, `/modsettings`, `/automod`, `/joinroles`,
  `/reactionroles`, `/welcome`, `/roleconnections`, `/logging`, `/social`, `/customcommand`,
  `/template`, `/appealform`, `/branding`, plus moderation commands (`/case`, `/warn`, `/mute`,
  `/kick`, `/ban`, `/lock`, `/purge`, `/report`, `/appeals`, ...).
- **Web dashboard:** log in with Discord, pick a server you manage, and use the sidebar.

## Security notes

No software is "unhackable" — treat any claim otherwise as marketing. What's actually in place:

- Parameterized queries everywhere (no string-built SQL)
- httpOnly, `SameSite=Lax` session cookies (custom SQLite-backed store, no extra native deps)
- CSRF double-submit protection on every mutating dashboard request
- Helmet security headers (CSP, HSTS, frame-ancestors none, etc.)
- Rate limiting on auth and API routes
- OAuth tokens and branded bot tokens encrypted at rest (AES-256-GCM)
- Every guild-scoped dashboard request re-verifies the caller's Manage Server permission live
  against the Discord API — the guild ID in the URL is never trusted by itself
- Stripe webhook signatures verified before any billing state changes
- `npm audit`: 0 known vulnerabilities in the dependency tree as of this build

Run `npm audit` periodically and keep dependencies updated — that's an ongoing task, not a
one-time checkbox.

## Daily backups (Supabase)

Set `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (service role — keep it server-side only) plus a
storage bucket name (`SUPABASE_BACKUP_BUCKET`). The bot process will encrypt and upload the
SQLite file on the `BACKUP_CRON` schedule (default: daily at 03:00), pruning backups older than
`BACKUP_RETENTION_DAYS`.

## Custom Branding billing (Stripe)

Set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and the six `STRIPE_PRICE_TIER_*` price IDs
(create matching Products/Prices in your Stripe dashboard). Point a Stripe webhook at
`https://your-domain/webhooks/stripe` listening for `checkout.session.completed` and
`customer.subscription.*`.

## Requirements

Node.js >= 26 and npm. No other services are required; Stripe, Supabase, Twitch and OpenAI are optional.

## Testing and quality checks

```bash
npm run lint    # tsc --noEmit
npm run build   # compile to dist/
npm test        # node:test suites in tests/
npm audit
```

La CI è in `.gitlab-ci.yml` (GitLab): lint, audit, test, build.

## Documentazione

- [Indice documentazione](docs/README.md)
- [ARCHITECTURE.md](ARCHITECTURE.md): struttura del codice e flussi principali
- [SPEC.md](SPEC.md): specification (scope, architecture, data model, stack, limits, roadmap)
- [docs/sviluppo.md](docs/sviluppo.md): development workflow and deploy notes
- [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), [CHANGELOG.md](CHANGELOG.md)
- [ROADMAP.md](ROADMAP.md): stato al 2026-11-16

## License

Proprietary, all rights reserved to Light. See [LICENSE](LICENSE).

## Crediti

- Light Yagami ([@LightYagami28](https://github.com/LightYagami28)): autore e manutentore.
- Feature set ispirato a [docs.sapph.xyz](https://docs.sapph.xyz); implementazione indipendente, non affiliata.
- Librerie e servizi usati: [ACKNOWLEDGMENTS.md](ACKNOWLEDGMENTS.md) e [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
