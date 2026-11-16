# 0002 - Dashboard re-checks permissions on every request

Status: accepted

## Decision
Every dashboard request carrying a server id re-verifies the "Manage Server" permission against the
Discord API instead of trusting the session.

## Consequences
One extra API call per request; a user who loses the permission loses dashboard access immediately.
