# Roadmap

As of 2026-11-16. The technical plan is in [SPEC.md](SPEC.md#roadmap).

1. Reach 100% test coverage, extracting the testable logic from `src/bot/index.ts` and
   `src/dashboard/index.ts` instead of excluding them.
2. Add tests for the dashboard routes that are still uncovered.
3. Accessibility check (axe) on the dashboard views and the appeal form.
4. Define the privacy notice and the retention period for appeals and moderation cases.
5. Animated welcome images.
6. Template sharing between servers.
7. Optional PostgreSQL instead of SQLite for multi-host setups.
8. Create the SonarCloud project (`LightYagami28_SaphhiLight`) or move to the internal SAST scan.

## Open decisions

Keep the coverage exclusions on the entry points or rewrite them; keep TikTok notifications as best
effort (fragile scraping) or remove them; data retention times; moving to PostgreSQL when more than
one host is needed.

## Out of scope

Third-party appeal services (appeals are built in), automatic creation of Discord applications for
branded bots (Discord does not allow it: every branded server needs its own application and token),
a public template marketplace.
