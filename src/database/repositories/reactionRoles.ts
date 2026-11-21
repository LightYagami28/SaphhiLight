import { db, parseJsonColumn } from "@database/db";
import { ReactionRoleMode } from "@shared/constants";

export interface ReactionRoleEntry {
  id: number;
  reactionRoleId: number;
  emoji: string;
  roleId: string;
  removeRoleIds: string[];
}

export interface ReactionRoleMessage {
  id: number;
  guildId: string;
  messageId: string;
  channelId: string;
  mode: ReactionRoleMode;
  maxRolesPerUser: number | null;
  whitelistRoleIds: string[];
  blacklistRoleIds: string[];
  entries: ReactionRoleEntry[];
}

interface ReactionRoleEntryRow {
  id: number;
  reaction_role_id: number;
  emoji: string;
  role_id: string;
  remove_role_ids: string | null;
}

interface ReactionRoleMessageRow {
  id: number;
  guild_id: string;
  message_id: string;
  channel_id: string;
  mode: ReactionRoleMode;
  max_roles_per_user: number | null;
  whitelist_role_ids: string | null;
  blacklist_role_ids: string | null;
}

function rowToEntry(row: ReactionRoleEntryRow): ReactionRoleEntry {
  return {
    id: row.id,
    reactionRoleId: row.reaction_role_id,
    emoji: row.emoji,
    roleId: row.role_id,
    removeRoleIds: parseJsonColumn(row.remove_role_ids, []),
  };
}

function loadEntries(reactionRoleId: number): ReactionRoleEntry[] {
  return db
    .prepare<unknown[], ReactionRoleEntryRow>("SELECT * FROM reaction_role_entries WHERE reaction_role_id = ?")
    .all(reactionRoleId)
    .map(rowToEntry);
}

function rowToMessage(row: ReactionRoleMessageRow): ReactionRoleMessage {
  return {
    id: row.id,
    guildId: row.guild_id,
    messageId: row.message_id,
    channelId: row.channel_id,
    mode: row.mode,
    maxRolesPerUser: row.max_roles_per_user,
    whitelistRoleIds: parseJsonColumn(row.whitelist_role_ids, []),
    blacklistRoleIds: parseJsonColumn(row.blacklist_role_ids, []),
    entries: loadEntries(row.id),
  };
}

export function listReactionRoleMessages(guildId: string): ReactionRoleMessage[] {
  return db
    .prepare<unknown[], ReactionRoleMessageRow>("SELECT * FROM reaction_roles WHERE guild_id = ?")
    .all(guildId)
    .map(rowToMessage);
}

export function getReactionRoleMessage(messageId: string): ReactionRoleMessage | null {
  const row = db
    .prepare<unknown[], ReactionRoleMessageRow>("SELECT * FROM reaction_roles WHERE message_id = ?")
    .get(messageId);
  return row ? rowToMessage(row) : null;
}

export function createReactionRoleMessage(input: {
  guildId: string;
  messageId: string;
  channelId: string;
  mode?: ReactionRoleMode;
  maxRolesPerUser?: number | null;
  whitelistRoleIds?: string[];
  blacklistRoleIds?: string[];
}): ReactionRoleMessage {
  const info = db
    .prepare(
      `INSERT INTO reaction_roles (guild_id, message_id, channel_id, mode, max_roles_per_user, whitelist_role_ids, blacklist_role_ids)
       VALUES (@guildId, @messageId, @channelId, @mode, @maxRolesPerUser, @whitelistRoleIds, @blacklistRoleIds)`,
    )
    .run({
      guildId: input.guildId,
      messageId: input.messageId,
      channelId: input.channelId,
      mode: input.mode ?? "normal",
      maxRolesPerUser: input.maxRolesPerUser ?? null,
      whitelistRoleIds: JSON.stringify(input.whitelistRoleIds ?? []),
      blacklistRoleIds: JSON.stringify(input.blacklistRoleIds ?? []),
    });
  return rowToMessage(
    db.prepare<unknown[], ReactionRoleMessageRow>("SELECT * FROM reaction_roles WHERE id = ?").get(Number(info.lastInsertRowid))!,
  );
}

export function addReactionRoleEntry(
  reactionRoleId: number,
  emoji: string,
  roleId: string,
  removeRoleIds: string[] = [],
): ReactionRoleEntry {
  const info = db
    .prepare(
      "INSERT INTO reaction_role_entries (reaction_role_id, emoji, role_id, remove_role_ids) VALUES (?, ?, ?, ?)",
    )
    .run(reactionRoleId, emoji, roleId, JSON.stringify(removeRoleIds));
  return rowToEntry(
    db.prepare<unknown[], ReactionRoleEntryRow>("SELECT * FROM reaction_role_entries WHERE id = ?").get(Number(info.lastInsertRowid))!,
  );
}

export function removeReactionRoleEntry(reactionRoleId: number, emoji: string): void {
  db.prepare("DELETE FROM reaction_role_entries WHERE reaction_role_id = ? AND emoji = ?").run(
    reactionRoleId,
    emoji,
  );
}

export function deleteReactionRoleMessage(guildId: string, id: number): boolean {
  const info = db.prepare("DELETE FROM reaction_roles WHERE guild_id = ? AND id = ?").run(guildId, id);
  return info.changes > 0;
}
