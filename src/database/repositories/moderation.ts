import { db, nextCaseNumber, parseJsonColumn } from "@database/db";
import { ImmunityScope, PunishmentType } from "@shared/constants";

export interface ModSettings {
  guildId: string;
  dmOnPunish: boolean;
  dmOnUnpunish: boolean;
  deleteCommandMessage: boolean;
  mandatoryReason: boolean;
  useDiscordTimeout: boolean;
  allowMultipleMutes: boolean;
  defaultMuteDurationMs: number;
  modLogChannelId: string | null;
  reportChannelId: string | null;
  showModeratorInDm: boolean;
}

interface ModSettingsRow {
  guild_id: string;
  dm_on_punish: number;
  dm_on_unpunish: number;
  delete_command_message: number;
  mandatory_reason: number;
  use_discord_timeout: number;
  allow_multiple_mutes: number;
  default_mute_duration_ms: number;
  mod_log_channel_id: string | null;
  report_channel_id: string | null;
  show_moderator_in_dm: number;
}

function rowToSettings(row: ModSettingsRow): ModSettings {
  return {
    guildId: row.guild_id,
    dmOnPunish: !!row.dm_on_punish,
    dmOnUnpunish: !!row.dm_on_unpunish,
    deleteCommandMessage: !!row.delete_command_message,
    mandatoryReason: !!row.mandatory_reason,
    useDiscordTimeout: !!row.use_discord_timeout,
    allowMultipleMutes: !!row.allow_multiple_mutes,
    defaultMuteDurationMs: row.default_mute_duration_ms,
    modLogChannelId: row.mod_log_channel_id,
    reportChannelId: row.report_channel_id,
    showModeratorInDm: !!row.show_moderator_in_dm,
  };
}

export function getModSettings(guildId: string): ModSettings {
  const row = db
    .prepare("SELECT * FROM mod_settings WHERE guild_id = ?")
    .get(guildId) as ModSettingsRow | undefined;
  if (row) return rowToSettings(row);
  db.prepare("INSERT INTO mod_settings (guild_id) VALUES (?)").run(guildId);
  return getModSettings(guildId);
}

export function updateModSettings(guildId: string, patch: Partial<ModSettings>): ModSettings {
  const current = getModSettings(guildId);
  const merged = { ...current, ...patch };
  db.prepare(
    `UPDATE mod_settings SET dm_on_punish=@dmOnPunish, dm_on_unpunish=@dmOnUnpunish,
     delete_command_message=@deleteCommandMessage, mandatory_reason=@mandatoryReason,
     use_discord_timeout=@useDiscordTimeout, allow_multiple_mutes=@allowMultipleMutes,
     default_mute_duration_ms=@defaultMuteDurationMs, mod_log_channel_id=@modLogChannelId,
     report_channel_id=@reportChannelId, show_moderator_in_dm=@showModeratorInDm
     WHERE guild_id=@guildId`,
  ).run({
    guildId,
    dmOnPunish: merged.dmOnPunish ? 1 : 0,
    dmOnUnpunish: merged.dmOnUnpunish ? 1 : 0,
    deleteCommandMessage: merged.deleteCommandMessage ? 1 : 0,
    mandatoryReason: merged.mandatoryReason ? 1 : 0,
    useDiscordTimeout: merged.useDiscordTimeout ? 1 : 0,
    allowMultipleMutes: merged.allowMultipleMutes ? 1 : 0,
    defaultMuteDurationMs: merged.defaultMuteDurationMs,
    modLogChannelId: merged.modLogChannelId,
    reportChannelId: merged.reportChannelId,
    showModeratorInDm: merged.showModeratorInDm ? 1 : 0,
  });
  return merged;
}

export interface ImmuneRole {
  id: number;
  guildId: string;
  roleId: string;
  scope: ImmunityScope;
  respectHierarchy: boolean;
}

interface ImmuneRoleRow {
  id: number;
  guild_id: string;
  role_id: string;
  scope: ImmunityScope;
  respect_hierarchy: number;
}

export function listImmuneRoles(guildId: string): ImmuneRole[] {
  const rows = db.prepare<unknown[], ImmuneRoleRow>("SELECT * FROM immune_roles WHERE guild_id = ?").all(guildId);
  return rows.map((r) => ({
    id: r.id,
    guildId: r.guild_id,
    roleId: r.role_id,
    scope: r.scope,
    respectHierarchy: !!r.respect_hierarchy,
  }));
}

export function addImmuneRole(guildId: string, roleId: string, scope: ImmunityScope): void {
  db.prepare(
    "INSERT OR IGNORE INTO immune_roles (guild_id, role_id, scope) VALUES (?, ?, ?)",
  ).run(guildId, roleId, scope);
}

export function removeImmuneRole(guildId: string, roleId: string, scope: ImmunityScope): void {
  db.prepare("DELETE FROM immune_roles WHERE guild_id = ? AND role_id = ? AND scope = ?").run(
    guildId,
    roleId,
    scope,
  );
}

export function isRoleImmune(guildId: string, roleIds: string[], scope: ImmunityScope): boolean {
  if (roleIds.length === 0) return false;
  const placeholders = roleIds.map(() => "?").join(",");
  const row = db
    .prepare(
      `SELECT 1 FROM immune_roles WHERE guild_id = ? AND role_id IN (${placeholders}) AND scope IN ('global', ?) LIMIT 1`,
    )
    .get(guildId, ...roleIds, scope);
  return !!row;
}

export interface PredefinedReason {
  id: number;
  guildId: string;
  type: PunishmentType;
  reason: string;
  alias: string | null;
}

interface PredefinedReasonRow {
  id: number;
  guild_id: string;
  type: PunishmentType;
  reason: string;
  alias: string | null;
}

export function listPredefinedReasons(guildId: string, type?: PunishmentType): PredefinedReason[] {
  const rows = type
    ? db.prepare<unknown[], PredefinedReasonRow>("SELECT * FROM predefined_reasons WHERE guild_id = ? AND type = ?").all(guildId, type)
    : db.prepare<unknown[], PredefinedReasonRow>("SELECT * FROM predefined_reasons WHERE guild_id = ?").all(guildId);
  return rows.map((r) => ({
    id: r.id,
    guildId: r.guild_id,
    type: r.type,
    reason: r.reason,
    alias: r.alias,
  }));
}

export function addPredefinedReason(
  guildId: string,
  type: PunishmentType,
  reason: string,
  alias?: string,
): void {
  db.prepare(
    "INSERT INTO predefined_reasons (guild_id, type, reason, alias) VALUES (?, ?, ?, ?)",
  ).run(guildId, type, reason, alias ?? null);
}

export function removePredefinedReason(guildId: string, id: number): void {
  db.prepare("DELETE FROM predefined_reasons WHERE guild_id = ? AND id = ?").run(guildId, id);
}

export interface Case {
  id: number;
  guildId: string;
  caseNumber: number;
  type: PunishmentType;
  userId: string;
  moderatorId: string;
  reason: string | null;
  durationMs: number | null;
  proof: string | null;
  verifiedProof: boolean;
  notes: { authorId: string; note: string; createdAt: string }[];
  active: boolean;
  closed: boolean;
  createdAt: string;
  expiresAt: string | null;
}

interface CaseRow {
  id: number;
  guild_id: string;
  case_number: number;
  type: PunishmentType;
  user_id: string;
  moderator_id: string;
  reason: string | null;
  duration_ms: number | null;
  proof: string | null;
  verified_proof: number;
  notes: string | null;
  active: number;
  closed: number;
  created_at: string;
  expires_at: string | null;
}

function rowToCase(row: CaseRow): Case {
  return {
    id: row.id,
    guildId: row.guild_id,
    caseNumber: row.case_number,
    type: row.type,
    userId: row.user_id,
    moderatorId: row.moderator_id,
    reason: row.reason,
    durationMs: row.duration_ms,
    proof: row.proof,
    verifiedProof: !!row.verified_proof,
    notes: parseJsonColumn(row.notes, []),
    active: !!row.active,
    closed: !!row.closed,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

export function createCase(input: {
  guildId: string;
  type: PunishmentType;
  userId: string;
  moderatorId: string;
  reason?: string;
  durationMs?: number;
  proof?: string;
  expiresAt?: Date;
}): Case {
  const caseNumber = nextCaseNumber(input.guildId);
  const info = db
    .prepare(
      `INSERT INTO cases (guild_id, case_number, type, user_id, moderator_id, reason, duration_ms, proof, expires_at)
       VALUES (@guildId, @caseNumber, @type, @userId, @moderatorId, @reason, @durationMs, @proof, @expiresAt)`,
    )
    .run({
      guildId: input.guildId,
      caseNumber,
      type: input.type,
      userId: input.userId,
      moderatorId: input.moderatorId,
      reason: input.reason ?? null,
      durationMs: input.durationMs ?? null,
      proof: input.proof ?? null,
      expiresAt: input.expiresAt ? input.expiresAt.toISOString() : null,
    });
  return getCaseById(input.guildId, Number(info.lastInsertRowid))!;
}

export function getCaseById(guildId: string, id: number): Case | null {
  const row = db
    .prepare<unknown[], CaseRow>("SELECT * FROM cases WHERE guild_id = ? AND id = ?")
    .get(guildId, id);
  return row ? rowToCase(row) : null;
}

export function getCaseByNumber(guildId: string, caseNumber: number): Case | null {
  const row = db
    .prepare<unknown[], CaseRow>("SELECT * FROM cases WHERE guild_id = ? AND case_number = ?")
    .get(guildId, caseNumber);
  return row ? rowToCase(row) : null;
}

export function listCases(
  guildId: string,
  filter: { userId?: string; type?: PunishmentType; activeOnly?: boolean } = {},
  limit = 25,
  offset = 0,
): Case[] {
  const clauses = ["guild_id = @guildId"];
  if (filter.userId) clauses.push("user_id = @userId");
  if (filter.type) clauses.push("type = @type");
  if (filter.activeOnly) clauses.push("active = 1");
  const rows = db
    .prepare<Record<string, unknown>, CaseRow>(
      `SELECT * FROM cases WHERE ${clauses.join(" AND ")} ORDER BY case_number DESC LIMIT @limit OFFSET @offset`,
    )
    .all({ guildId, userId: filter.userId, type: filter.type, limit, offset });
  return rows.map(rowToCase);
}

export function updateCase(
  guildId: string,
  caseNumber: number,
  patch: Partial<Pick<Case, "reason" | "proof" | "verifiedProof" | "active" | "closed">>,
): Case | null {
  const existing = getCaseByNumber(guildId, caseNumber);
  if (!existing) return null;
  const merged = { ...existing, ...patch };
  db.prepare(
    `UPDATE cases SET reason=@reason, proof=@proof, verified_proof=@verifiedProof, active=@active, closed=@closed
     WHERE guild_id=@guildId AND case_number=@caseNumber`,
  ).run({
    guildId,
    caseNumber,
    reason: merged.reason,
    proof: merged.proof,
    verifiedProof: merged.verifiedProof ? 1 : 0,
    active: merged.active ? 1 : 0,
    closed: merged.closed ? 1 : 0,
  });
  return getCaseByNumber(guildId, caseNumber);
}

export function addCaseNote(guildId: string, caseNumber: number, authorId: string, note: string): Case | null {
  const existing = getCaseByNumber(guildId, caseNumber);
  if (!existing) return null;
  const notes = [...existing.notes, { authorId, note, createdAt: new Date().toISOString() }];
  db.prepare("UPDATE cases SET notes = ? WHERE guild_id = ? AND case_number = ?").run(
    JSON.stringify(notes),
    guildId,
    caseNumber,
  );
  return getCaseByNumber(guildId, caseNumber);
}

export function deleteCase(guildId: string, caseNumber: number): boolean {
  const info = db
    .prepare("DELETE FROM cases WHERE guild_id = ? AND case_number = ?")
    .run(guildId, caseNumber);
  return info.changes > 0;
}

export function listActiveTimedCases(type: Extract<PunishmentType, "mute" | "ban">) {
  const rows = db
    .prepare<unknown[], CaseRow>(
      "SELECT * FROM cases WHERE type = ? AND active = 1 AND expires_at IS NOT NULL AND expires_at <= datetime('now')",
    )
    .all(type);
  return rows.map(rowToCase);
}

export function createReport(guildId: string, reporterId: string, targetId: string, reason: string): number {
  const info = db
    .prepare(
      "INSERT INTO user_reports (guild_id, reporter_id, target_id, reason) VALUES (?, ?, ?, ?)",
    )
    .run(guildId, reporterId, targetId, reason);
  return Number(info.lastInsertRowid);
}

export interface UserReportRow {
  id: number;
  guild_id: string;
  reporter_id: string;
  target_id: string;
  reason: string;
  status: string;
}

export function listReports(guildId: string, status?: string): UserReportRow[] {
  return status
    ? db.prepare<unknown[], UserReportRow>("SELECT * FROM user_reports WHERE guild_id = ? AND status = ? ORDER BY id DESC").all(guildId, status)
    : db.prepare<unknown[], UserReportRow>("SELECT * FROM user_reports WHERE guild_id = ? ORDER BY id DESC").all(guildId);
}

export function updateReportStatus(guildId: string, id: number, status: string): void {
  db.prepare("UPDATE user_reports SET status = ? WHERE guild_id = ? AND id = ?").run(
    status,
    guildId,
    id,
  );
}
