import "./helpers/setup";
import assert from "node:assert/strict";
import test from "node:test";
import { ChannelType, PermissionFlagsBits, PermissionsBitField } from "discord.js";
import ban from "../src/bot/commands/moderation/ban";
import kick from "../src/bot/commands/moderation/kick";
import lock from "../src/bot/commands/moderation/lock";
import lockall from "../src/bot/commands/moderation/lockall";
import mute from "../src/bot/commands/moderation/mute";
import purge from "../src/bot/commands/moderation/purge";
import setslowmode from "../src/bot/commands/moderation/setslowmode";
import unban from "../src/bot/commands/moderation/unban";
import unlock from "../src/bot/commands/moderation/unlock";
import unlockall from "../src/bot/commands/moderation/unlockall";
import unmute from "../src/bot/commands/moderation/unmute";
import warn from "../src/bot/commands/moderation/warn";
import warns from "../src/bot/commands/moderation/warns";
import { createCase, listCases, updateCase, updateModSettings } from "../src/database/repositories/moderation";
import { description, fakeChannel, fakeCtx, fakeGuild, fakeMember, fakeMessage, fakeUser } from "./helpers/discordFakes";

let counter = 0;

/** A guild with a high-ranked moderator ("mod") and a low-ranked target member ("target"). */
function setup(extra: Record<string, unknown> = {}) {
  const guild = fakeGuild(`mg-${++counter}`);
  const mod = fakeUser("mod");
  const target = fakeUser("target");
  guild.addMember(fakeMember(mod, { position: 10 }));
  const targetMember = guild.addMember(fakeMember(target, { position: 1, ...extra }));
  return { guild, mod, target, targetMember };
}

const run = async (command: any, ctx: any) => {
  await command.execute(ctx);
  return ctx.replies[0];
};

test("ban rejects a missing user", async () => {
  const { guild, mod } = setup();
  const ctx = fakeCtx({ guild, user: mod });
  assert.match(description(await run(ban, ctx)), /You must specify a user/);
  assert.equal(guild.calls.bans.length, 0);
});

test("ban reports the moderation denial when the moderator targets themselves", async () => {
  const { guild, mod } = setup();
  const ctx = fakeCtx({ guild, user: mod, values: { user: mod } });
  assert.match(description(await run(ban, ctx)), /cannot moderate yourself/);
  assert.equal(guild.calls.bans.length, 0);
});

test("ban bans the user, records the case and ignores an unparsable duration", async () => {
  const { guild, mod, target } = setup();
  const ctx = fakeCtx({ guild, user: mod, values: { user: target, reason: "spam", duration: "not-a-duration" } });
  const text = description(await run(ban, ctx));
  assert.match(text, /Banned <@target> — case \*\*#1\*\*/);
  assert.ok(!text.includes(" for **"));
  assert.deepEqual(guild.calls.bans, [{ userId: "target", reason: "spam", deleteMessageSeconds: 0 }]);
  const cases = listCases(guild.id, { userId: "target", type: "ban" }, 10);
  assert.equal(cases.length, 1);
  assert.equal(cases[0].reason, "spam");
});

test("ban with a duration stores a temporary ban and mentions the duration", async () => {
  const { guild, mod, target } = setup();
  const ctx = fakeCtx({ guild, user: mod, values: { user: target, duration: "7d" } });
  const text = description(await run(ban, ctx));
  assert.match(text, /Banned <@target> for \*\*.+\*\* — case/);
  const [created] = listCases(guild.id, { userId: "target", type: "ban" }, 1);
  assert.equal(created.durationMs, 7 * 24 * 60 * 60 * 1000);
});

test("kick rejects a missing user", async () => {
  const { guild, mod } = setup();
  assert.match(description(await run(kick, fakeCtx({ guild, user: mod }))), /You must specify a user/);
});

test("kick reports an error when the user is not in the server", async () => {
  const { guild, mod } = setup();
  const ctx = fakeCtx({ guild, user: mod, values: { user: fakeUser("ghost") } });
  assert.match(description(await run(kick, ctx)), /not a member of this server/);
});

test("kick kicks the member and records a case with the reason", async () => {
  const { guild, mod, target, targetMember } = setup();
  const ctx = fakeCtx({ guild, user: mod, values: { user: target, reason: "rude" } });
  assert.match(description(await run(kick, ctx)), /Kicked <@target> — case \*\*#1\*\*/);
  assert.deepEqual(targetMember.calls.kicks, ["rude"]);
  assert.equal(listCases(guild.id, { userId: "target", type: "kick" }, 5).length, 1);
});

test("lock denies @everyone from sending in the given channel", async () => {
  const { guild, mod } = setup();
  const channel = fakeChannel("c1");
  const ctx = fakeCtx({ guild, user: mod, values: { channel } });
  assert.match(description(await run(lock, ctx)), /Locked <#c1>/);
  assert.deepEqual(channel.calls.overwrites, [{ target: guild.roles.everyone, perms: { SendMessages: false } }]);
});

test("lock defaults to the current channel", async () => {
  const { guild, mod } = setup();
  const current = fakeChannel("current");
  await run(lock, fakeCtx({ guild, user: mod, channel: current }));
  assert.equal(current.calls.overwrites.length, 1);
});

test("lock refuses channels without permission overwrites", async () => {
  const { guild, mod } = setup();
  const ctx = fakeCtx({ guild, user: mod, values: { channel: { id: "thread" } } });
  assert.match(description(await run(lock, ctx)), /cannot be locked/);
});

test("unlock resets the SendMessages overwrite for @everyone", async () => {
  const { guild, mod } = setup();
  const channel = fakeChannel("c2");
  const ctx = fakeCtx({ guild, user: mod, values: { channel } });
  assert.match(description(await run(unlock, ctx)), /Unlocked <#c2>/);
  assert.deepEqual(channel.calls.overwrites, [{ target: guild.roles.everyone, perms: { SendMessages: null } }]);
});

test("unlock defaults to the current channel", async () => {
  const { guild, mod } = setup();
  const current = fakeChannel("current");
  await run(unlock, fakeCtx({ guild, user: mod, channel: current }));
  assert.equal(current.calls.overwrites.length, 1);
});

test("unlock refuses channels without permission overwrites", async () => {
  const { guild, mod } = setup();
  const ctx = fakeCtx({ guild, user: mod, values: { channel: { id: "thread" } } });
  assert.match(description(await run(unlock, ctx)), /cannot be unlocked/);
});

function guildWithChannels() {
  const { guild, mod } = setup();
  const textA = guild.addChannel(fakeChannel("ta", { type: ChannelType.GuildText }));
  const textB = guild.addChannel(
    fakeChannel("tb", {
      type: ChannelType.GuildText,
      permissionOverwrites: {
        edit: async () => {
          throw new Error("Missing Permissions");
        },
      },
    }),
  );
  const voice = guild.addChannel(fakeChannel("vc", { type: ChannelType.GuildVoice }));
  return { guild, mod, textA, textB, voice };
}

test("lockall locks every text channel, tolerates failures and skips other channel types", async () => {
  const { guild, mod, textA, voice } = guildWithChannels();
  assert.match(description(await run(lockall, fakeCtx({ guild, user: mod }))), /Locked 2 text channel\(s\)/);
  assert.deepEqual(textA.calls.overwrites, [{ target: guild.roles.everyone, perms: { SendMessages: false } }]);
  assert.equal(voice.calls.overwrites.length, 0);
});

test("unlockall unlocks every text channel, tolerates failures and skips other channel types", async () => {
  const { guild, mod, textA, voice } = guildWithChannels();
  assert.match(description(await run(unlockall, fakeCtx({ guild, user: mod }))), /Unlocked 2 text channel\(s\)/);
  assert.deepEqual(textA.calls.overwrites, [{ target: guild.roles.everyone, perms: { SendMessages: null } }]);
  assert.equal(voice.calls.overwrites.length, 0);
});

test("mute rejects a missing user", async () => {
  const { guild, mod } = setup();
  assert.match(description(await run(mute, fakeCtx({ guild, user: mod }))), /You must specify a user/);
});

test("mute rejects an unparsable duration", async () => {
  const { guild, mod, target, targetMember } = setup();
  const ctx = fakeCtx({ guild, user: mod, values: { user: target, duration: "forever-ish" } });
  assert.match(description(await run(mute, ctx)), /Could not parse that duration/);
  assert.equal(targetMember.calls.timeouts.length, 0);
});

test("mute reports an error when the target is not in the server", async () => {
  const { guild, mod } = setup();
  const ctx = fakeCtx({ guild, user: mod, values: { user: fakeUser("ghost"), duration: "10m" } });
  assert.match(description(await run(mute, ctx)), /not a member of this server/);
});

test("mute times the member out for the given duration and logs a case", async () => {
  const { guild, mod, target, targetMember } = setup();
  const ctx = fakeCtx({ guild, user: mod, values: { user: target, duration: "10m", reason: "noise" } });
  assert.match(description(await run(mute, ctx)), /Muted <@target> for \*\*.+\*\* — case \*\*#1\*\*/);
  assert.deepEqual(targetMember.calls.timeouts, [{ ms: 600_000, reason: "noise" }]);
  assert.equal(listCases(guild.id, { userId: "target", type: "mute" }, 5)[0].durationMs, 600_000);
});

test("mute without a duration uses the configured default mute duration", async () => {
  const { guild, mod, target, targetMember } = setup();
  updateModSettings(guild.id, { defaultMuteDurationMs: 120_000 });
  const ctx = fakeCtx({ guild, user: mod, values: { user: target } });
  await run(mute, ctx);
  assert.equal(targetMember.calls.timeouts[0].ms, 120_000);
});

test("unmute rejects a missing user", async () => {
  const { guild, mod } = setup();
  assert.match(description(await run(unmute, fakeCtx({ guild, user: mod }))), /You must specify a user/);
});

test("unmute reports the hierarchy denial when targeting yourself", async () => {
  const { guild, mod } = setup();
  const ctx = fakeCtx({ guild, user: mod, values: { user: mod } });
  assert.match(description(await run(unmute, ctx)), /cannot moderate yourself/);
});

test("unmute lifts the timeout and deactivates the active mute case", async () => {
  const { guild, mod, target, targetMember } = setup({ muted: true });
  createCase({ guildId: guild.id, type: "mute", userId: "target", moderatorId: "mod", durationMs: 1000 });
  const ctx = fakeCtx({ guild, user: mod, values: { user: target, reason: "ok now" } });
  assert.match(description(await run(unmute, ctx)), /Unmuted <@target>/);
  assert.deepEqual(targetMember.calls.timeouts, [{ ms: null, reason: "ok now" }]);
  assert.equal(listCases(guild.id, { userId: "target", type: "mute", activeOnly: true }, 5).length, 0);
});

test("unban unbans a banned user given as a mention and replies", async () => {
  const { guild, mod } = setup();
  guild.banned.add("4242");
  const ctx = fakeCtx({ guild, user: mod, values: { userid: "<@4242>", reason: "appeal" } });
  assert.match(description(await run(unban, ctx)), /Unbanned/);
  assert.deepEqual(guild.calls.unbans, [{ userId: "4242", reason: "appeal" }]);
});

test("unban reports when the user is not banned", async () => {
  const { guild, mod } = setup();
  const ctx = fakeCtx({ guild, user: mod, values: { userid: "999" } });
  assert.match(description(await run(unban, ctx)), /not banned/);
  assert.equal(guild.calls.unbans.length, 0);
});

test("warn rejects a missing user", async () => {
  const { guild, mod } = setup();
  assert.match(description(await run(warn, fakeCtx({ guild, user: mod }))), /You must specify a user/);
});

test("warn reports when moderation is denied", async () => {
  const { guild, mod } = setup();
  const ctx = fakeCtx({ guild, user: mod, values: { user: mod } });
  assert.match(description(await run(warn, ctx)), /cannot moderate yourself/);
});

test("warn records a warn case with the reason", async () => {
  const { guild, mod, target } = setup();
  const ctx = fakeCtx({ guild, user: mod, values: { user: target, reason: "language" } });
  assert.match(description(await run(warn, ctx)), /Warned <@target> — case \*\*#1\*\*/);
  const [created] = listCases(guild.id, { userId: "target", type: "warn" }, 5);
  assert.equal(created.reason, "language");
});

test("warns tells a member there are no warnings for themselves", async () => {
  const { guild, mod } = setup();
  assert.match(description(await run(warns, fakeCtx({ guild, user: mod }))), /<@mod> has no warnings/);
});

test("warns refuses to show another user's warnings to non-managers", async () => {
  const { guild, mod, target } = setup();
  const ctx = fakeCtx({ guild, user: mod, values: { user: target } });
  assert.match(description(await run(warns, ctx)), /only check your own warnings/);
});

test("warns lists active and revoked warnings for managers", async () => {
  const { guild, mod, target } = setup();
  createCase({ guildId: guild.id, type: "warn", userId: "target", moderatorId: "mod", reason: "first" });
  createCase({ guildId: guild.id, type: "warn", userId: "target", moderatorId: "mod" });
  updateCase(guild.id, 2, { active: false });
  const manager = fakeMember(mod, { guild, permissions: new PermissionsBitField(PermissionFlagsBits.Administrator) });
  const ctx = fakeCtx({ guild, user: mod, member: manager, values: { user: target } });
  const text = description(await run(warns, ctx));
  assert.match(text, /\*\*Warnings for <@target>:\*\*/);
  assert.match(text, /\*\*#1\*\* - first \(<t:\d+:R>\)/);
  assert.match(text, /\*\*#2\*\* \*\(revoked\)\* - No reason/);
});

test("purge reports when no messages match", async () => {
  const { guild, mod } = setup();
  const channel = fakeChannel("p0");
  const ctx = fakeCtx({ guild, user: mod, channel, values: { amount: 5 } });
  assert.match(description(await run(purge, ctx)), /No matching messages found/);
  assert.equal(channel.calls.deleted.length, 0);
});

test("purge deletes up to the requested amount of recent messages", async () => {
  const { guild, mod } = setup();
  const channel = fakeChannel("p1");
  for (const id of ["1", "2", "3"]) channel.messages.cache.set(id, fakeMessage(id, "someone"));
  const ctx = fakeCtx({ guild, user: mod, channel, values: { amount: 2 } });
  assert.match(description(await run(purge, ctx)), /Deleted 2 message\(s\)/);
  assert.deepEqual(channel.calls.deleted[0].map((m: any) => m.id), ["1", "2"]);
});

test("purge with a user only deletes that user's messages", async () => {
  const { guild, mod, target } = setup();
  const channel = fakeChannel("p2");
  channel.messages.cache.set("1", fakeMessage("1", "other"));
  channel.messages.cache.set("2", fakeMessage("2", "target"));
  const ctx = fakeCtx({ guild, user: mod, channel, values: { amount: 10, user: target } });
  assert.match(description(await run(purge, ctx)), /Deleted 1 message\(s\)/);
  assert.deepEqual(channel.calls.deleted[0].map((m: any) => m.id), ["2"]);
});

test("purge reports zero deleted messages when bulk delete fails", async () => {
  const { guild, mod } = setup();
  const channel = fakeChannel("p3", {
    bulkDelete: async () => {
      throw new Error("Missing Permissions");
    },
  });
  channel.messages.cache.set("1", fakeMessage("1", "x"));
  const ctx = fakeCtx({ guild, user: mod, channel, values: { amount: 1 } });
  assert.match(description(await run(purge, ctx)), /Deleted 0 message\(s\)/);
});

test("setslowmode applies the delay to the given channel", async () => {
  const { guild, mod } = setup();
  const channel = fakeChannel("s1");
  const ctx = fakeCtx({ guild, user: mod, values: { seconds: 30, channel } });
  assert.match(description(await run(setslowmode, ctx)), /Slowmode for <#s1> set to 30s/);
  assert.deepEqual(channel.calls.slowmode, [30]);
});

test("setslowmode defaults to the current channel", async () => {
  const { guild, mod } = setup();
  const current = fakeChannel("current");
  await run(setslowmode, fakeCtx({ guild, user: mod, channel: current, values: { seconds: 0 } }));
  assert.deepEqual(current.calls.slowmode, [0]);
});
