import "./helpers/setup";
import assert from "node:assert/strict";
import test from "node:test";
import {
  addCaseNote,
  addImmuneRole,
  addPredefinedReason,
  createCase,
  createReport,
  deleteCase,
  getCaseById,
  getCaseByNumber,
  getModSettings,
  isRoleImmune,
  listActiveTimedCases,
  listCases,
  listImmuneRoles,
  listPredefinedReasons,
  listReports,
  removeImmuneRole,
  removePredefinedReason,
  updateCase,
  updateModSettings,
  updateReportStatus,
} from "../src/database/repositories/moderation";
import {
  createAutomodRule,
  deleteAutomodRule,
  getAutomodRule,
  getJoinGuardConfig,
  listAutomodRules,
  updateAutomodRule,
  updateJoinGuardConfig,
} from "../src/database/repositories/automod";
import {
  blockUser,
  countRejectedSubmissions,
  createAppealForm,
  createSubmission,
  deleteAppealForm,
  getAppealForm,
  getSubmission,
  isUserBlocked,
  listAppealForms,
  listSubmissions,
  resolveSubmission,
  unblockUser,
  updateAppealForm,
} from "../src/database/repositories/appeals";

// ---- mod settings ----

test("getModSettings creates defaults on first access", () => {
  const s = getModSettings("m1");
  assert.equal(s.dmOnPunish, true);
  assert.equal(s.deleteCommandMessage, false);
  assert.equal(s.defaultMuteDurationMs, 3600000);
  assert.equal(s.modLogChannelId, null);
});

test("updateModSettings persists every field", () => {
  updateModSettings("m2", {
    dmOnPunish: false,
    dmOnUnpunish: false,
    deleteCommandMessage: true,
    mandatoryReason: true,
    useDiscordTimeout: false,
    allowMultipleMutes: true,
    defaultMuteDurationMs: 5000,
    modLogChannelId: "c1",
    reportChannelId: "c2",
    showModeratorInDm: false,
  });
  assert.deepEqual(getModSettings("m2"), {
    guildId: "m2",
    dmOnPunish: false,
    dmOnUnpunish: false,
    deleteCommandMessage: true,
    mandatoryReason: true,
    useDiscordTimeout: false,
    allowMultipleMutes: true,
    defaultMuteDurationMs: 5000,
    modLogChannelId: "c1",
    reportChannelId: "c2",
    showModeratorInDm: false,
  });
});

test("updateModSettings can turn flags back on", () => {
  updateModSettings("m3", { dmOnPunish: false, mandatoryReason: true });
  updateModSettings("m3", { dmOnPunish: true, mandatoryReason: false });
  const s = getModSettings("m3");
  assert.equal(s.dmOnPunish, true);
  assert.equal(s.mandatoryReason, false);
});

// ---- immune roles ----

test("immune roles can be added once, listed and removed", () => {
  addImmuneRole("i1", "r1", "global");
  addImmuneRole("i1", "r1", "global");
  const roles = listImmuneRoles("i1");
  assert.equal(roles.length, 1);
  assert.deepEqual(
    { roleId: roles[0].roleId, scope: roles[0].scope, respectHierarchy: roles[0].respectHierarchy },
    { roleId: "r1", scope: "global", respectHierarchy: true },
  );
  removeImmuneRole("i1", "r1", "global");
  assert.deepEqual(listImmuneRoles("i1"), []);
});

test("isRoleImmune is false for an empty role list", () => {
  assert.equal(isRoleImmune("i2", [], "global"), false);
});

test("isRoleImmune matches global roles for any scope and scoped roles only for their scope", () => {
  addImmuneRole("i3", "rg", "global");
  addImmuneRole("i3", "rs", "ban" as any);
  assert.equal(isRoleImmune("i3", ["x", "rg"], "warn" as any), true);
  assert.equal(isRoleImmune("i3", ["rs"], "ban" as any), true);
  assert.equal(isRoleImmune("i3", ["rs"], "warn" as any), false);
  assert.equal(isRoleImmune("i3", ["unknown"], "ban" as any), false);
});

// ---- predefined reasons ----

test("predefined reasons: add with and without alias, filter by type, remove", () => {
  addPredefinedReason("p1", "warn", "spam", "sp");
  addPredefinedReason("p1", "ban", "raid");
  const all = listPredefinedReasons("p1");
  assert.equal(all.length, 2);
  const warn = listPredefinedReasons("p1", "warn");
  assert.equal(warn.length, 1);
  assert.equal(warn[0].alias, "sp");
  assert.equal(listPredefinedReasons("p1", "ban")[0].alias, null);
  removePredefinedReason("p1", warn[0].id);
  assert.equal(listPredefinedReasons("p1").length, 1);
});

// ---- cases ----

test("createCase assigns sequential case numbers and defaults optional fields", () => {
  const a = createCase({ guildId: "c1", type: "warn", userId: "u1", moderatorId: "m1" });
  const b = createCase({ guildId: "c1", type: "warn", userId: "u1", moderatorId: "m1" });
  assert.equal(a.caseNumber, 1);
  assert.equal(b.caseNumber, 2);
  assert.equal(a.reason, null);
  assert.equal(a.durationMs, null);
  assert.equal(a.proof, null);
  assert.equal(a.expiresAt, null);
  assert.equal(a.active, true);
  assert.equal(a.closed, false);
  assert.deepEqual(a.notes, []);
});

test("createCase stores optional fields and ISO expiry", () => {
  const exp = new Date("2030-05-05T10:00:00.000Z");
  const c = createCase({
    guildId: "c2",
    type: "mute",
    userId: "u",
    moderatorId: "m",
    reason: "why",
    durationMs: 1000,
    proof: "https://p",
    expiresAt: exp,
  });
  assert.equal(c.reason, "why");
  assert.equal(c.durationMs, 1000);
  assert.equal(c.proof, "https://p");
  assert.equal(c.expiresAt, exp.toISOString());
});

test("getCaseById and getCaseByNumber return null when not found", () => {
  const c = createCase({ guildId: "c3", type: "warn", userId: "u", moderatorId: "m" });
  assert.equal(getCaseById("c3", c.id)!.caseNumber, 1);
  assert.equal(getCaseById("c3", 99999), null);
  assert.equal(getCaseByNumber("c3", 1)!.id, c.id);
  assert.equal(getCaseByNumber("c3", 50), null);
});

test("listCases filters by user, type and active flag with paging", () => {
  createCase({ guildId: "c4", type: "warn", userId: "u1", moderatorId: "m" });
  createCase({ guildId: "c4", type: "ban", userId: "u1", moderatorId: "m" });
  createCase({ guildId: "c4", type: "warn", userId: "u2", moderatorId: "m" });
  updateCase("c4", 3, { active: false });
  assert.equal(listCases("c4").length, 3);
  assert.deepEqual(listCases("c4").map((c) => c.caseNumber), [3, 2, 1]);
  assert.equal(listCases("c4", { userId: "u1" }).length, 2);
  assert.equal(listCases("c4", { type: "warn" }).length, 2);
  assert.equal(listCases("c4", { activeOnly: true }).length, 2);
  assert.deepEqual(listCases("c4", {}, 1, 1).map((c) => c.caseNumber), [2]);
});

test("updateCase returns null for an unknown case", () => {
  assert.equal(updateCase("c5", 1, { reason: "x" }), null);
});

test("updateCase patches fields and booleans", () => {
  createCase({ guildId: "c6", type: "warn", userId: "u", moderatorId: "m" });
  const updated = updateCase("c6", 1, { reason: "new", proof: "pp", verifiedProof: true, active: false, closed: true })!;
  assert.equal(updated.reason, "new");
  assert.equal(updated.proof, "pp");
  assert.equal(updated.verifiedProof, true);
  assert.equal(updated.active, false);
  assert.equal(updated.closed, true);
  const reopened = updateCase("c6", 1, { verifiedProof: false, active: true, closed: false })!;
  assert.equal(reopened.verifiedProof, false);
  assert.equal(reopened.active, true);
  assert.equal(reopened.closed, false);
});

test("addCaseNote appends notes and returns null for an unknown case", () => {
  createCase({ guildId: "c7", type: "warn", userId: "u", moderatorId: "m" });
  addCaseNote("c7", 1, "a1", "first");
  const c = addCaseNote("c7", 1, "a2", "second")!;
  assert.deepEqual(c.notes.map((n) => [n.authorId, n.note]), [["a1", "first"], ["a2", "second"]]);
  assert.ok(!Number.isNaN(Date.parse(c.notes[0].createdAt)));
  assert.equal(addCaseNote("c7", 99, "a", "n"), null);
});

test("deleteCase returns true once and false afterwards", () => {
  createCase({ guildId: "c8", type: "warn", userId: "u", moderatorId: "m" });
  assert.equal(deleteCase("c8", 1), true);
  assert.equal(deleteCase("c8", 1), false);
});

test("listActiveTimedCases returns only expired, active cases of the requested type", () => {
  const past = new Date(Date.now() - 2 * 86_400_000);
  const future = new Date(Date.now() + 3600_000);
  createCase({ guildId: "c9", type: "mute", userId: "expired", moderatorId: "m", expiresAt: past });
  createCase({ guildId: "c9", type: "mute", userId: "future", moderatorId: "m", expiresAt: future });
  createCase({ guildId: "c9", type: "mute", userId: "noexpiry", moderatorId: "m" });
  createCase({ guildId: "c9", type: "ban", userId: "ban", moderatorId: "m", expiresAt: past });
  createCase({ guildId: "c9", type: "mute", userId: "inactive", moderatorId: "m", expiresAt: past });
  updateCase("c9", 5, { active: false });
  const users = listActiveTimedCases("mute").filter((c) => c.guildId === "c9").map((c) => c.userId);
  assert.deepEqual(users, ["expired"]);
  assert.deepEqual(listActiveTimedCases("ban").filter((c) => c.guildId === "c9").map((c) => c.userId), ["ban"]);
});

// ---- reports ----

test("reports can be created, listed (optionally by status) and updated", () => {
  const id = createReport("rp1", "rep", "tgt", "bad");
  createReport("rp1", "rep2", "tgt", "worse");
  assert.equal(listReports("rp1").length, 2);
  assert.equal(listReports("rp1", "pending").length, 2);
  updateReportStatus("rp1", id, "resolved");
  const resolved = listReports("rp1", "resolved") as any[];
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].id, id);
  assert.equal(listReports("rp1", "pending").length, 1);
});

// ---- automod ----

const rule = (guildId: string, over: Record<string, unknown> = {}) => ({
  guildId,
  name: "r",
  type: "spam" as any,
  enabled: true,
  config: { max: 5 },
  actions: ["delete"] as any,
  includeRoles: ["a"],
  excludeRoles: ["b"],
  includeChannels: ["c"],
  excludeChannels: ["d"],
  ...over,
});

test("createAutomodRule stores and returns every field", () => {
  const created = createAutomodRule(rule("a1"));
  assert.deepEqual({ ...created, id: 0 }, { ...rule("a1"), id: 0 });
  assert.deepEqual(getAutomodRule("a1", created.id), created);
});

test("getAutomodRule returns null for an unknown rule", () => {
  assert.equal(getAutomodRule("a2", 12345), null);
});

test("listAutomodRules can restrict to enabled rules", () => {
  createAutomodRule(rule("a3", { name: "on" }));
  createAutomodRule(rule("a3", { name: "off", enabled: false }));
  assert.equal(listAutomodRules("a3").length, 2);
  assert.deepEqual(listAutomodRules("a3", true).map((r) => r.name), ["on"]);
});

test("updateAutomodRule merges a patch and handles enabled toggling", () => {
  const created = createAutomodRule(rule("a4"));
  const off = updateAutomodRule("a4", created.id, { enabled: false, name: "renamed", config: { max: 9 } })!;
  assert.equal(off.enabled, false);
  assert.equal(off.name, "renamed");
  assert.deepEqual(off.config, { max: 9 });
  assert.deepEqual(off.includeRoles, ["a"]);
  assert.equal(updateAutomodRule("a4", created.id, { enabled: true })!.enabled, true);
});

test("updateAutomodRule returns null for an unknown rule", () => {
  assert.equal(updateAutomodRule("a5", 777, { name: "x" }), null);
});

test("deleteAutomodRule returns true once and false afterwards", () => {
  const created = createAutomodRule(rule("a6"));
  assert.equal(deleteAutomodRule("a6", created.id), true);
  assert.equal(deleteAutomodRule("a6", created.id), false);
});

test("getJoinGuardConfig creates defaults", () => {
  assert.deepEqual(getJoinGuardConfig("jg1"), {
    guildId: "jg1",
    enabled: false,
    minAccountAgeHours: 24,
    blockDefaultAvatar: false,
    blockGeneratedName: false,
    flaggedNamePatterns: [],
    blockUnverifiedBots: true,
    action: "kick",
    logChannelId: null,
  });
});

test("updateJoinGuardConfig persists all fields", () => {
  const patch = {
    enabled: true,
    minAccountAgeHours: 48,
    blockDefaultAvatar: true,
    blockGeneratedName: true,
    flaggedNamePatterns: ["^bot\\d+"],
    blockUnverifiedBots: false,
    action: "ban" as const,
    logChannelId: "lc",
  };
  const returned = updateJoinGuardConfig("jg2", patch);
  assert.deepEqual(returned, { guildId: "jg2", ...patch });
  assert.deepEqual(getJoinGuardConfig("jg2"), { guildId: "jg2", ...patch });
});

test("updateJoinGuardConfig can switch flags back to their opposite", () => {
  updateJoinGuardConfig("jg3", { enabled: true, blockDefaultAvatar: true, blockGeneratedName: true, blockUnverifiedBots: false });
  updateJoinGuardConfig("jg3", { enabled: false, blockDefaultAvatar: false, blockGeneratedName: false, blockUnverifiedBots: true });
  const cfg = getJoinGuardConfig("jg3");
  assert.equal(cfg.enabled, false);
  assert.equal(cfg.blockDefaultAvatar, false);
  assert.equal(cfg.blockGeneratedName, false);
  assert.equal(cfg.blockUnverifiedBots, true);
});

// ---- appeals ----

const form = (guildId: string, over: Record<string, unknown> = {}) => ({
  guildId,
  name: "Appeal",
  description: "desc",
  iconUrl: "https://i",
  requiresPunishment: true,
  blockAfterRejectCount: 3,
  channelId: "ch",
  createThread: true,
  sections: [{ id: "s1", type: "text" as const, label: "Why", required: true }],
  published: true,
  ...over,
});

test("createAppealForm stores and returns every field", () => {
  const f = createAppealForm(form("ap1"));
  assert.deepEqual({ ...f, id: 0 }, { ...form("ap1"), id: 0 });
  assert.deepEqual(getAppealForm(f.id), f);
});

test("getAppealForm returns null for an unknown form", () => {
  assert.equal(getAppealForm(98765), null);
});

test("listAppealForms can restrict to published forms", () => {
  createAppealForm(form("ap2", { name: "pub" }));
  createAppealForm(form("ap2", { name: "draft", published: false, requiresPunishment: false, createThread: false }));
  assert.equal(listAppealForms("ap2").length, 2);
  assert.deepEqual(listAppealForms("ap2", true).map((f) => f.name), ["pub"]);
  assert.equal(listAppealForms("ap2")[1].requiresPunishment, false);
  assert.equal(listAppealForms("ap2")[1].createThread, false);
});

test("updateAppealForm merges a patch and returns null for an unknown form", () => {
  const f = createAppealForm(form("ap3"));
  const out = updateAppealForm(f.id, { name: "New", published: false, requiresPunishment: false, createThread: false })!;
  assert.equal(out.name, "New");
  assert.equal(out.published, false);
  assert.equal(out.requiresPunishment, false);
  assert.equal(out.createThread, false);
  assert.equal(out.description, "desc");
  assert.equal(updateAppealForm(424242, { name: "x" }), null);
  assert.equal(updateAppealForm(f.id, { createThread: true })!.createThread, true);
});

test("deleteAppealForm returns true once and false afterwards", () => {
  const f = createAppealForm(form("ap4"));
  assert.equal(deleteAppealForm(f.id), true);
  assert.equal(deleteAppealForm(f.id), false);
});

test("createSubmission stores answers with a pending status and null case by default", () => {
  const f = createAppealForm(form("ap5"));
  const s = createSubmission({ formId: f.id, guildId: "ap5", userId: "u", answers: { s1: "hello" } });
  assert.equal(s.status, "pending");
  assert.equal(s.caseId, null);
  assert.deepEqual(s.answers, { s1: "hello" });
  assert.equal(s.resolvedAt, null);
});

test("createSubmission keeps a provided case id", () => {
  const f = createAppealForm(form("ap6"));
  const s = createSubmission({ formId: f.id, guildId: "ap6", userId: "u", caseId: 9, answers: {} });
  assert.equal(s.caseId, 9);
  assert.equal(getSubmission(s.id)!.caseId, 9);
});

test("getSubmission returns null for an unknown id", () => {
  assert.equal(getSubmission(55555), null);
});

test("listSubmissions filters by status and orders newest first", () => {
  const f = createAppealForm(form("ap7"));
  const s1 = createSubmission({ formId: f.id, guildId: "ap7", userId: "u1", answers: {} });
  const s2 = createSubmission({ formId: f.id, guildId: "ap7", userId: "u2", answers: {} });
  resolveSubmission(s1.id, "accepted", "mod");
  assert.deepEqual(listSubmissions("ap7").map((s) => s.id), [s2.id, s1.id]);
  assert.deepEqual(listSubmissions("ap7", "accepted").map((s) => s.id), [s1.id]);
  assert.deepEqual(listSubmissions("ap7", "pending").map((s) => s.id), [s2.id]);
});

test("resolveSubmission records resolver, reason and timestamp", () => {
  const f = createAppealForm(form("ap8"));
  const s = createSubmission({ formId: f.id, guildId: "ap8", userId: "u", answers: {} });
  const withReason = resolveSubmission(s.id, "rejected", "mod1", "nope")!;
  assert.equal(withReason.status, "rejected");
  assert.equal(withReason.resolvedBy, "mod1");
  assert.equal(withReason.resolvedReason, "nope");
  assert.ok(withReason.resolvedAt);
  const noReason = resolveSubmission(s.id, "accepted", "mod2")!;
  assert.equal(noReason.resolvedReason, null);
});

test("countRejectedSubmissions counts only rejected submissions of that user and guild", () => {
  const f = createAppealForm(form("ap9"));
  const a = createSubmission({ formId: f.id, guildId: "ap9", userId: "u", answers: {} });
  const b = createSubmission({ formId: f.id, guildId: "ap9", userId: "u", answers: {} });
  const c = createSubmission({ formId: f.id, guildId: "ap9", userId: "u", answers: {} });
  resolveSubmission(a.id, "rejected", "m");
  resolveSubmission(b.id, "rejected", "m");
  resolveSubmission(c.id, "accepted", "m");
  assert.equal(countRejectedSubmissions("ap9", "u"), 2);
  assert.equal(countRejectedSubmissions("ap9", "other"), 0);
});

test("blockUser/unblockUser toggle isUserBlocked and blocking again updates the reason", () => {
  assert.equal(isUserBlocked("ab1", "u"), false);
  blockUser("ab1", "u");
  assert.equal(isUserBlocked("ab1", "u"), true);
  blockUser("ab1", "u", "spam");
  assert.equal(isUserBlocked("ab1", "u"), true);
  unblockUser("ab1", "u");
  assert.equal(isUserBlocked("ab1", "u"), false);
});
