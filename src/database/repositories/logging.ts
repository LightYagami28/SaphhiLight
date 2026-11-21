import { db } from "@database/db";
import { LOG_CATEGORIES, LogCategory } from "@shared/constants";

export function getLoggingConfig(guildId: string): Record<LogCategory, { channelId: string | null; enabled: boolean }> {
  const rows = db
    .prepare("SELECT * FROM logging_config WHERE guild_id = ?")
    .all(guildId) as { category: LogCategory; channel_id: string | null; enabled: number }[];
  const map = Object.fromEntries(
    LOG_CATEGORIES.map((c) => [c, { channelId: null, enabled: false }]),
  ) as Record<LogCategory, { channelId: string | null; enabled: boolean }>;
  for (const row of rows) {
    map[row.category] = { channelId: row.channel_id, enabled: !!row.enabled };
  }
  return map;
}

export function setLoggingChannel(guildId: string, category: LogCategory, channelId: string | null, enabled: boolean): void {
  db.prepare(
    `INSERT INTO logging_config (guild_id, category, channel_id, enabled) VALUES (?, ?, ?, ?)
     ON CONFLICT(guild_id, category) DO UPDATE SET channel_id=excluded.channel_id, enabled=excluded.enabled`,
  ).run(guildId, category, channelId, enabled ? 1 : 0);
}

export function setLoggingChannelForAll(guildId: string, channelId: string, enabled = true): void {
  const tx = db.transaction(() => {
    for (const category of LOG_CATEGORIES) {
      setLoggingChannel(guildId, category, channelId, enabled);
    }
  });
  tx();
}

export type IgnoreTargetType = "channel" | "role" | "user";

export function addLoggingIgnore(guildId: string, targetType: IgnoreTargetType, targetId: string): void {
  db.prepare(
    "INSERT OR IGNORE INTO logging_ignore (guild_id, target_type, target_id) VALUES (?, ?, ?)",
  ).run(guildId, targetType, targetId);
}

export function removeLoggingIgnore(guildId: string, targetType: IgnoreTargetType, targetId: string): void {
  db.prepare("DELETE FROM logging_ignore WHERE guild_id = ? AND target_type = ? AND target_id = ?").run(
    guildId,
    targetType,
    targetId,
  );
}

export function listLoggingIgnores(guildId: string): { targetType: IgnoreTargetType; targetId: string }[] {
  return db
    .prepare<unknown[], { target_type: IgnoreTargetType; target_id: string }>(
      "SELECT target_type, target_id FROM logging_ignore WHERE guild_id = ?",
    )
    .all(guildId)
    .map((r) => ({ targetType: r.target_type, targetId: r.target_id }));
}

export function isIgnored(guildId: string, targetType: IgnoreTargetType, targetId: string): boolean {
  return !!db
    .prepare(
      "SELECT 1 FROM logging_ignore WHERE guild_id = ? AND target_type = ? AND target_id = ?",
    )
    .get(guildId, targetType, targetId);
}
