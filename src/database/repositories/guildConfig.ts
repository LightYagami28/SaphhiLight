import { db, parseJsonColumn } from "@database/db";
import { DEFAULT_PREFIX } from "@shared/constants";

export interface GuildConfig {
  guildId: string;
  durationLanguage: string;
  dateFormat: string;
  errorLogEnabled: boolean;
  deleteDataOnKick: boolean;
  managerRoleIds: string[];
  advancedPermissions: { targetId: string; type: "user" | "role"; modules: string[] }[];
}

interface GuildConfigRow {
  guild_id: string;
  duration_language: string;
  date_format: string;
  error_log_enabled: number;
  delete_data_on_kick: number;
  manager_role_ids: string;
  advanced_permissions: string;
}

function rowToConfig(row: GuildConfigRow): GuildConfig {
  return {
    guildId: row.guild_id,
    durationLanguage: row.duration_language,
    dateFormat: row.date_format,
    errorLogEnabled: !!row.error_log_enabled,
    deleteDataOnKick: !!row.delete_data_on_kick,
    managerRoleIds: parseJsonColumn(row.manager_role_ids, []),
    advancedPermissions: parseJsonColumn(row.advanced_permissions, []),
  };
}

export function getGuildConfig(guildId: string): GuildConfig {
  const row = db
    .prepare("SELECT * FROM guild_config WHERE guild_id = ?")
    .get(guildId) as GuildConfigRow | undefined;
  if (row) return rowToConfig(row);

  db.prepare("INSERT INTO guild_config (guild_id) VALUES (?)").run(guildId);
  return getGuildConfig(guildId);
}

export function updateGuildConfig(guildId: string, patch: Partial<GuildConfig>): GuildConfig {
  getGuildConfig(guildId); // ensure row exists
  const current = getGuildConfig(guildId);
  const merged: GuildConfig = { ...current, ...patch, guildId };
  db.prepare(
    `UPDATE guild_config SET duration_language = @durationLanguage, date_format = @dateFormat,
     error_log_enabled = @errorLogEnabled, delete_data_on_kick = @deleteDataOnKick,
     manager_role_ids = @managerRoleIds, advanced_permissions = @advancedPermissions
     WHERE guild_id = @guildId`,
  ).run({
    guildId,
    durationLanguage: merged.durationLanguage,
    dateFormat: merged.dateFormat,
    errorLogEnabled: merged.errorLogEnabled ? 1 : 0,
    deleteDataOnKick: merged.deleteDataOnKick ? 1 : 0,
    managerRoleIds: JSON.stringify(merged.managerRoleIds),
    advancedPermissions: JSON.stringify(merged.advancedPermissions),
  });
  return merged;
}

export function getPrefixes(guildId: string): string[] {
  const rows = db
    .prepare("SELECT prefix FROM prefixes WHERE guild_id = ?")
    .all(guildId) as { prefix: string }[];
  const prefixes = rows.map((r) => r.prefix);
  return prefixes.length ? prefixes : [DEFAULT_PREFIX];
}

export function addPrefix(guildId: string, prefix: string): void {
  db.prepare("INSERT OR IGNORE INTO prefixes (guild_id, prefix) VALUES (?, ?)").run(
    guildId,
    prefix,
  );
}

export function removePrefix(guildId: string, prefix: string): void {
  db.prepare("DELETE FROM prefixes WHERE guild_id = ? AND prefix = ?").run(guildId, prefix);
}

export function logError(guildId: string, message: string, context?: string): void {
  db.prepare("INSERT INTO error_logs (guild_id, message, context) VALUES (?, ?, ?)").run(
    guildId,
    message,
    context ?? null,
  );
}

export interface ErrorLogRow {
  id: number;
  guild_id: string;
  message: string;
  created_at: string;
}

export function listErrorLogs(guildId: string, limit = 50): ErrorLogRow[] {
  return db
    .prepare<unknown[], ErrorLogRow>("SELECT * FROM error_logs WHERE guild_id = ? ORDER BY id DESC LIMIT ?")
    .all(guildId, limit);
}

export function clearErrorLog(guildId: string, id: number): void {
  db.prepare("DELETE FROM error_logs WHERE guild_id = ? AND id = ?").run(guildId, id);
}

export function clearAllErrorLogs(guildId: string): void {
  db.prepare("DELETE FROM error_logs WHERE guild_id = ?").run(guildId);
}

export function createBackup(guildId: string, data: unknown): number {
  const info = db
    .prepare("INSERT INTO config_backups (guild_id, data) VALUES (?, ?)")
    .run(guildId, JSON.stringify(data));
  return Number(info.lastInsertRowid);
}

export function listBackups(guildId: string, limit = 20) {
  return db
    .prepare("SELECT id, created_at FROM config_backups WHERE guild_id = ? ORDER BY id DESC LIMIT ?")
    .all(guildId, limit);
}

export function getBackup(guildId: string, id: number) {
  const row = db
    .prepare("SELECT * FROM config_backups WHERE guild_id = ? AND id = ?")
    .get(guildId, id) as { data: string } | undefined;
  return row ? (JSON.parse(row.data) as unknown) : null;
}

export function deleteAllGuildData(guildId: string): void {
  const tables = [
    "guild_config",
    "prefixes",
    "error_logs",
    "config_backups",
    "mod_settings",
    "immune_roles",
    "predefined_reasons",
    "cases",
    "user_reports",
    "custom_commands",
    "default_command_settings",
    "templates",
    "automod_rules",
    "join_guard_config",
    "join_roles",
    "reaction_roles",
    "welcome_messages",
    "role_connections",
    "logging_config",
    "logging_ignore",
    "social_subscriptions",
    "branding_config",
    "appeal_forms",
    "appeal_submissions",
    "appeal_blocks",
  ];
  const tx = db.transaction(() => {
    for (const table of tables) {
      db.prepare(`DELETE FROM ${table} WHERE guild_id = ?`).run(guildId);
    }
  });
  tx();
}
