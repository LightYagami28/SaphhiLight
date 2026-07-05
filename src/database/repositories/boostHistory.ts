import { db } from "@database/db";

export function hasBoostedBefore(guildId: string, userId: string): boolean {
  return !!db.prepare("SELECT 1 FROM boost_history WHERE guild_id = ? AND user_id = ?").get(guildId, userId);
}

export function recordFirstBoost(guildId: string, userId: string): void {
  db.prepare("INSERT OR IGNORE INTO boost_history (guild_id, user_id) VALUES (?, ?)").run(guildId, userId);
}
