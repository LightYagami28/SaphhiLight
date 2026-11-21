import { db, parseJsonColumn } from "@database/db";
import { RoleConnectionLogic } from "@shared/constants";

export interface RoleConnectionCondition {
  roleId: string;
  has: boolean; // true = must have the role, false = must NOT have the role
}

export interface RoleConnection {
  id: number;
  guildId: string;
  mainRoleId: string;
  logic: RoleConnectionLogic;
  conditions: RoleConnectionCondition[];
  enabled: boolean;
}

interface RoleConnectionRow {
  id: number;
  guild_id: string;
  main_role_id: string;
  logic: RoleConnectionLogic;
  conditions: string | null;
  enabled: number;
}

function rowToConnection(row: RoleConnectionRow): RoleConnection {
  return {
    id: row.id,
    guildId: row.guild_id,
    mainRoleId: row.main_role_id,
    logic: row.logic,
    conditions: parseJsonColumn(row.conditions, []),
    enabled: !!row.enabled,
  };
}

export function listRoleConnections(guildId: string): RoleConnection[] {
  return db
    .prepare<unknown[], RoleConnectionRow>("SELECT * FROM role_connections WHERE guild_id = ?")
    .all(guildId)
    .map(rowToConnection);
}

export function createRoleConnection(input: Omit<RoleConnection, "id">): RoleConnection {
  const info = db
    .prepare(
      `INSERT INTO role_connections (guild_id, main_role_id, logic, conditions, enabled)
       VALUES (@guildId, @mainRoleId, @logic, @conditions, @enabled)`,
    )
    .run({
      guildId: input.guildId,
      mainRoleId: input.mainRoleId,
      logic: input.logic,
      conditions: JSON.stringify(input.conditions),
      enabled: input.enabled ? 1 : 0,
    });
  return rowToConnection(
    db.prepare<unknown[], RoleConnectionRow>("SELECT * FROM role_connections WHERE id = ?").get(Number(info.lastInsertRowid))!,
  );
}

export function updateRoleConnection(
  guildId: string,
  id: number,
  patch: Partial<Omit<RoleConnection, "id" | "guildId">>,
): RoleConnection | null {
  const rows = listRoleConnections(guildId);
  const existing = rows.find((r) => r.id === id);
  if (!existing) return null;
  const merged = { ...existing, ...patch };
  db.prepare(
    `UPDATE role_connections SET main_role_id=@mainRoleId, logic=@logic, conditions=@conditions, enabled=@enabled
     WHERE guild_id=@guildId AND id=@id`,
  ).run({
    guildId,
    id,
    mainRoleId: merged.mainRoleId,
    logic: merged.logic,
    conditions: JSON.stringify(merged.conditions),
    enabled: merged.enabled ? 1 : 0,
  });
  return rowToConnection(
    db.prepare<unknown[], RoleConnectionRow>("SELECT * FROM role_connections WHERE id = ?").get(id)!,
  );
}

export function deleteRoleConnection(guildId: string, id: number): boolean {
  const info = db.prepare("DELETE FROM role_connections WHERE guild_id = ? AND id = ?").run(guildId, id);
  return info.changes > 0;
}
