import { db, parseJsonColumn } from "@database/db";
import type { APIEmbed } from "discord.js";

export type CustomCommandActionType =
  | "send_channel"
  | "send_specific_channel"
  | "dm_user"
  | "toggle_role"
  | "add_role"
  | "remove_role"
  | "set_role";

export interface CustomCommandAction {
  type: CustomCommandActionType;
  content?: string;
  channelId?: string;
  roleId?: string;
}

export interface CustomCommand {
  id: number;
  guildId: string;
  name: string;
  aliases: string[];
  actions: CustomCommandAction[];
  prefixEnabled: boolean;
  slashEnabled: boolean;
  ephemeral: boolean;
  roleRestrict: string[];
  channelRestrict: string[];
  cooldownSeconds: number;
  autoDeleteSeconds: number | null;
  autoReply: boolean;
}

interface CustomCommandRow {
  id: number;
  guild_id: string;
  name: string;
  aliases: string | null;
  actions: string | null;
  prefix_enabled: number;
  slash_enabled: number;
  ephemeral: number;
  role_restrict: string | null;
  channel_restrict: string | null;
  cooldown_seconds: number;
  auto_delete_seconds: number | null;
  auto_reply: number;
}

function rowToCommand(row: CustomCommandRow): CustomCommand {
  return {
    id: row.id,
    guildId: row.guild_id,
    name: row.name,
    aliases: parseJsonColumn(row.aliases, []),
    actions: parseJsonColumn(row.actions, []),
    prefixEnabled: !!row.prefix_enabled,
    slashEnabled: !!row.slash_enabled,
    ephemeral: !!row.ephemeral,
    roleRestrict: parseJsonColumn(row.role_restrict, []),
    channelRestrict: parseJsonColumn(row.channel_restrict, []),
    cooldownSeconds: row.cooldown_seconds,
    autoDeleteSeconds: row.auto_delete_seconds,
    autoReply: !!row.auto_reply,
  };
}

export function listCustomCommands(guildId: string): CustomCommand[] {
  return db
    .prepare<unknown[], CustomCommandRow>("SELECT * FROM custom_commands WHERE guild_id = ?")
    .all(guildId)
    .map(rowToCommand);
}

export function getCustomCommand(guildId: string, name: string): CustomCommand | null {
  const row = db
    .prepare<unknown[], CustomCommandRow>("SELECT * FROM custom_commands WHERE guild_id = ? AND name = ?")
    .get(guildId, name.toLowerCase());
  return row ? rowToCommand(row) : null;
}

export function getCustomCommandByNameOrAlias(guildId: string, nameOrAlias: string): CustomCommand | null {
  const direct = getCustomCommand(guildId, nameOrAlias);
  if (direct) return direct;
  const lowered = nameOrAlias.toLowerCase();
  return listCustomCommands(guildId).find((c) => c.aliases.includes(lowered)) ?? null;
}

export function upsertCustomCommand(
  guildId: string,
  name: string,
  patch: Partial<Omit<CustomCommand, "id" | "guildId" | "name">>,
): CustomCommand {
  const existing = getCustomCommand(guildId, name);
  const merged: Omit<CustomCommand, "id"> = {
    guildId,
    name: name.toLowerCase(),
    aliases: patch.aliases ?? existing?.aliases ?? [],
    actions: patch.actions ?? existing?.actions ?? [],
    prefixEnabled: patch.prefixEnabled ?? existing?.prefixEnabled ?? true,
    slashEnabled: patch.slashEnabled ?? existing?.slashEnabled ?? false,
    ephemeral: patch.ephemeral ?? existing?.ephemeral ?? false,
    roleRestrict: patch.roleRestrict ?? existing?.roleRestrict ?? [],
    channelRestrict: patch.channelRestrict ?? existing?.channelRestrict ?? [],
    cooldownSeconds: patch.cooldownSeconds ?? existing?.cooldownSeconds ?? 0,
    autoDeleteSeconds: patch.autoDeleteSeconds ?? existing?.autoDeleteSeconds ?? null,
    autoReply: patch.autoReply ?? existing?.autoReply ?? false,
  };
  db.prepare(
    `INSERT INTO custom_commands (guild_id, name, aliases, actions, prefix_enabled, slash_enabled, ephemeral, role_restrict, channel_restrict, cooldown_seconds, auto_delete_seconds, auto_reply)
     VALUES (@guildId, @name, @aliases, @actions, @prefixEnabled, @slashEnabled, @ephemeral, @roleRestrict, @channelRestrict, @cooldownSeconds, @autoDeleteSeconds, @autoReply)
     ON CONFLICT(guild_id, name) DO UPDATE SET
       aliases=excluded.aliases, actions=excluded.actions, prefix_enabled=excluded.prefix_enabled,
       slash_enabled=excluded.slash_enabled, ephemeral=excluded.ephemeral, role_restrict=excluded.role_restrict,
       channel_restrict=excluded.channel_restrict, cooldown_seconds=excluded.cooldown_seconds,
       auto_delete_seconds=excluded.auto_delete_seconds, auto_reply=excluded.auto_reply`,
  ).run({
    guildId: merged.guildId,
    name: merged.name,
    aliases: JSON.stringify(merged.aliases),
    actions: JSON.stringify(merged.actions),
    prefixEnabled: merged.prefixEnabled ? 1 : 0,
    slashEnabled: merged.slashEnabled ? 1 : 0,
    ephemeral: merged.ephemeral ? 1 : 0,
    roleRestrict: JSON.stringify(merged.roleRestrict),
    channelRestrict: JSON.stringify(merged.channelRestrict),
    cooldownSeconds: merged.cooldownSeconds,
    autoDeleteSeconds: merged.autoDeleteSeconds,
    autoReply: merged.autoReply ? 1 : 0,
  });
  return getCustomCommand(guildId, name)!;
}

export function deleteCustomCommand(guildId: string, name: string): boolean {
  const info = db
    .prepare("DELETE FROM custom_commands WHERE guild_id = ? AND name = ?")
    .run(guildId, name.toLowerCase());
  return info.changes > 0;
}

export interface DefaultCommandSettings {
  guildId: string;
  commandName: string;
  enabled: boolean;
  aliases: string[];
  roleRestrict: string[];
  channelRestrict: string[];
  cooldownSeconds: number;
}

interface DefaultCommandSettingsRow {
  enabled: number;
  aliases: string | null;
  role_restrict: string | null;
  channel_restrict: string | null;
  cooldown_seconds: number;
}

export function getDefaultCommandSettings(guildId: string, commandName: string): DefaultCommandSettings {
  const row = db
    .prepare<unknown[], DefaultCommandSettingsRow>(
      "SELECT * FROM default_command_settings WHERE guild_id = ? AND command_name = ?",
    )
    .get(guildId, commandName);
  if (row) {
    return {
      guildId,
      commandName,
      enabled: !!row.enabled,
      aliases: parseJsonColumn(row.aliases, []),
      roleRestrict: parseJsonColumn(row.role_restrict, []),
      channelRestrict: parseJsonColumn(row.channel_restrict, []),
      cooldownSeconds: row.cooldown_seconds,
    };
  }
  return {
    guildId,
    commandName,
    enabled: true,
    aliases: [],
    roleRestrict: [],
    channelRestrict: [],
    cooldownSeconds: 0,
  };
}

export function upsertDefaultCommandSettings(
  guildId: string,
  commandName: string,
  patch: Partial<Omit<DefaultCommandSettings, "guildId" | "commandName">>,
): DefaultCommandSettings {
  const current = getDefaultCommandSettings(guildId, commandName);
  const merged = { ...current, ...patch };
  db.prepare(
    `INSERT INTO default_command_settings (guild_id, command_name, enabled, aliases, role_restrict, channel_restrict, cooldown_seconds)
     VALUES (@guildId, @commandName, @enabled, @aliases, @roleRestrict, @channelRestrict, @cooldownSeconds)
     ON CONFLICT(guild_id, command_name) DO UPDATE SET
       enabled=excluded.enabled, aliases=excluded.aliases, role_restrict=excluded.role_restrict,
       channel_restrict=excluded.channel_restrict, cooldown_seconds=excluded.cooldown_seconds`,
  ).run({
    guildId,
    commandName,
    enabled: merged.enabled ? 1 : 0,
    aliases: JSON.stringify(merged.aliases),
    roleRestrict: JSON.stringify(merged.roleRestrict),
    channelRestrict: JSON.stringify(merged.channelRestrict),
    cooldownSeconds: merged.cooldownSeconds,
  });
  return merged;
}

export interface Template {
  id: number;
  guildId: string;
  name: string;
  content: {
    text?: string;
    embeds?: APIEmbed[];
    buttons?: { id: string; label: string; style: string; action: CustomCommandAction }[];
    selectMenu?: {
      id: string;
      placeholder: string;
      options: { id: string; label: string; action: CustomCommandAction }[];
    };
  };
  sticky: boolean;
  scheduledAt: string | null;
}

interface TemplateRow {
  id: number;
  guild_id: string;
  name: string;
  content: string | null;
  sticky: number;
  scheduled_at: string | null;
}

function rowToTemplate(row: TemplateRow): Template {
  return {
    id: row.id,
    guildId: row.guild_id,
    name: row.name,
    content: parseJsonColumn(row.content, {}),
    sticky: !!row.sticky,
    scheduledAt: row.scheduled_at,
  };
}

export function listTemplates(guildId: string): Template[] {
  return db
    .prepare<unknown[], TemplateRow>("SELECT * FROM templates WHERE guild_id = ?")
    .all(guildId)
    .map(rowToTemplate);
}

export function getTemplateById(id: number): Template | null {
  const row = db.prepare<unknown[], TemplateRow>("SELECT * FROM templates WHERE id = ?").get(id);
  return row ? rowToTemplate(row) : null;
}

export function getTemplate(guildId: string, name: string): Template | null {
  const row = db
    .prepare<unknown[], TemplateRow>("SELECT * FROM templates WHERE guild_id = ? AND name = ?")
    .get(guildId, name.toLowerCase());
  return row ? rowToTemplate(row) : null;
}

export function upsertTemplate(
  guildId: string,
  name: string,
  content: Template["content"],
  sticky = false,
  scheduledAt: string | null = null,
): Template {
  db.prepare(
    `INSERT INTO templates (guild_id, name, content, sticky, scheduled_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(guild_id, name) DO UPDATE SET content=excluded.content, sticky=excluded.sticky, scheduled_at=excluded.scheduled_at`,
  ).run(guildId, name.toLowerCase(), JSON.stringify(content), sticky ? 1 : 0, scheduledAt);
  return getTemplate(guildId, name)!;
}

export function deleteTemplate(guildId: string, name: string): boolean {
  const info = db
    .prepare("DELETE FROM templates WHERE guild_id = ? AND name = ?")
    .run(guildId, name.toLowerCase());
  return info.changes > 0;
}
