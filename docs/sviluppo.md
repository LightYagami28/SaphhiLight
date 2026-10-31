# Development and deploy

## Local setup
`cp .env.example .env`, fill the required variables, `npm install`, then `npm run deploy-commands`,
`npm run dev:bot`, `npm run dev:dashboard`.

## Checks before a pull request
`npm run lint && npm run build && npm test && npm audit`.

## Build notes
TypeScript 7 no longer supports `baseUrl` or `moduleResolution: node`; `tsconfig.json` uses
`moduleResolution: bundler` and `./`-relative `paths`. Aliases are rewritten in `dist/` by
`scripts/resolve-path-aliases.mjs`. npm 12 blocks install scripts by default: if a native module
such as `better-sqlite3` needs compiling, run `npm install-scripts approve better-sqlite3`.

## Deploy
Run `npm run build`, then `start:bot` and `start:dashboard` as two services behind HTTPS, with a
persistent volume for `DATABASE_PATH`. Set `DASHBOARD_BASE_URL` and `DISCORD_OAUTH_REDIRECT_URI` to
the public URL.
