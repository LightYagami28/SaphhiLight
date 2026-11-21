import { db, parseJsonColumn } from "@database/db";
import type { APIEmbed } from "discord.js";
import { randomInt } from "node:crypto";
import { WelcomeMessageType } from "@shared/constants";

export interface WelcomeMessageSettings {
  sendAfterSeconds?: number;
  deleteAfterSeconds?: number;
  waitForRulesScreening?: boolean;
  deleteWhenUserLeaves?: boolean;
  ignoreBots?: boolean;
  ignoreUsers?: string[];
  onlyFirstTimeBoost?: boolean;
  deleteBoostSystemMessage?: boolean;
  requireMembershipDurationMs?: number;
}

export interface WelcomeMessage {
  id: number;
  guildId: string;
  type: WelcomeMessageType;
  channelId: string | null;
  isDm: boolean;
  content: { text?: string; embeds?: APIEmbed[] };
  groupId: string | null;
  weight: number;
  settings: WelcomeMessageSettings;
  enabled: boolean;
}

interface WelcomeMessageRow {
  id: number;
  guild_id: string;
  type: WelcomeMessageType;
  channel_id: string | null;
  is_dm: number;
  content: string | null;
  group_id: string | null;
  weight: number;
  settings: string | null;
  enabled: number;
}

function rowToMessage(row: WelcomeMessageRow): WelcomeMessage {
  return {
    id: row.id,
    guildId: row.guild_id,
    type: row.type,
    channelId: row.channel_id,
    isDm: !!row.is_dm,
    content: parseJsonColumn(row.content, {}),
    groupId: row.group_id,
    weight: row.weight,
    settings: parseJsonColumn(row.settings, {}),
    enabled: !!row.enabled,
  };
}

export function listWelcomeMessages(guildId: string, type?: WelcomeMessageType): WelcomeMessage[] {
  const rows = type
    ? db.prepare<unknown[], WelcomeMessageRow>("SELECT * FROM welcome_messages WHERE guild_id = ? AND type = ?").all(guildId, type)
    : db.prepare<unknown[], WelcomeMessageRow>("SELECT * FROM welcome_messages WHERE guild_id = ?").all(guildId);
  return rows.map(rowToMessage);
}

export function getWelcomeMessage(guildId: string, id: number): WelcomeMessage | null {
  const row = db
    .prepare<unknown[], WelcomeMessageRow>("SELECT * FROM welcome_messages WHERE guild_id = ? AND id = ?")
    .get(guildId, id);
  return row ? rowToMessage(row) : null;
}

export function createWelcomeMessage(input: Omit<WelcomeMessage, "id">): WelcomeMessage {
  const info = db
    .prepare(
      `INSERT INTO welcome_messages (guild_id, type, channel_id, is_dm, content, group_id, weight, settings, enabled)
       VALUES (@guildId, @type, @channelId, @isDm, @content, @groupId, @weight, @settings, @enabled)`,
    )
    .run({
      guildId: input.guildId,
      type: input.type,
      channelId: input.channelId,
      isDm: input.isDm ? 1 : 0,
      content: JSON.stringify(input.content),
      groupId: input.groupId,
      weight: input.weight,
      settings: JSON.stringify(input.settings),
      enabled: input.enabled ? 1 : 0,
    });
  return getWelcomeMessage(input.guildId, Number(info.lastInsertRowid))!;
}

export function updateWelcomeMessage(
  guildId: string,
  id: number,
  patch: Partial<Omit<WelcomeMessage, "id" | "guildId">>,
): WelcomeMessage | null {
  const existing = getWelcomeMessage(guildId, id);
  if (!existing) return null;
  const merged = { ...existing, ...patch };
  db.prepare(
    `UPDATE welcome_messages SET type=@type, channel_id=@channelId, is_dm=@isDm, content=@content,
     group_id=@groupId, weight=@weight, settings=@settings, enabled=@enabled
     WHERE guild_id=@guildId AND id=@id`,
  ).run({
    guildId,
    id,
    type: merged.type,
    channelId: merged.channelId,
    isDm: merged.isDm ? 1 : 0,
    content: JSON.stringify(merged.content),
    groupId: merged.groupId,
    weight: merged.weight,
    settings: JSON.stringify(merged.settings),
    enabled: merged.enabled ? 1 : 0,
  });
  return getWelcomeMessage(guildId, id);
}

export function deleteWelcomeMessage(guildId: string, id: number): boolean {
  const info = db.prepare("DELETE FROM welcome_messages WHERE guild_id = ? AND id = ?").run(guildId, id);
  return info.changes > 0;
}

/** Picks one message from a random group by weight, or returns it as-is if ungrouped. */
export function pickWeighted(messages: WelcomeMessage[]): WelcomeMessage | null {
  if (messages.length === 0) return null;
  const totalWeight = messages.reduce((sum, m) => sum + Math.max(1, m.weight), 0);
  let roll = randomInt(Math.ceil(totalWeight));
  // roll < ceil(totalWeight), so some message always brings it to <= 0 and find() always matches.
  return messages.find((m) => (roll -= Math.max(1, m.weight)) <= 0)!;
}
