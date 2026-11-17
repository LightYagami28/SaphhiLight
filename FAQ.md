# FAQ

## What is SaphhiLight?
A self-hosted multi-purpose Discord bot with a web dashboard: moderation, auto-moderation, custom
commands, join and reaction roles, welcome messages, logging, social notifications, custom branding
and appeals. See [README.md](README.md).

## What do I need to run it?
Node.js 26 or later, a Discord application (token, client id, client secret) and the variables in
[.env.example](.env.example). SQLite is a single file: no database server.

```bash
npm ci --ignore-scripts
cp .env.example .env
npm run build
npm run deploy-commands
npm run start:bot        # and, in another process:
npm run start:dashboard
```

## Why two processes?
The bot and the dashboard share the same SQLite file, so they must run on the same host
([ADR 0001](docs/adr/0001-sqlite-su-un-solo-host.md)).

## Is the AI AutoMod always on?
No. It uses OpenAI's moderation endpoint only if `OPENAI_API_KEY` is set; otherwise the rule type
never triggers.

## Can I use it commercially or redistribute it?
The software is proprietary, all rights reserved: see [LICENSE](LICENSE).

## How do branded bots work?
Each server with Custom Branding needs its own Discord application and token (Discord does not allow
creating them automatically); instances are listed in `BRANDED_BOT_INSTANCES`.

## Where do I ask questions?
In the Discussions. For vulnerabilities see [SECURITY.md](SECURITY.md).
