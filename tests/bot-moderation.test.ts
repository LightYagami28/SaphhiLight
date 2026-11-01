import "./helpers/setup";
import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { Collection } from "discord.js";
import { scanMessage } from "../src/bot/modules/automod/engine";
import {
  banMember,
  kickMember,
  muteMember,
  processExpiredPunishments,
  unbanMember,
  unmuteMember,
  unwarnCase,
  warnMember,
} from "../src/bot/modules/moderation/caseManager";
import { createAutomodRule } from "../src/database/repositories/automod";
import { addImmuneRole, createCase, getCaseByNumber, listCases, updateModSettings } from "../src/database/repositories/moderation";
import { env } from "../src/shared/env";
import { addChannel, makeChannel, makeGuild, makeMember, makeMessage, makeRole, makeUser, setMe, snow, spy, each } from "./helpers/botFakes";

const undici: any = require("undici");

// ---------- shared world ----------

function world(over: any = {}) {
  const guild = makeGuild({ id: snow(), ownerId: "owner-id", name: "Acme", ...over.guild });
  const me = setMe(guild, makeMember({ guild, id: "bot-user", roles: [makeRole({ id: snow(), position: 50, guildId: guild.id })] }));
  const modMember = makeMember({ guild, id: "mod-1", roles: [makeRole({ id: snow(), position: 10, guildId: guild.id })] });
  const target = makeMember({ guild, id: "target-1", roles: [makeRole({ id: snow(), position: 1, guildId: guild.id })], ...over.target });
  return { guild, me, modMember, mod: modMember.user, target, targetUser: target.user };
}

const dmText = (member: any, i = 0): string => member.user.send.mock.calls[i].arguments[0].embeds[0].data.description;

// ---------- caseManager: warn ----------

test("warnMember records a case and DMs the member with the reason, case number and moderator", async () => {
  const w = world();
  const res = await warnMember(w.guild, w.targetUser, w.mod, "spamming");
  assert.equal(res.ok, true);
  assert.equal(res.case?.type, "warn");
  assert.equal(res.case?.reason, "spamming");
  assert.equal(dmText(w.target), `You have been **warned** in **Acme**.\n**Reason:** spamming\n**Case:** #1\n**Moderator:** ${w.mod.tag}`);
});

test("warnMember falls back to a default reason line and can hide the moderator or skip the DM", async () => {
  const w = world();
  updateModSettings(w.guild.id, { showModeratorInDm: false });
  await warnMember(w.guild, w.targetUser, w.mod);
  assert.equal(dmText(w.target), "You have been **warned** in **Acme**.\n**Reason:** No reason provided\n**Case:** #1");
  updateModSettings(w.guild.id, { dmOnPunish: false });
  const res = await warnMember(w.guild, w.targetUser, w.mod, "again");
  assert.equal(res.case?.caseNumber, 2);
  assert.equal(w.target.user.send.mock.callCount(), 1);
});

test("warnMember keeps the case when the DM cannot be delivered", async () => {
  const w = world({ target: { user: makeUser({ id: "target-1", send: async () => { throw new Error("closed"); } }) } });
  const res = await warnMember(w.guild, w.targetUser, w.mod, "x");
  assert.equal(res.ok, true);
});

test("warnMember can warn users that already left the server", async () => {
  const w = world();
  const ghost = makeUser({ id: "ghost" });
  const res = await warnMember(w.guild, ghost, w.mod, "from before");
  assert.equal(res.ok, true);
  assert.equal(res.case?.userId, "ghost");
});

test("warnMember enforces the moderator hierarchy", async () => {
  const w = world();
  const lowMod = makeMember({ guild: w.guild, id: "low", roles: [makeRole({ id: snow(), position: 1 })] });
  assert.equal((await warnMember(w.guild, w.targetUser, lowMod.user, "x")).error, "You cannot moderate a member with an equal or higher role.");
  assert.equal((await warnMember(w.guild, w.targetUser, w.targetUser, "x")).error, "You cannot moderate yourself.");
  const outsider = makeUser({ id: "outsider" });
  assert.equal((await warnMember(w.guild, w.targetUser, outsider, "x")).error, "You must be a member of this server to do that.");
  w.guild.ownerId = w.target.id;
  assert.equal((await warnMember(w.guild, w.targetUser, w.mod, "x")).error, "You cannot moderate the server owner.");
  assert.equal(listCases(w.guild.id, {}, 10).length, 0);
});

test("warnMember lets the server owner moderate everyone", async () => {
  const w = world();
  w.guild.ownerId = w.mod.id;
  assert.equal((await warnMember(w.guild, w.targetUser, w.mod, "x")).ok, true);
});

test("warnMember uses the fetched bot member when it is not cached", async () => {
  const w = world();
  w.guild.members.me = undefined;
  w.guild.members.fetchedMe = w.me;
  assert.equal((await warnMember(w.guild, w.targetUser, w.me.user, "auto")).ok, true);
  w.guild.members.fetchedMe = undefined;
  assert.equal((await warnMember(w.guild, w.targetUser, w.mod, "x")).ok, true);
});

test("warnMember refuses immune members and missing reasons", async () => {
  const w = world();
  const immuneRole = [...w.target.roles.cache.keys()][0];
  addImmuneRole(w.guild.id, immuneRole, "warn");
  assert.equal((await warnMember(w.guild, w.targetUser, w.mod, "x")).error, "This member is immune to warnings.");
  const w2 = world();
  updateModSettings(w2.guild.id, { mandatoryReason: true });
  assert.equal((await warnMember(w2.guild, w2.targetUser, w2.mod)).error, "A reason is required for this punishment.");
  assert.equal((await warnMember(w2.guild, w2.targetUser, w2.mod, "given")).ok, true);
});

// ---------- caseManager: mute / unmute ----------

test("muteMember times the member out, records the case and DMs the duration", async () => {
  const w = world();
  const res = await muteMember(w.guild, w.targetUser, w.mod, 3_600_000, "calm down");
  assert.equal(res.ok, true);
  assert.deepEqual(w.target.timeout.mock.calls[0].arguments, [3_600_000, "calm down"]);
  assert.equal(res.case?.durationMs, 3_600_000);
  assert.ok(res.case?.expiresAt);
  assert.match(dmText(w.target), /\*\*muted\*\*[\s\S]*\*\*Duration:\*\* 1h/);
});

test("muteMember caps the Discord timeout at 28 days and accepts a missing reason", async () => {
  const w = world();
  updateModSettings(w.guild.id, { dmOnPunish: false });
  const month = 40 * 24 * 3_600_000;
  const res = await muteMember(w.guild, w.targetUser, w.mod, month);
  assert.deepEqual(w.target.timeout.mock.calls[0].arguments, [28 * 24 * 3_600_000, undefined]);
  assert.equal(res.case?.durationMs, month);
  assert.equal(w.target.user.send.mock.callCount(), 0);
});

test("muteMember refuses unknown, outranking, immune, unreasoned and unmoderatable targets", async () => {
  const w = world();
  assert.equal((await muteMember(w.guild, makeUser({ id: "nobody" }), w.mod, 1000, "x")).error, "That user is not a member of this server.");
  assert.equal((await muteMember(w.guild, w.targetUser, w.targetUser, 1000, "x")).error, "You cannot moderate yourself.");
  addImmuneRole(w.guild.id, [...w.target.roles.cache.keys()][0], "mute");
  assert.equal((await muteMember(w.guild, w.targetUser, w.mod, 1000, "x")).error, "This member is immune to mutes.");

  const w2 = world();
  updateModSettings(w2.guild.id, { mandatoryReason: true });
  assert.equal((await muteMember(w2.guild, w2.targetUser, w2.mod, 1000)).error, "A reason is required for this punishment.");

  const w3 = world({ target: { moderatable: false } });
  assert.match((await muteMember(w3.guild, w3.targetUser, w3.mod, 1000, "x")).error!, /role hierarchy/);
  assert.equal(w3.target.timeout.mock.callCount(), 0);
});

test("unmuteMember lifts the timeout, closes the active mute and DMs the member", async () => {
  const w = world({ target: { timedOut: true } });
  const muted = createCase({ guildId: w.guild.id, type: "mute", userId: w.target.id, moderatorId: w.mod.id, durationMs: 1000 });
  const res = await unmuteMember(w.guild, w.targetUser, w.mod, "served");
  assert.equal(res.ok, true);
  assert.equal(res.case?.caseNumber, muted.caseNumber);
  assert.deepEqual(w.target.timeout.mock.calls[0].arguments, [null, "served"]);
  assert.equal(getCaseByNumber(w.guild.id, muted.caseNumber)?.active, false);
  assert.equal(dmText(w.target), "✅ You have been unmuted in **Acme**.\nReason: served");
});

test("unmuteMember copes with members that are not timed out, absent, without reason or DM", async () => {
  const w = world({ target: { timedOut: true } });
  updateModSettings(w.guild.id, { dmOnUnpunish: false });
  const res = await unmuteMember(w.guild, w.targetUser, w.mod);
  assert.equal(res.case, undefined);
  assert.deepEqual(w.target.timeout.mock.calls[0].arguments, [null, "Unmuted"]);
  assert.equal(w.target.user.send.mock.callCount(), 0);

  const w2 = world();
  assert.equal((await unmuteMember(w2.guild, w2.targetUser, w2.mod)).ok, true);
  assert.equal(w2.target.timeout.mock.callCount(), 0);
  assert.equal(dmText(w2.target), "✅ You have been unmuted in **Acme**.");

  const w3 = world({ target: { timedOut: true, timeout: async () => { throw new Error("gone"); } } });
  assert.equal((await unmuteMember(w3.guild, w3.targetUser, w3.mod)).ok, true);
  assert.equal((await unmuteMember(w3.guild, makeUser({ id: "left" }), w3.mod)).ok, true);
  assert.equal((await unmuteMember(w3.guild, w3.targetUser, w3.targetUser)).error, "You cannot moderate yourself.");
});

// ---------- caseManager: kick ----------

test("kickMember DMs first, then kicks, when DMs are enabled", async () => {
  const w = world();
  const order: string[] = [];
  w.target.user.send = spy(async () => void order.push("dm"));
  w.target.kick = spy(async () => void order.push("kick"));
  const res = await kickMember(w.guild, w.targetUser, w.mod, "rude");
  assert.equal(res.ok, true);
  assert.deepEqual(order, ["dm", "kick"]);
  assert.deepEqual(w.target.kick.mock.calls[0].arguments, ["rude"]);
  assert.equal(res.case?.type, "kick");
  await kickMember(w.guild, w.targetUser, w.mod);
  assert.deepEqual(w.target.kick.mock.calls[1].arguments, [undefined]);
});

test("kickMember kicks without DM and records the case afterwards", async () => {
  const w = world();
  updateModSettings(w.guild.id, { dmOnPunish: false });
  const res = await kickMember(w.guild, w.targetUser, w.mod);
  assert.deepEqual(w.target.kick.mock.calls[0].arguments, [undefined]);
  assert.equal(w.target.user.send.mock.callCount(), 0);
  assert.equal(res.case?.caseNumber, 1);
});

test("kickMember refuses unknown, outranking, immune, unkickable and unreasoned cases", async () => {
  const w = world();
  assert.equal((await kickMember(w.guild, makeUser({ id: "nobody" }), w.mod, "x")).error, "That user is not a member of this server.");
  assert.equal((await kickMember(w.guild, w.targetUser, w.targetUser, "x")).error, "You cannot moderate yourself.");
  addImmuneRole(w.guild.id, [...w.target.roles.cache.keys()][0], "kick");
  assert.equal((await kickMember(w.guild, w.targetUser, w.mod, "x")).error, "This member is immune to kicks.");
  const w2 = world({ target: { kickable: false } });
  assert.match((await kickMember(w2.guild, w2.targetUser, w2.mod, "x")).error!, /role hierarchy/);
  const w3 = world();
  updateModSettings(w3.guild.id, { mandatoryReason: true });
  assert.equal((await kickMember(w3.guild, w3.targetUser, w3.mod)).error, "A reason is required for this punishment.");
  assert.equal(w3.target.kick.mock.callCount(), 0);
});

// ---------- caseManager: ban / unban ----------

test("banMember records the case, DMs and bans with the delete window", async () => {
  const w = world();
  const res = await banMember(w.guild, w.targetUser, w.mod, "raid", 86_400_000, 3600);
  assert.equal(res.ok, true);
  assert.deepEqual(w.guild.members.ban.mock.calls[0].arguments, [w.target.id, { reason: "raid", deleteMessageSeconds: 3600 }]);
  assert.equal(res.case?.durationMs, 86_400_000);
  assert.ok(res.case?.expiresAt);
  assert.match(dmText(w.target), /\*\*banned from\*\*[\s\S]*\*\*Duration:\*\* 1d/);
});

test("banMember handles permanent bans, DM off and users that are not members", async () => {
  const w = world();
  updateModSettings(w.guild.id, { dmOnPunish: false });
  const res = await banMember(w.guild, w.targetUser, w.mod);
  assert.equal(res.case?.expiresAt, null);
  assert.deepEqual(w.guild.members.ban.mock.calls[0].arguments, [w.target.id, { reason: undefined, deleteMessageSeconds: 0 }]);
  assert.equal(w.target.user.send.mock.callCount(), 0);
  const ghost = makeUser({ id: "ghost-ban" });
  assert.equal((await banMember(w.guild, ghost, w.mod, "hackban")).ok, true);
  assert.equal(w.guild.members.ban.mock.callCount(), 2);
});

test("banMember refuses outranking, immune, unbannable and unreasoned cases", async () => {
  const w = world();
  assert.equal((await banMember(w.guild, w.targetUser, w.targetUser, "x")).error, "You cannot moderate yourself.");
  addImmuneRole(w.guild.id, [...w.target.roles.cache.keys()][0], "ban");
  assert.equal((await banMember(w.guild, w.targetUser, w.mod, "x")).error, "This member is immune to bans.");
  const w2 = world({ target: { bannable: false } });
  assert.match((await banMember(w2.guild, w2.targetUser, w2.mod, "x")).error!, /role hierarchy/);
  const w3 = world();
  updateModSettings(w3.guild.id, { mandatoryReason: true });
  assert.equal((await banMember(w3.guild, w3.targetUser, w3.mod)).error, "A reason is required for this punishment.");
  assert.equal(w3.guild.members.ban.mock.callCount(), 0);
});

test("unbanMember unbans, closes the active ban case and refuses users that are not banned", async () => {
  const w = world();
  assert.equal((await unbanMember(w.guild, "free-user", w.mod)).error, "That user is not banned.");
  w.guild.banned.add("banned-user");
  const ban = createCase({ guildId: w.guild.id, type: "ban", userId: "banned-user", moderatorId: w.mod.id });
  const res = await unbanMember(w.guild, "banned-user", w.mod, "appeal accepted");
  assert.equal(res.ok, true);
  assert.deepEqual(w.guild.members.unban.mock.calls[0].arguments, ["banned-user", "appeal accepted"]);
  assert.equal(res.case?.caseNumber, ban.caseNumber);
  assert.equal(getCaseByNumber(w.guild.id, ban.caseNumber)?.active, false);

  w.guild.banned.add("other");
  const none = await unbanMember(w.guild, "other", w.mod);
  assert.equal(none.case, undefined);
  assert.deepEqual(w.guild.members.unban.mock.calls[1].arguments, ["other", undefined]);
});

// ---------- caseManager: unwarn / expiry ----------

test("unwarnCase deactivates warn cases only", () => {
  const w = world();
  const warn = createCase({ guildId: w.guild.id, type: "warn", userId: "u", moderatorId: "m" });
  const kick = createCase({ guildId: w.guild.id, type: "kick", userId: "u", moderatorId: "m" });
  assert.equal(unwarnCase(w.guild, 99).error, "No matching warn case found.");
  assert.equal(unwarnCase(w.guild, kick.caseNumber).error, "No matching warn case found.");
  const res = unwarnCase(w.guild, warn.caseNumber);
  assert.equal(res.ok, true);
  assert.equal(res.case?.active, false);
});

test("processExpiredPunishments lifts only this guild's expired temporary bans", async () => {
  const w = world();
  const other = world();
  const past = new Date(Date.now() - 3 * 24 * 3_600_000);
  const future = new Date(Date.now() + 3 * 24 * 3_600_000);
  const expired = createCase({ guildId: w.guild.id, type: "ban", userId: "tmp-1", moderatorId: "m", expiresAt: past });
  const running = createCase({ guildId: w.guild.id, type: "ban", userId: "tmp-2", moderatorId: "m", expiresAt: future });
  const foreign = createCase({ guildId: other.guild.id, type: "ban", userId: "tmp-3", moderatorId: "m", expiresAt: past });
  await processExpiredPunishments(w.guild);
  assert.deepEqual(w.guild.members.unban.mock.calls.map((c: any) => c.arguments), [["tmp-1", "Temporary ban expired"]]);
  assert.equal(getCaseByNumber(w.guild.id, expired.caseNumber)?.active, false);
  assert.equal(getCaseByNumber(w.guild.id, running.caseNumber)?.active, true);
  assert.equal(getCaseByNumber(other.guild.id, foreign.caseNumber)?.active, true);
});

test("processExpiredPunishments still closes the case when Discord refuses the unban", async () => {
  const w = world();
  w.guild.members.unban = spy(async () => {
    throw new Error("Unknown Ban");
  });
  const expired = createCase({ guildId: w.guild.id, type: "ban", userId: "tmp-9", moderatorId: "m", expiresAt: new Date(Date.now() - 3 * 24 * 3_600_000) });
  await processExpiredPunishments(w.guild);
  assert.equal(getCaseByNumber(w.guild.id, expired.caseNumber)?.active, false);
});

// ---------- automod engine ----------

let authorSeq = 0;
function chat(over: any = {}) {
  const w = world({ guild: over.guild });
  const author = makeMember({ guild: w.guild, id: `chatter-${++authorSeq}`, roles: over.roles ?? [] });
  const channel = addChannel(w.guild, makeChannel({ guildId: w.guild.id }));
  const message = makeMessage({ guild: w.guild, channel, member: author, author: author.user, content: over.content ?? "hello" });
  if (over.noMember) message.member = undefined;
  return { ...w, author, channel, message, say: (content: string, extra: any = {}) => Object.assign(message, { content }, extra) };
}

function rule(guildId: string, type: string, config: any, actions: string[] = ["delete"], over: any = {}) {
  return createAutomodRule({ guildId, name: over.name ?? `rule-${type}`, type: type as any, enabled: over.enabled ?? true, config, actions: actions as any, includeRoles: [], excludeRoles: [], includeChannels: [], excludeChannels: [], ...over });
}

const deleted = (c: any): boolean => c.message.delete.mock.callCount() > 0;

test("scanMessage ignores bots and globally immune roles", async () => {
  const c = chat({ roles: ["immune"], content: "bad" });
  rule(c.guild.id, "keyword", { words: ["bad"] });
  addImmuneRole(c.guild.id, "immune", "global");
  await scanMessage(c.message);
  const bot = chat({ content: "bad" });
  rule(bot.guild.id, "keyword", { words: ["bad"] });
  bot.message.author = makeUser({ bot: true });
  await scanMessage(bot.message);
  assert.equal(deleted(c) || deleted(bot), false);
});

test("scanMessage keyword rules match plain words case-insensitively and regexes when asked", async () => {
  const plain = chat({ content: "This is BADword" });
  rule(plain.guild.id, "keyword", { words: ["badword"] });
  await scanMessage(plain.message);
  assert.equal(deleted(plain), true);

  const re = chat({ content: "abc123" });
  rule(re.guild.id, "keyword", { words: ["^abc\\d+$"], regex: true });
  await scanMessage(re.message);
  assert.equal(deleted(re), true);

  const noMatch = chat({ content: "clean" });
  rule(noMatch.guild.id, "keyword", { words: ["^abc"], regex: true });
  await scanMessage(noMatch.message);
  const invalid = chat({ content: "(((" });
  rule(invalid.guild.id, "keyword", { words: ["((("], regex: true });
  await scanMessage(invalid.message);
  const none = chat({ content: "anything" });
  rule(none.guild.id, "keyword", {});
  await scanMessage(none.message);
  assert.equal(deleted(noMatch) || deleted(invalid) || deleted(none), false);
});

test("scanMessage matches invite and link rules", async () => {
  const invite = chat({ content: "join discord.gg/abc-123 now" });
  rule(invite.guild.id, "invite_link", {});
  await scanMessage(invite.message);
  assert.equal(deleted(invite), true);
  const link = chat({ content: "see https://example.com/x" });
  rule(link.guild.id, "link", {});
  await scanMessage(link.message);
  assert.equal(deleted(link), true);
  const neither = chat({ content: "see example dot com" });
  rule(neither.guild.id, "link", {});
  rule(neither.guild.id, "invite_link", {});
  await scanMessage(neither.message);
  assert.equal(deleted(neither), false);
});

test("scanMessage spam rules trigger on message bursts inside a ten second window", async () => {
  let now = 1_000_000;
  const clock = mock.method(Date, "now", () => now);
  const c = chat({ content: "m1" });
  rule(c.guild.id, "spam", { messageThreshold: 3 });
  await scanMessage(c.message);
  c.say("m2");
  await scanMessage(c.message);
  assert.equal(deleted(c), false);
  now += 11_000;
  c.say("m3");
  await scanMessage(c.message);
  assert.equal(deleted(c), false);
  c.say("m4");
  await scanMessage(c.message);
  c.say("m5");
  await scanMessage(c.message);
  assert.equal(c.message.delete.mock.callCount(), 1);

  const d = chat({ content: "d1" });
  rule(d.guild.id, "spam", {});
  await each([0, 1, 2, 3], async (i) => {
    d.say(`d${i}`);
    await scanMessage(d.message);
  });
  assert.equal(deleted(d), false);
  d.say("d5");
  await scanMessage(d.message);
  assert.equal(deleted(d), true);
  clock.mock.restore();
});

test("scanMessage mention spam counts user and role mentions", async () => {
  const c = chat({ content: "hey" });
  rule(c.guild.id, "mention_spam", { mentionThreshold: 3 });
  c.message.mentions.users = new Collection([["a", {}], ["b", {}]]);
  await scanMessage(c.message);
  assert.equal(deleted(c), false);
  c.message.mentions.roles = new Collection([["r", {}]]);
  await scanMessage(c.message);
  assert.equal(deleted(c), true);

  const d = chat({ content: "hey" });
  rule(d.guild.id, "mention_spam", {});
  d.message.mentions.users = new Collection([1, 2, 3, 4].map((n) => [String(n), {}] as [string, any]));
  await scanMessage(d.message);
  assert.equal(deleted(d), false);
  d.message.mentions.users.set("5", {});
  await scanMessage(d.message);
  assert.equal(deleted(d), true);
});

test("scanMessage advanced rules fire on repeated identical messages", async () => {
  const exact = chat({ content: "same" });
  rule(exact.guild.id, "advanced", { repeatThreshold: 2 });
  await scanMessage(exact.message);
  await scanMessage(exact.message);
  assert.equal(deleted(exact), false);
  await scanMessage(exact.message);
  assert.equal(exact.message.delete.mock.callCount(), 1);
  await scanMessage(exact.message);
  assert.equal(exact.message.delete.mock.callCount(), 1);

  const atLeast = chat({ content: "same" });
  rule(atLeast.guild.id, "advanced", { operator: ">=", repeatThreshold: 1 });
  await scanMessage(atLeast.message);
  assert.equal(deleted(atLeast), false);
  await scanMessage(atLeast.message);
  await scanMessage(atLeast.message);
  assert.equal(atLeast.message.delete.mock.callCount(), 2);

  const defaults = chat({ content: "dup" });
  rule(defaults.guild.id, "advanced", {});
  await each([0, 1, 2, 3], () => scanMessage(defaults.message));
  assert.equal(defaults.message.delete.mock.callCount(), 1);

  const empty = chat({ content: "" });
  rule(empty.guild.id, "advanced", { operator: ">=", repeatThreshold: 1 });
  await scanMessage(empty.message);
  await scanMessage(empty.message);
  assert.equal(deleted(empty), false);
});

function fakeModeration(result: any, status = 200) {
  return mock.method(undici, "request", async () => ({ statusCode: status, body: { json: async () => ({ results: [result] }) } }));
}

test("scanMessage AI rules compare the moderation score with the sensitivity threshold", async () => {
  env.openaiApiKey = "sk-test";
  const flagged = { flagged: true, categories: { harassment: true, other: false }, category_scores: { harassment: 0.7, other: 0.1 } };
  const request = fakeModeration(flagged);
  const medium = chat({ content: "you are awful" });
  rule(medium.guild.id, "ai", {});
  await scanMessage(medium.message);
  assert.equal(deleted(medium), true);

  const low = chat({ content: "you are awful" });
  rule(low.guild.id, "ai", { sensitivity: "low" });
  await scanMessage(low.message);
  assert.equal(deleted(low), false);

  const high = chat({ content: "you are awful" });
  rule(high.guild.id, "ai", { sensitivity: "high" });
  await scanMessage(high.message);
  assert.equal(deleted(high), true);
  request.mock.restore();

  const clean = fakeModeration({ flagged: false, categories: {}, category_scores: { harassment: 0.9 } });
  const unflagged = chat({ content: "nice day" });
  rule(unflagged.guild.id, "ai", { sensitivity: "high" });
  await scanMessage(unflagged.message);
  assert.equal(deleted(unflagged), false);
  clean.mock.restore();
  env.openaiApiKey = "";
});

test("scanMessage ignores rules of unknown types", async () => {
  const c = chat({ content: "bad" });
  rule(c.guild.id, "mystery", {});
  await scanMessage(c.message);
  assert.equal(deleted(c), false);
});

test("scanMessage respects role and channel filters of a rule", async () => {
  const cases: [any, boolean][] = [
    [{ excludeRoles: ["member-role"] }, false],
    [{ includeRoles: ["other-role"] }, false],
    [{ includeRoles: ["member-role"] }, true],
    [{ excludeChannels: ["__channel__"] }, false],
    [{ includeChannels: ["elsewhere"] }, false],
    [{ includeChannels: ["__channel__"] }, true],
  ];
  await each(cases, async ([filters, expected]) => {
    const c = chat({ content: "bad", roles: ["member-role"] });
    const resolved = Object.fromEntries(Object.entries(filters).map(([k, v]) => [k, (v as string[]).map((x) => (x === "__channel__" ? c.message.channelId : x))]));
    rule(c.guild.id, "keyword", { words: ["bad"] }, ["delete"], resolved);
    await scanMessage(c.message);
    assert.equal(deleted(c), expected, JSON.stringify(filters));
  });
});

test("scanMessage applies only the first matching rule and skips disabled ones", async () => {
  const c = chat({ content: "bad link https://x.io" });
  rule(c.guild.id, "keyword", { words: ["bad"] }, ["delete"], { enabled: false, name: "off" });
  rule(c.guild.id, "keyword", { words: ["bad"] }, ["message"], { name: "first" });
  rule(c.guild.id, "link", {}, ["delete"], { name: "second" });
  await scanMessage(c.message);
  assert.equal(deleted(c), false);
  assert.equal(c.channel.sent.length, 1);
});

test("scanMessage takes no action when the author has no guild member", async () => {
  const c = chat({ content: "bad", noMember: true });
  rule(c.guild.id, "keyword", { words: ["bad"] });
  await scanMessage(c.message);
  assert.equal(deleted(c), false);
});

test("scanMessage delete action tolerates a message that is already gone", async () => {
  const c = chat({ content: "bad" });
  c.message.delete = spy(async () => {
    throw new Error("Unknown Message");
  });
  rule(c.guild.id, "keyword", { words: ["bad"] });
  await scanMessage(c.message);
  assert.equal(c.message.delete.mock.callCount(), 1);
});

test("scanMessage warn, mute, kick and ban actions go through the case manager as the bot", async () => {
  const c = chat({ content: "bad" });
  rule(c.guild.id, "keyword", { words: ["bad"] }, ["warn", "mute", "kick", "ban"], { name: "Strict" });
  await scanMessage(c.message);
  const cases = listCases(c.guild.id, { userId: c.author.id }, 10).map((x) => x.type).sort();
  assert.deepEqual(cases, ["ban", "kick", "mute", "warn"]);
  assert.deepEqual(c.author.timeout.mock.calls[0].arguments, [600_000, "Auto-moderation: Strict"]);
  assert.deepEqual(c.author.kick.mock.calls[0].arguments, ["Auto-moderation: Strict"]);
  assert.equal(c.guild.members.ban.mock.calls[0].arguments[1].reason, "Auto-moderation: Strict");
});

test("scanMessage report action posts to the configured report channel when it is usable", async () => {
  const c = chat({ content: "bad" });
  rule(c.guild.id, "keyword", { words: ["bad"] }, ["report"], { name: "Watch" });
  await scanMessage(c.message);
  const reportChannel = addChannel(c.guild, makeChannel({ guildId: c.guild.id }));
  updateModSettings(c.guild.id, { reportChannelId: "missing-channel" });
  await scanMessage(c.message);
  const voice = addChannel(c.guild, makeChannel({ guildId: c.guild.id, textBased: false }));
  updateModSettings(c.guild.id, { reportChannelId: voice.id });
  await scanMessage(c.message);
  assert.equal(reportChannel.sent.length + voice.sent.length, 0);
  updateModSettings(c.guild.id, { reportChannelId: reportChannel.id });
  await scanMessage(c.message);
  assert.equal(reportChannel.sent[0], `⚠️ Auto-moderation triggered by <@${c.author.id}> (\`Watch\`) in <#${c.message.channelId}>.`);
});

test("scanMessage message action asks the author to follow the rules and survives send failures", async () => {
  const c = chat({ content: "bad" });
  rule(c.guild.id, "keyword", { words: ["bad"] }, ["message"]);
  await scanMessage(c.message);
  assert.equal(c.channel.sent[0], `${c.message.author}, please follow the server rules.`);
  c.message.channel.send = spy(async () => {
    throw new Error("missing perms");
  });
  await scanMessage(c.message);
  assert.equal(c.message.channel.send.mock.callCount(), 1);
});

