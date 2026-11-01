import "./helpers/setup";
import assert from "node:assert/strict";
import test from "node:test";
import { PermissionFlagsBits, PermissionsBitField } from "discord.js";
import appeals from "../src/bot/commands/moderation/appeals";
import caseCommand from "../src/bot/commands/moderation/case";
import report from "../src/bot/commands/moderation/report";
import { createAppealForm, createSubmission, getSubmission, isUserBlocked } from "../src/database/repositories/appeals";
import { createCase, getCaseByNumber, listReports, updateModSettings } from "../src/database/repositories/moderation";
import { description, fakeChannel, fakeClient, fakeGuild, fakeInteraction, fakeMember, fakeUser } from "./helpers/discordFakes";

let counter = 0;
const nextGuild = (prefix: string) => fakeGuild(`${prefix}-${++counter}`);

async function exec(command: any, opts: Record<string, any>) {
  const i = fakeInteraction(opts);
  await command.execute(i);
  return i;
}

// ---------------------------------------------------------------- /case

test("case info shows the details of an existing case", async () => {
  const guild = nextGuild("case");
  createCase({ guildId: guild.id, type: "warn", userId: "u1", moderatorId: "m1", reason: "spam" });
  const i = await exec(caseCommand, { guild, sub: "info", values: { number: 1 } });
  const embed = i.replies[0].embeds[0].data;
  assert.equal(embed.title, "Case #1 - WARN");
  const byName = Object.fromEntries(embed.fields.map((f: any) => [f.name, f.value]));
  assert.deepEqual(byName, { User: "<@u1>", Moderator: "<@m1>", Active: "Yes", Reason: "spam" });
});

test("case info marks inactive cases without reason", async () => {
  const guild = nextGuild("case");
  createCase({ guildId: guild.id, type: "kick", userId: "u1", moderatorId: "m1" });
  await exec(caseCommand, { guild, sub: "close", values: { number: 1 } });
  const i = await exec(caseCommand, { guild, sub: "info", values: { number: 1 } });
  const byName = Object.fromEntries(i.replies[0].embeds[0].data.fields.map((f: any) => [f.name, f.value]));
  assert.equal(byName.Active, "No");
  assert.equal(byName.Reason, "No reason provided");
});

test("case info replies with an ephemeral error for an unknown case", async () => {
  const i = await exec(caseCommand, { guild: nextGuild("case"), sub: "info", values: { number: 99 } });
  assert.match(description(i.replies[0]), /No case #99 found/);
  assert.equal(i.replies[0].ephemeral, true);
});

test("case list filters by user and type and shows reasons", async () => {
  const guild = nextGuild("case");
  createCase({ guildId: guild.id, type: "warn", userId: "u1", moderatorId: "m1", reason: "r1" });
  createCase({ guildId: guild.id, type: "ban", userId: "u1", moderatorId: "m1" });
  createCase({ guildId: guild.id, type: "warn", userId: "u2", moderatorId: "m1" });
  const i = await exec(caseCommand, { guild, sub: "list", values: { user: fakeUser("u1"), type: "warn" } });
  const text = description(i.replies[0]);
  assert.match(text, /\*\*#1\*\* `warn` <@u1> - r1/);
  assert.ok(!text.includes("#2") && !text.includes("#3"));
});

test("case list without filters shows cases lacking a reason", async () => {
  const guild = nextGuild("case");
  createCase({ guildId: guild.id, type: "mute", userId: "u9", moderatorId: "m1" });
  const i = await exec(caseCommand, { guild, sub: "list" });
  assert.match(description(i.replies[0]), /\*\*#1\*\* `mute` <@u9> - No reason/);
});

test("case list reports when there are no cases", async () => {
  const i = await exec(caseCommand, { guild: nextGuild("case"), sub: "list" });
  assert.equal(description(i.replies[0]), "No cases found.");
});

test("case update changes the reason of a case", async () => {
  const guild = nextGuild("case");
  createCase({ guildId: guild.id, type: "warn", userId: "u1", moderatorId: "m1", reason: "old" });
  const i = await exec(caseCommand, { guild, sub: "update", values: { number: 1, reason: "new" } });
  assert.match(description(i.replies[0]), /Case #1 updated/);
  assert.equal(getCaseByNumber(guild.id, 1)!.reason, "new");
});

test("case update fails for an unknown case", async () => {
  const i = await exec(caseCommand, { guild: nextGuild("case"), sub: "update", values: { number: 5, reason: "x" } });
  assert.match(description(i.replies[0]), /Case not found/);
});

test("case close marks the case as closed and inactive", async () => {
  const guild = nextGuild("case");
  createCase({ guildId: guild.id, type: "warn", userId: "u1", moderatorId: "m1" });
  const i = await exec(caseCommand, { guild, sub: "close", values: { number: 1 } });
  assert.match(description(i.replies[0]), /Case #1 closed/);
  assert.equal(getCaseByNumber(guild.id, 1)!.active, false);
});

test("case close fails for an unknown case", async () => {
  const i = await exec(caseCommand, { guild: nextGuild("case"), sub: "close", values: { number: 5 } });
  assert.match(description(i.replies[0]), /Case not found/);
});

test("case delete removes the case", async () => {
  const guild = nextGuild("case");
  createCase({ guildId: guild.id, type: "warn", userId: "u1", moderatorId: "m1" });
  const i = await exec(caseCommand, { guild, sub: "delete", values: { number: 1 } });
  assert.match(description(i.replies[0]), /Case #1 deleted/);
  assert.equal(getCaseByNumber(guild.id, 1), null);
});

test("case delete fails for an unknown case", async () => {
  const i = await exec(caseCommand, { guild: nextGuild("case"), sub: "delete", values: { number: 5 } });
  assert.match(description(i.replies[0]), /Case not found/);
});

test("case note attaches a note authored by the invoking moderator", async () => {
  const guild = nextGuild("case");
  createCase({ guildId: guild.id, type: "warn", userId: "u1", moderatorId: "m1" });
  const i = await exec(caseCommand, { guild, sub: "note", user: fakeUser("noter"), values: { number: 1, note: "watch closely" } });
  assert.match(description(i.replies[0]), /Note added to case #1/);
  const notes = (getCaseByNumber(guild.id, 1) as any).notes;
  assert.ok(JSON.stringify(notes).includes("watch closely"));
  assert.ok(JSON.stringify(notes).includes("noter"));
});

test("case note fails for an unknown case", async () => {
  const i = await exec(caseCommand, { guild: nextGuild("case"), sub: "note", values: { number: 5, note: "x" } });
  assert.match(description(i.replies[0]), /Case not found/);
});

test("case unwarn revokes a warn case", async () => {
  const guild = nextGuild("case");
  createCase({ guildId: guild.id, type: "warn", userId: "u1", moderatorId: "m1" });
  const i = await exec(caseCommand, { guild, sub: "unwarn", values: { number: 1 } });
  assert.match(description(i.replies[0]), /Case #1 revoked/);
  assert.equal(getCaseByNumber(guild.id, 1)!.active, false);
});

test("case unwarn refuses non-warn cases", async () => {
  const guild = nextGuild("case");
  createCase({ guildId: guild.id, type: "ban", userId: "u1", moderatorId: "m1" });
  const i = await exec(caseCommand, { guild, sub: "unwarn", values: { number: 1 } });
  assert.match(description(i.replies[0]), /No matching warn case found/);
  assert.equal(getCaseByNumber(guild.id, 1)!.active, true);
});

test("case ignores unknown subcommands", async () => {
  const i = await exec(caseCommand, { guild: nextGuild("case"), sub: "bogus" });
  assert.equal(i.replies.length, 0);
});

// ---------------------------------------------------------------- /report

function managerMember(guild: any, user: any) {
  return fakeMember(user, { guild, permissions: new PermissionsBitField(PermissionFlagsBits.ManageGuild) });
}

test("report submit stores the report and confirms ephemerally when no channel is configured", async () => {
  const guild = nextGuild("rep");
  const i = await exec(report, { guild, sub: "submit", user: fakeUser("rep1"), values: { user: fakeUser("bad"), reason: "spamming" } });
  assert.match(description(i.replies[0]), /report has been submitted/);
  assert.equal(i.replies[0].ephemeral, true);
  const stored = listReports(guild.id, "pending") as any[];
  assert.equal(stored.length, 1);
  assert.equal(stored[0].reason, "spamming");
  assert.equal(stored[0].target_id, "bad");
});

test("report submit posts the report to the configured report channel", async () => {
  const guild = nextGuild("rep");
  const channel = guild.addChannel(fakeChannel("rc"));
  updateModSettings(guild.id, { reportChannelId: "rc" });
  await exec(report, { guild, sub: "submit", user: fakeUser("rep1"), values: { user: fakeUser("bad"), reason: "spamming" } });
  assert.equal(channel.calls.sent.length, 1);
  const text = description(channel.calls.sent[0]);
  assert.match(text, /Report #\d+/);
  assert.match(text, /Reporter: <@rep1>\nTarget: <@bad>\nReason: spamming/);
});

test("report submit still succeeds when the report channel cannot be fetched", async () => {
  const guild = nextGuild("rep");
  updateModSettings(guild.id, { reportChannelId: "missing" });
  const i = await exec(report, { guild, sub: "submit", values: { user: fakeUser("bad"), reason: "x" } });
  assert.match(description(i.replies[0]), /report has been submitted/);
});

test("report submit does not post to a channel that is not text based", async () => {
  const guild = nextGuild("rep");
  const channel = guild.addChannel(fakeChannel("voice", { isTextBased: () => false }));
  updateModSettings(guild.id, { reportChannelId: "voice" });
  const i = await exec(report, { guild, sub: "submit", values: { user: fakeUser("bad"), reason: "x" } });
  assert.equal(channel.calls.sent.length, 0);
  assert.match(description(i.replies[0]), /report has been submitted/);
});

test("report list is denied to non-managers", async () => {
  const guild = nextGuild("rep");
  const i = await exec(report, { guild, sub: "list" });
  assert.match(description(i.replies[0]), /do not have permission/);
});

test("report list tells managers when nothing is pending", async () => {
  const guild = nextGuild("rep");
  const user = fakeUser("boss");
  const i = await exec(report, { guild, sub: "list", user, member: managerMember(guild, user) });
  assert.equal(description(i.replies[0]), "No pending reports.");
});

test("report list shows pending reports to managers", async () => {
  const guild = nextGuild("rep");
  const user = fakeUser("boss");
  const member = managerMember(guild, user);
  await exec(report, { guild, sub: "submit", user: fakeUser("r1"), values: { user: fakeUser("t1"), reason: "bad words" } });
  const i = await exec(report, { guild, sub: "list", user, member });
  assert.match(description(i.replies[0]), /\*\*#\d+\*\* <@r1> reported <@t1>: bad words/);
});

test("report ignores unknown subcommands", async () => {
  const i = await exec(report, { guild: nextGuild("rep"), sub: "bogus" });
  assert.equal(i.replies.length, 0);
});

// ---------------------------------------------------------------- /appeals

function seedAppeal(guildId: string, opts: { userId?: string; blockAfter?: number; answers?: Record<string, string> } = {}) {
  const form = createAppealForm({
    guildId,
    name: "Appeal",
    description: null,
    iconUrl: null,
    requiresPunishment: false,
    blockAfterRejectCount: opts.blockAfter ?? 3,
    channelId: null,
    createThread: false,
    sections: [],
    published: true,
  });
  return createSubmission({ formId: form.id, guildId, userId: opts.userId ?? "appellant", answers: opts.answers ?? { reason: "please unban me" } });
}

test("appeals list reports when nothing is pending", async () => {
  const i = await exec(appeals, { guild: nextGuild("ap"), sub: "list" });
  assert.equal(description(i.replies[0]), "No pending appeals.");
  assert.equal(i.replies[0].ephemeral, true);
});

test("appeals list shows pending submissions with a truncated first answer", async () => {
  const guild = nextGuild("ap");
  const long = seedAppeal(guild.id, { answers: { reason: "x".repeat(200) } });
  const empty = seedAppeal(guild.id, { userId: "other", answers: {} });
  const i = await exec(appeals, { guild, sub: "list" });
  const lines = description(i.replies[0]).split("\n");
  assert.equal(lines.length, 2);
  assert.ok(lines.includes(`\`#${long.id}\` <@appellant> - ${"x".repeat(80)}`));
  assert.ok(lines.includes(`\`#${empty.id}\` <@other> - `));
});

test("appeals accept resolves the submission and notifies the user with the reason", async () => {
  const guild = nextGuild("ap");
  const submission = seedAppeal(guild.id);
  const appellant = fakeUser("appellant");
  const client = fakeClient({ users: { fetch: async () => appellant } });
  const i = await exec(appeals, { guild, client, sub: "accept", user: fakeUser("modx"), values: { id: submission.id, reason: "fair" } });
  assert.match(description(i.replies[0]), new RegExp(`Submission #${submission.id} accepted`));
  const stored = getSubmission(submission.id)!;
  assert.equal(stored.status, "accepted");
  assert.equal(stored.resolvedBy, "modx");
  assert.match(description(appellant.sent[0]), /was \*\*accepted\*\*\.\nReason: fair/);
});

test("appeals accept without a reason sends no reason note and tolerates DM failures", async () => {
  const guild = nextGuild("ap");
  const submission = seedAppeal(guild.id);
  const appellant = fakeUser("appellant", {
    send: async () => {
      throw new Error("Cannot send messages to this user");
    },
  });
  const client = fakeClient({ users: { fetch: async () => appellant } });
  const i = await exec(appeals, { guild, client, sub: "accept", values: { id: submission.id } });
  assert.match(description(i.replies[0]), /accepted/);
});

test("appeals accept works when the user cannot be fetched", async () => {
  const guild = nextGuild("ap");
  const submission = seedAppeal(guild.id);
  const client = fakeClient({
    users: {
      fetch: async () => {
        throw new Error("Unknown User");
      },
    },
  });
  const i = await exec(appeals, { guild, client, sub: "accept", values: { id: submission.id } });
  assert.match(description(i.replies[0]), /accepted/);
});

test("appeals refuses unknown submissions", async () => {
  const i = await exec(appeals, { guild: nextGuild("ap"), sub: "accept", values: { id: 987654 } });
  assert.match(description(i.replies[0]), /Submission not found/);
  assert.equal(i.replies[0].ephemeral, true);
});

test("appeals refuses submissions that belong to another guild", async () => {
  const other = nextGuild("ap");
  const submission = seedAppeal(other.id);
  const i = await exec(appeals, { guild: nextGuild("ap"), sub: "accept", values: { id: submission.id } });
  assert.match(description(i.replies[0]), /Submission not found/);
  assert.equal(getSubmission(submission.id)!.status, "pending");
});

test("appeals reject blocks the user once the reject limit is reached", async () => {
  const guild = nextGuild("ap");
  const submission = seedAppeal(guild.id, { blockAfter: 1 });
  const i = await exec(appeals, { guild, sub: "reject", values: { id: submission.id, reason: "no" } });
  assert.match(description(i.replies[0]), /rejected/);
  assert.equal(getSubmission(submission.id)!.status, "rejected");
  assert.equal(isUserBlocked(guild.id, "appellant"), true);
});

test("appeals reject does not block the user below the reject limit", async () => {
  const guild = nextGuild("ap");
  const submission = seedAppeal(guild.id, { blockAfter: 2 });
  await exec(appeals, { guild, sub: "reject", values: { id: submission.id } });
  assert.equal(isUserBlocked(guild.id, "appellant"), false);
});

test("appeals reject never blocks when the form has no reject limit", async () => {
  const guild = nextGuild("ap");
  const submission = seedAppeal(guild.id, { blockAfter: 0 });
  await exec(appeals, { guild, sub: "reject", values: { id: submission.id } });
  assert.equal(isUserBlocked(guild.id, "appellant"), false);
});
