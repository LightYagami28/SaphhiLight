import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { env } from "@shared/env";

fs.mkdirSync(path.dirname(env.databasePath), { recursive: true });

export const db = new Database(env.databasePath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

const migrationsDir = path.join(__dirname, "migrations");
for (const file of fs.readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()) {
  db.exec(fs.readFileSync(path.join(migrationsDir, file), "utf8"));
}

export function nextCaseNumber(guildId: string): number {
  const row = db
    .prepare<{ guildId: string }, { maxCase: number | null }>(
      "SELECT MAX(case_number) as maxCase FROM cases WHERE guild_id = @guildId",
    )
    .get({ guildId }) as { maxCase: number | null } | undefined;
  return (row?.maxCase ?? 0) + 1;
}

/** Parses a JSON TEXT column, returning `fallback` on empty/invalid content. */
export function parseJsonColumn<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
