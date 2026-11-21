import { db, parseJsonColumn } from "@database/db";
import { AppealStatus } from "@shared/constants";

export type AppealSectionType = "text" | "short_paragraph" | "long_paragraph" | "checkbox";

export interface AppealSection {
  id: string;
  type: AppealSectionType;
  label: string;
  required: boolean;
}

export interface AppealForm {
  id: number;
  guildId: string;
  name: string;
  description: string | null;
  iconUrl: string | null;
  requiresPunishment: boolean;
  blockAfterRejectCount: number;
  channelId: string | null;
  createThread: boolean;
  sections: AppealSection[];
  published: boolean;
}

interface AppealFormRow {
  id: number;
  guild_id: string;
  name: string;
  description: string | null;
  icon_url: string | null;
  requires_punishment: number;
  block_after_reject_count: number;
  channel_id: string | null;
  create_thread: number;
  sections: string | null;
  published: number;
}

function rowToForm(row: AppealFormRow): AppealForm {
  return {
    id: row.id,
    guildId: row.guild_id,
    name: row.name,
    description: row.description,
    iconUrl: row.icon_url,
    requiresPunishment: !!row.requires_punishment,
    blockAfterRejectCount: row.block_after_reject_count,
    channelId: row.channel_id,
    createThread: !!row.create_thread,
    sections: parseJsonColumn(row.sections, []),
    published: !!row.published,
  };
}

export function listAppealForms(guildId: string, publishedOnly = false): AppealForm[] {
  const rows = publishedOnly
    ? db.prepare<unknown[], AppealFormRow>("SELECT * FROM appeal_forms WHERE guild_id = ? AND published = 1").all(guildId)
    : db.prepare<unknown[], AppealFormRow>("SELECT * FROM appeal_forms WHERE guild_id = ?").all(guildId);
  return rows.map(rowToForm);
}

export function getAppealForm(id: number): AppealForm | null {
  const row = db.prepare<unknown[], AppealFormRow>("SELECT * FROM appeal_forms WHERE id = ?").get(id);
  return row ? rowToForm(row) : null;
}

export function createAppealForm(input: Omit<AppealForm, "id">): AppealForm {
  const info = db
    .prepare(
      `INSERT INTO appeal_forms (guild_id, name, description, icon_url, requires_punishment, block_after_reject_count, channel_id, create_thread, sections, published)
       VALUES (@guildId, @name, @description, @iconUrl, @requiresPunishment, @blockAfterRejectCount, @channelId, @createThread, @sections, @published)`,
    )
    .run({
      guildId: input.guildId,
      name: input.name,
      description: input.description,
      iconUrl: input.iconUrl,
      requiresPunishment: input.requiresPunishment ? 1 : 0,
      blockAfterRejectCount: input.blockAfterRejectCount,
      channelId: input.channelId,
      createThread: input.createThread ? 1 : 0,
      sections: JSON.stringify(input.sections),
      published: input.published ? 1 : 0,
    });
  return getAppealForm(Number(info.lastInsertRowid))!;
}

export function updateAppealForm(id: number, patch: Partial<Omit<AppealForm, "id" | "guildId">>): AppealForm | null {
  const existing = getAppealForm(id);
  if (!existing) return null;
  const merged = { ...existing, ...patch };
  db.prepare(
    `UPDATE appeal_forms SET name=@name, description=@description, icon_url=@iconUrl, requires_punishment=@requiresPunishment,
     block_after_reject_count=@blockAfterRejectCount, channel_id=@channelId, create_thread=@createThread,
     sections=@sections, published=@published WHERE id=@id`,
  ).run({
    id,
    name: merged.name,
    description: merged.description,
    iconUrl: merged.iconUrl,
    requiresPunishment: merged.requiresPunishment ? 1 : 0,
    blockAfterRejectCount: merged.blockAfterRejectCount,
    channelId: merged.channelId,
    createThread: merged.createThread ? 1 : 0,
    sections: JSON.stringify(merged.sections),
    published: merged.published ? 1 : 0,
  });
  return getAppealForm(id);
}

export function deleteAppealForm(id: number): boolean {
  return db.prepare("DELETE FROM appeal_forms WHERE id = ?").run(id).changes > 0;
}

export interface AppealSubmission {
  id: number;
  formId: number;
  guildId: string;
  userId: string;
  caseId: number | null;
  answers: Record<string, string>;
  status: AppealStatus;
  resolvedBy: string | null;
  resolvedReason: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

interface AppealSubmissionRow {
  id: number;
  form_id: number;
  guild_id: string;
  user_id: string;
  case_id: number | null;
  answers: string | null;
  status: AppealStatus;
  resolved_by: string | null;
  resolved_reason: string | null;
  created_at: string;
  resolved_at: string | null;
}

function rowToSubmission(row: AppealSubmissionRow): AppealSubmission {
  return {
    id: row.id,
    formId: row.form_id,
    guildId: row.guild_id,
    userId: row.user_id,
    caseId: row.case_id,
    answers: parseJsonColumn(row.answers, {}),
    status: row.status,
    resolvedBy: row.resolved_by,
    resolvedReason: row.resolved_reason,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  };
}

export function createSubmission(input: {
  formId: number;
  guildId: string;
  userId: string;
  caseId?: number;
  answers: Record<string, string>;
}): AppealSubmission {
  const info = db
    .prepare(
      "INSERT INTO appeal_submissions (form_id, guild_id, user_id, case_id, answers) VALUES (?, ?, ?, ?, ?)",
    )
    .run(input.formId, input.guildId, input.userId, input.caseId ?? null, JSON.stringify(input.answers));
  return rowToSubmission(
    db.prepare<unknown[], AppealSubmissionRow>("SELECT * FROM appeal_submissions WHERE id = ?").get(Number(info.lastInsertRowid))!,
  );
}

export function listSubmissions(guildId: string, status?: AppealStatus): AppealSubmission[] {
  const rows = status
    ? db.prepare<unknown[], AppealSubmissionRow>("SELECT * FROM appeal_submissions WHERE guild_id = ? AND status = ? ORDER BY id DESC").all(guildId, status)
    : db.prepare<unknown[], AppealSubmissionRow>("SELECT * FROM appeal_submissions WHERE guild_id = ? ORDER BY id DESC").all(guildId);
  return rows.map(rowToSubmission);
}

export function getSubmission(id: number): AppealSubmission | null {
  const row = db.prepare<unknown[], AppealSubmissionRow>("SELECT * FROM appeal_submissions WHERE id = ?").get(id);
  return row ? rowToSubmission(row) : null;
}

export function resolveSubmission(
  id: number,
  status: Extract<AppealStatus, "accepted" | "rejected">,
  resolvedBy: string,
  reason?: string,
): AppealSubmission | null {
  db.prepare(
    "UPDATE appeal_submissions SET status=?, resolved_by=?, resolved_reason=?, resolved_at=datetime('now') WHERE id=?",
  ).run(status, resolvedBy, reason ?? null, id);
  return getSubmission(id);
}

export function countRejectedSubmissions(guildId: string, userId: string): number {
  const row = db
    .prepare(
      "SELECT COUNT(*) as count FROM appeal_submissions WHERE guild_id = ? AND user_id = ? AND status = 'rejected'",
    )
    .get(guildId, userId) as { count: number };
  return row.count;
}

export function isUserBlocked(guildId: string, userId: string): boolean {
  return !!db.prepare("SELECT 1 FROM appeal_blocks WHERE guild_id = ? AND user_id = ?").get(guildId, userId);
}

export function blockUser(guildId: string, userId: string, reason?: string): void {
  db.prepare(
    "INSERT INTO appeal_blocks (guild_id, user_id, reason) VALUES (?, ?, ?) ON CONFLICT(guild_id, user_id) DO UPDATE SET reason=excluded.reason",
  ).run(guildId, userId, reason ?? null);
}

export function unblockUser(guildId: string, userId: string): void {
  db.prepare("DELETE FROM appeal_blocks WHERE guild_id = ? AND user_id = ?").run(guildId, userId);
}
