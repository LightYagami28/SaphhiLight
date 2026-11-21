import { db, parseJsonColumn } from "@database/db";
import { AutomodAction, AutomodRuleType } from "@shared/constants";

export interface AutomodRule {
  id: number;
  guildId: string;
  name: string;
  type: AutomodRuleType;
  enabled: boolean;
  config: Record<string, unknown>;
  actions: AutomodAction[];
  includeRoles: string[];
  excludeRoles: string[];
  includeChannels: string[];
  excludeChannels: string[];
}

interface AutomodRuleRow {
  id: number;
  guild_id: string;
  name: string;
  type: AutomodRuleType;
  enabled: number;
  config: string | null;
  actions: string | null;
  include_roles: string | null;
  exclude_roles: string | null;
  include_channels: string | null;
  exclude_channels: string | null;
}

function rowToRule(row: AutomodRuleRow): AutomodRule {
  return {
    id: row.id,
    guildId: row.guild_id,
    name: row.name,
    type: row.type,
    enabled: !!row.enabled,
    config: parseJsonColumn(row.config, {}),
    actions: parseJsonColumn(row.actions, []),
    includeRoles: parseJsonColumn(row.include_roles, []),
    excludeRoles: parseJsonColumn(row.exclude_roles, []),
    includeChannels: parseJsonColumn(row.include_channels, []),
    excludeChannels: parseJsonColumn(row.exclude_channels, []),
  };
}

export function listAutomodRules(guildId: string, enabledOnly = false): AutomodRule[] {
  const rows = enabledOnly
    ? db.prepare<unknown[], AutomodRuleRow>("SELECT * FROM automod_rules WHERE guild_id = ? AND enabled = 1").all(guildId)
    : db.prepare<unknown[], AutomodRuleRow>("SELECT * FROM automod_rules WHERE guild_id = ?").all(guildId);
  return rows.map(rowToRule);
}

export function getAutomodRule(guildId: string, id: number): AutomodRule | null {
  const row = db
    .prepare<unknown[], AutomodRuleRow>("SELECT * FROM automod_rules WHERE guild_id = ? AND id = ?")
    .get(guildId, id);
  return row ? rowToRule(row) : null;
}

export function createAutomodRule(input: Omit<AutomodRule, "id">): AutomodRule {
  const info = db
    .prepare(
      `INSERT INTO automod_rules (guild_id, name, type, enabled, config, actions, include_roles, exclude_roles, include_channels, exclude_channels)
       VALUES (@guildId, @name, @type, @enabled, @config, @actions, @includeRoles, @excludeRoles, @includeChannels, @excludeChannels)`,
    )
    .run({
      guildId: input.guildId,
      name: input.name,
      type: input.type,
      enabled: input.enabled ? 1 : 0,
      config: JSON.stringify(input.config),
      actions: JSON.stringify(input.actions),
      includeRoles: JSON.stringify(input.includeRoles),
      excludeRoles: JSON.stringify(input.excludeRoles),
      includeChannels: JSON.stringify(input.includeChannels),
      excludeChannels: JSON.stringify(input.excludeChannels),
    });
  return getAutomodRule(input.guildId, Number(info.lastInsertRowid))!;
}

export function updateAutomodRule(guildId: string, id: number, patch: Partial<Omit<AutomodRule, "id" | "guildId">>): AutomodRule | null {
  const existing = getAutomodRule(guildId, id);
  if (!existing) return null;
  const merged = { ...existing, ...patch };
  db.prepare(
    `UPDATE automod_rules SET name=@name, type=@type, enabled=@enabled, config=@config, actions=@actions,
     include_roles=@includeRoles, exclude_roles=@excludeRoles, include_channels=@includeChannels, exclude_channels=@excludeChannels
     WHERE guild_id=@guildId AND id=@id`,
  ).run({
    guildId,
    id,
    name: merged.name,
    type: merged.type,
    enabled: merged.enabled ? 1 : 0,
    config: JSON.stringify(merged.config),
    actions: JSON.stringify(merged.actions),
    includeRoles: JSON.stringify(merged.includeRoles),
    excludeRoles: JSON.stringify(merged.excludeRoles),
    includeChannels: JSON.stringify(merged.includeChannels),
    excludeChannels: JSON.stringify(merged.excludeChannels),
  });
  return getAutomodRule(guildId, id);
}

export function deleteAutomodRule(guildId: string, id: number): boolean {
  const info = db.prepare("DELETE FROM automod_rules WHERE guild_id = ? AND id = ?").run(guildId, id);
  return info.changes > 0;
}

export interface JoinGuardConfig {
  guildId: string;
  enabled: boolean;
  minAccountAgeHours: number;
  blockDefaultAvatar: boolean;
  blockGeneratedName: boolean;
  flaggedNamePatterns: string[];
  blockUnverifiedBots: boolean;
  action: "kick" | "ban" | "quarantine_role" | "log_only";
  logChannelId: string | null;
}

interface JoinGuardRow {
  enabled: number;
  min_account_age_hours: number;
  block_default_avatar: number;
  block_generated_name: number;
  flagged_name_patterns: string | null;
  block_unverified_bots: number;
  action: JoinGuardConfig["action"];
  log_channel_id: string | null;
}

export function getJoinGuardConfig(guildId: string): JoinGuardConfig {
  const row = db.prepare<unknown[], JoinGuardRow>("SELECT * FROM join_guard_config WHERE guild_id = ?").get(guildId);
  if (row) {
    return {
      guildId,
      enabled: !!row.enabled,
      minAccountAgeHours: row.min_account_age_hours,
      blockDefaultAvatar: !!row.block_default_avatar,
      blockGeneratedName: !!row.block_generated_name,
      flaggedNamePatterns: parseJsonColumn(row.flagged_name_patterns, []),
      blockUnverifiedBots: !!row.block_unverified_bots,
      action: row.action,
      logChannelId: row.log_channel_id,
    };
  }
  db.prepare("INSERT INTO join_guard_config (guild_id) VALUES (?)").run(guildId);
  return getJoinGuardConfig(guildId);
}

export function updateJoinGuardConfig(guildId: string, patch: Partial<Omit<JoinGuardConfig, "guildId">>): JoinGuardConfig {
  const current = getJoinGuardConfig(guildId);
  const merged = { ...current, ...patch };
  db.prepare(
    `UPDATE join_guard_config SET enabled=@enabled, min_account_age_hours=@minAccountAgeHours,
     block_default_avatar=@blockDefaultAvatar, block_generated_name=@blockGeneratedName,
     flagged_name_patterns=@flaggedNamePatterns, block_unverified_bots=@blockUnverifiedBots,
     action=@action, log_channel_id=@logChannelId WHERE guild_id=@guildId`,
  ).run({
    guildId,
    enabled: merged.enabled ? 1 : 0,
    minAccountAgeHours: merged.minAccountAgeHours,
    blockDefaultAvatar: merged.blockDefaultAvatar ? 1 : 0,
    blockGeneratedName: merged.blockGeneratedName ? 1 : 0,
    flaggedNamePatterns: JSON.stringify(merged.flaggedNamePatterns),
    blockUnverifiedBots: merged.blockUnverifiedBots ? 1 : 0,
    action: merged.action,
    logChannelId: merged.logChannelId,
  });
  return merged;
}
