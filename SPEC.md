# SaphhiLight: specification

## Purpose
Self-hosted multi-purpose Discord bot with a web dashboard to configure it. Independent
implementation, not affiliated with any third-party bot.

## Features
Moderation with cases, AutoMod (keyword, spam, mention spam, invite/link filters, Join Guard, AI via
OpenAI moderation), custom commands, message templates, join roles, reaction roles, welcome
messages, role connections, logging, social notifications (YouTube, Twitch, TikTok best effort),
Custom Branding (dedicated bot instance per server, Stripe billing), appeals, daily encrypted
backups to Supabase Storage.

## Architecture
- `src/bot`: discord.js client, slash commands (`commands/`), events, handlers, feature modules
  (`modules/`), multi-token runner for branded bots (`runner.ts`).
- `src/dashboard`: Express 5 app, EJS views, vanilla JS assets, routes (`routes/`), middleware,
  SQLite-backed session store.
- `src/database`: better-sqlite3 connection, SQL migrations (`migrations/`), repositories per
  domain, backup scheduler.
- `src/shared`: env parsing, AES-256-GCM crypto, guild safety checks (role hierarchy, webhook
  targets), time and variable helpers.
- Two processes, `start:bot` and `start:dashboard`, sharing the same SQLite file.

## Main flows
1. Dashboard login: Discord OAuth2, session regenerated on login, tokens encrypted at rest.
2. Guild configuration: every guild-scoped request re-checks Manage Server live on the Discord API.
3. Moderation: slash command, hierarchy checks (`guildSafety`), action, case row, log.
4. Billing: Stripe Checkout, signed webhook, branding subscription state.
5. Backup: cron, SQLite copy, encryption, Supabase Storage, retention pruning.

## Data model
SQLite. Migrations `001_init.sql` (guild config, moderation cases, automod, commands, templates,
roles, logging, social, branding, appeals) and `002_dashboard_sessions.sql` (sessions).

## Interfaces
Dashboard routes under `/auth`, `/guilds`, `/api`, `/appeal`; webhook `POST /webhooks/stripe`.
Configuration through the environment variables listed in `.env.example`.

## Stack (versions)
Node.js >= 26, TypeScript 7.0, discord.js 14.28, Express 5.3, EJS 7.0, better-sqlite3 13.0,
undici 8.12 (also forced on transitive dependencies via `overrides`), dotenv 18.0, Stripe SDK 23.1,
Supabase JS 2.118, helmet 8, express-rate-limit 8, csrf-csrf 4, node-cron 4.6, tsx 4.23.
All dependencies are at the latest published version as of 2026-10-31.

## Security
Parameterized SQL, httpOnly SameSite=Lax cookies, CSRF protection, Helmet, rate limiting,
AES-256-GCM for secrets at rest, Stripe signature verification, live permission re-check.
See SECURITY.md.

## Known limits
TikTok scraping is fragile; no animated welcome images; no template marketplace; branded bots need
one Discord application and token per server; SQLite means a single host. The build keeps CommonJS
output and rewrites path aliases with `scripts/resolve-path-aliases.mjs`.

## Roadmap
Welcome images, template sharing, optional PostgreSQL, more automated tests for dashboard routes.

## Dependency policy
Code is kept in-house when small and testable: the YouTube Atom feed parser
(`src/bot/modules/social/youtubeFeed.ts`, with tests) replaced `fast-xml-parser`. The remaining
dependencies are kept on purpose: discord.js, Express, EJS, Stripe SDK, Supabase JS and
better-sqlite3 are platform clients or engines; helmet, csrf-csrf, express-session and
express-rate-limit are security-critical and must not be reimplemented; undici is the HTTP client
(Node's built-in fetch lacks its timeouts and agent controls); node-cron and dotenv are tiny but
well-tested and not worth a custom replacement.

## Coverage
Tests run with `npm run test:coverage` (tsc with source maps, then the Node test runner with native coverage; lcov at `coverage/lcov.info`). Excluded
from coverage (`sonar.coverage.exclusions`): `src/bot/index.ts`, `src/bot/deploy-commands.ts` and
`src/dashboard/index.ts` (process entry points that only wire modules already tested and start
long-running servers) and `src/types/**` (type declarations, no runtime code).
