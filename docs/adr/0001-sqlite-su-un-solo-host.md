# 0001 - SQLite on a single host

Status: accepted

## Decision
Data lives in one SQLite file (`better-sqlite3`), shared by the bot and the dashboard processes. No
external database to run.

## Consequences
One host only. PostgreSQL as an option for multi-host setups is on the [roadmap](../../ROADMAP.md).
