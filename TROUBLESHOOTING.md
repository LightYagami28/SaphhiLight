# Troubleshooting

## `npm ci` complains about `better-sqlite3`
It is a native module. Use Node.js 26 or later and run `npm ci --ignore-scripts` as CI does; build
scripts for `better-sqlite3` must be approved explicitly for a deterministic deployment.

## Slash commands do not appear
Run `npm run deploy-commands`. For quick tests set `DEV_GUILD_IDS` so commands register on your test
servers immediately.

## Dashboard login fails
Check `DASHBOARD_BASE_URL` and `DISCORD_OAUTH_REDIRECT_URI`: the redirect must be registered
identically in the Discord developer portal. `SESSION_SECRET` must be set.

## Stripe webhooks are rejected
`POST /webhooks/stripe` verifies the signature with `STRIPE_WEBHOOK_SECRET`; use the secret of the
endpoint you configured, not the API key.

## Backups do not run
They need `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and `SUPABASE_BACKUP_BUCKET`; the schedule is
`BACKUP_CRON` and old backups are removed after `BACKUP_RETENTION_DAYS`.
