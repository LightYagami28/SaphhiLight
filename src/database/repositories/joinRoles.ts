import { db } from "@database/db";

export interface JoinRole {
  id: number;
  guildId: string;
  roleId: string;
  delaySeconds: number;
  requiresRulesScreening: boolean;
  isBotRole: boolean;
  userId: string | null;
}

interface JoinRoleRow {
  id: number;
  guild_id: string;
  role_id: string;
  delay_seconds: number;
  requires_rules_screening: number;
  is_bot_role: number;
  user_id: string | null;
}

function rowToJoinRole(row: JoinRoleRow): JoinRole {
  return {
    id: row.id,
    guildId: row.guild_id,
    roleId: row.role_id,
    delaySeconds: row.delay_seconds,
    requiresRulesScreening: !!row.requires_rules_screening,
    isBotRole: !!row.is_bot_role,
    userId: row.user_id,
  };
}

export function listJoinRoles(guildId: string): JoinRole[] {
  return db
    .prepare<unknown[], JoinRoleRow>("SELECT * FROM join_roles WHERE guild_id = ?")
    .all(guildId)
    .map(rowToJoinRole);
}

export function addJoinRole(input: Omit<JoinRole, "id">): JoinRole {
  const info = db
    .prepare(
      `INSERT INTO join_roles (guild_id, role_id, delay_seconds, requires_rules_screening, is_bot_role, user_id)
       VALUES (@guildId, @roleId, @delaySeconds, @requiresRulesScreening, @isBotRole, @userId)`,
    )
    .run({
      guildId: input.guildId,
      roleId: input.roleId,
      delaySeconds: input.delaySeconds,
      requiresRulesScreening: input.requiresRulesScreening ? 1 : 0,
      isBotRole: input.isBotRole ? 1 : 0,
      userId: input.userId,
    });
  return rowToJoinRole(
    db.prepare<unknown[], JoinRoleRow>("SELECT * FROM join_roles WHERE id = ?").get(Number(info.lastInsertRowid))!,
  );
}

export function removeJoinRole(guildId: string, id: number): boolean {
  const info = db.prepare("DELETE FROM join_roles WHERE guild_id = ? AND id = ?").run(guildId, id);
  return info.changes > 0;
}
