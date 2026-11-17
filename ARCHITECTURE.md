# Architecture

```text
src/bot/        discord.js client, commands/, events/, handlers/, modules/, runner.ts (branded bots)
src/dashboard/  Express 5 app, EJS views, routes, middleware, SQLite session store
src/database/   better-sqlite3, migrations/, repositories/, backupScheduler.ts
src/shared/     env, AES-256-GCM crypto, guildSafety, time, variables
scripts/        coverage.mjs, resolve-path-aliases.mjs, copy-assets.js
```

Two processes (`start:bot`, `start:dashboard`) share one SQLite file, so a single host. The build is
CommonJS and rewrites path aliases with `scripts/resolve-path-aliases.mjs`.

## Flows

1. Dashboard login: Discord OAuth2, session regenerated on login, tokens encrypted at rest.
2. Server configuration: every request with a server id re-checks "Manage Server" against the Discord API.
3. Moderation: slash command, hierarchy checks (`guildSafety`), action, case row, log.
4. Billing: Stripe Checkout, signed webhook, subscription state of the branding.
5. Backups: cron, SQLite copy, encryption, Supabase Storage, removal of old backups.

Routes: `/auth`, `/guilds`, `/api`, `/appeal`, `POST /webhooks/stripe`. Configuration comes from
environment variables. More detail in [SPEC.md](SPEC.md).
