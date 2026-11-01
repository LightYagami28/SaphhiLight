import "./helpers/setup";
import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { PermissionFlagsBits } from "discord.js";
import { executeAction, executeActions } from "../src/bot/modules/actions";
import { handleComponentInteraction } from "../src/bot/modules/componentRouter";
import { logModuleEvent } from "../src/bot/modules/logging/logger";
import { evaluateRoleConnectionsForMember } from "../src/bot/modules/roleconnections/evaluator";
import { sendWelcomeMessage } from "../src/bot/modules/welcome/dispatcher";
import { runJoinGuard } from "../src/bot/modules/automod/joinGuard";
import { upsertTemplate } from "../src/database/repositories/commands";
import { setLoggingChannel } from "../src/database/repositories/logging";
import { createRoleConnection } from "../src/database/repositories/roleConnections";
import { createWelcomeMessage } from "../src/database/repositories/welcome";
import { updateJoinGuardConfig } from "../src/database/repositories/automod";
import { addChannel, flush, makeChannel, makeGuild, makeMember, makeRole, makeUser, quiet, setMe, snow } from "./helpers/botFakes";

function roleGuild(over: any = {}): any {
  const guild = makeGuild({ id: snow(), ownerId: "the-owner", ...over });
  setMe(guild, makeMember({ guild, id: "bot-user", roles: [makeRole({ id: snow(), position: 10, guildId: guild.id })], permissions: PermissionFlagsBits.ManageRoles }));
  return guild;
}

function assignable(guild: any, position = 3): string {
  const role = makeRole({ id: snow(), position, guildId: guild.id });
  guild.roles.cache.set(role.id, role);
  return role.id;
}

// ---------- actions ----------

function actionCtx(over: any = {}) {
  const guild = roleGuild(over.guild);
  const channel = over.channel ?? addChannel(guild, makeChannel({ guildId: guild.id, name: "lobby" }));
  const member = makeMember({ guild, id: "actor", roles: over.roles ?? [] });
  return { guild, channel, member, ctx: { member, channel } as any };
}

test("executeAction sends channel messages with variables applied", async () => {
  const { ctx, channel } = actionCtx({ guild: { name: "Acme", memberCount: 42, boosts: 3, icon: "https://icon" } });
  await executeAction({ type: "send_channel", content: "${user} in ${server} (${membercount}/${boostcount}) ${servericon} #${channelname} ${channel}" }, ctx);
  assert.equal(channel.sent[0].content, `<@actor> in Acme (42/3) https://icon #lobby <#${channel.id}>`);
});

test("executeAction sends empty content as undefined and falls back to blank guild extras", async () => {
  const { ctx, channel } = actionCtx();
  await executeAction({ type: "send_channel" }, ctx);
  assert.equal(channel.sent[0].content, undefined);
  await executeAction({ type: "send_channel", content: "[${servericon}][${boostcount}]" }, ctx);
  assert.equal(channel.sent[1].content, "[][0]");
});

test("executeAction tolerates channels without a name", async () => {
  const { ctx, channel } = actionCtx();
  delete channel.name;
  await executeAction({ type: "send_channel", content: "[${channelname}]" }, ctx);
  assert.equal(channel.sent[0].content, "[]");
});

test("executeAction posts to a specific channel only when it resolves to a text channel", async () => {
  const { ctx, guild } = actionCtx();
  const target = addChannel(guild, makeChannel({ guildId: guild.id }));
  const voice = addChannel(guild, makeChannel({ guildId: guild.id, textBased: false }));
  await executeAction({ type: "send_specific_channel", content: "hello" }, ctx);
  await executeAction({ type: "send_specific_channel", channelId: "missing", content: "hello" }, ctx);
  await executeAction({ type: "send_specific_channel", channelId: voice.id, content: "hello" }, ctx);
  assert.equal(target.sent.length + voice.sent.length, 0);
  await executeAction({ type: "send_specific_channel", channelId: target.id, content: "hello ${username}" }, ctx);
  await executeAction({ type: "send_specific_channel", channelId: target.id }, ctx);
  assert.equal(target.sent[0].content, `hello ${ctx.member.user.username}`);
  assert.equal(target.sent[1].content, undefined);
});

test("executeAction direct messages the member and ignores delivery failures", async () => {
  const { ctx, member } = actionCtx();
  await executeAction({ type: "dm_user", content: "psst" }, ctx);
  assert.deepEqual(member.send.mock.calls[0].arguments[0], { content: "psst" });
  member.send = mock.fn(async () => {
    throw new Error("DMs closed");
  });
  await executeAction({ type: "dm_user" }, ctx);
  assert.deepEqual(member.send.mock.calls[0].arguments[0], { content: undefined });
});

test("executeAction adds, removes, toggles and sets roles", async () => {
  const { ctx, guild, member } = actionCtx();
  const roleId = assignable(guild);
  await executeAction({ type: "add_role", roleId }, ctx);
  assert.deepEqual(member.roles.add.mock.calls[0].arguments, [roleId]);
  await executeAction({ type: "toggle_role", roleId }, ctx);
  assert.deepEqual(member.roles.remove.mock.calls[0].arguments, [roleId]);
  await executeAction({ type: "toggle_role", roleId }, ctx);
  assert.deepEqual(member.roles.add.mock.calls[1].arguments, [roleId]);
  await executeAction({ type: "remove_role", roleId }, ctx);
  assert.equal(member.roles.remove.mock.callCount(), 2);
  await executeAction({ type: "set_role", roleId }, ctx);
  assert.deepEqual(member.roles.set.mock.calls[0].arguments, [[roleId]]);
});

test("executeAction ignores role actions without a role and refuses roles the bot cannot assign", async () => {
  const warn = quiet("warn");
  const { ctx, guild, member } = actionCtx();
  for (const type of ["add_role", "remove_role", "toggle_role", "set_role"] as const) await executeAction({ type }, ctx);
  const managed = makeRole({ id: snow(), managed: true, guildId: guild.id });
  guild.roles.cache.set(managed.id, managed);
  await executeAction({ type: "add_role", roleId: managed.id }, ctx);
  assert.equal(member.roles.add.mock.callCount() + member.roles.remove.mock.callCount() + member.roles.set.mock.callCount(), 0);
  assert.match(String(warn.mock.calls[0].arguments[0]), /skipped role change in guild/);
  warn.mock.restore();
});

test("executeActions runs the actions in order", async () => {
  const { ctx, channel } = actionCtx();
  const order: string[] = [];
  channel.send = mock.fn(async (p: any) => {
    await flush();
    order.push(p.content);
  });
  await executeActions([{ type: "send_channel", content: "one" }, { type: "send_channel", content: "two" }], ctx);
  assert.deepEqual(order, ["one", "two"]);
  await executeActions([], ctx);
});

// ---------- componentRouter ----------

function component(guild: any, customId: string, over: any = {}): any {
  const member = makeMember({ guild, id: "clicker" });
  const channel = addChannel(guild, makeChannel({ guildId: guild.id }));
  return {
    customId,
    values: over.values ?? [],
    member,
    channel,
    replied: over.replied ?? false,
    deferred: over.deferred ?? false,
    reply: mock.fn(async (_p: unknown) => undefined),
    deferUpdate: over.deferUpdate ?? mock.fn(async () => undefined),
  };
}

const replied = (i: any) => i.reply.mock.calls[0].arguments[0].embeds[0].data.description;

test("handleComponentInteraction ignores custom ids that do not belong to templates", async () => {
  const guild = roleGuild();
  const it = component(guild, "something:1:2");
  await handleComponentInteraction(it);
  assert.equal(it.reply.mock.callCount() + it.deferUpdate.mock.callCount(), 0);
});

test("handleComponentInteraction tells the user when the template is gone", async () => {
  const guild = roleGuild();
  const it = component(guild, "tplbtn:987654:x");
  await handleComponentInteraction(it);
  assert.equal(replied(it), "❌ This component no longer exists.");
  assert.equal(it.reply.mock.calls[0].arguments[0].ephemeral, true);
});

test("handleComponentInteraction runs a button action and acknowledges the click", async () => {
  const guild = roleGuild();
  const t = upsertTemplate(guild.id, "buttons", { buttons: [{ id: "b1", label: "Go", style: "primary", action: { type: "send_channel", content: "clicked ${user}" } }] });
  const it = component(guild, `tplbtn:${t.id}:b1`);
  await handleComponentInteraction(it);
  assert.equal(it.channel.sent[0].content, "clicked <@clicker>");
  assert.equal(it.deferUpdate.mock.callCount(), 1);
});

test("handleComponentInteraction does not defer twice and swallows a failing acknowledgement", async () => {
  const guild = roleGuild();
  const t = upsertTemplate(guild.id, "twice", { buttons: [{ id: "b1", label: "Go", style: "primary", action: { type: "send_channel", content: "x" } }] });
  for (const state of [{ replied: true }, { deferred: true }]) {
    const it = component(guild, `tplbtn:${t.id}:b1`, state);
    await handleComponentInteraction(it);
    assert.equal(it.deferUpdate.mock.callCount(), 0);
  }
  const failing = component(guild, `tplbtn:${t.id}:b1`, {
    deferUpdate: mock.fn(async () => {
      throw new Error("expired");
    }),
  });
  await handleComponentInteraction(failing);
  assert.equal(failing.deferUpdate.mock.callCount(), 1);
});

test("handleComponentInteraction reports buttons without an action", async () => {
  const guild = roleGuild();
  const withButtons = upsertTemplate(guild.id, "one", { buttons: [{ id: "b1", label: "Go", style: "primary", action: { type: "send_channel" } }] });
  const none = upsertTemplate(guild.id, "none", {});
  for (const [id, button] of [[withButtons.id, "other"], [none.id, "b1"]] as const) {
    const it = component(guild, `tplbtn:${id}:${button}`);
    await handleComponentInteraction(it);
    assert.equal(replied(it), "❌ This component has no action configured.");
  }
});

test("handleComponentInteraction resolves select menu options by the chosen value", async () => {
  const guild = roleGuild();
  const t = upsertTemplate(guild.id, "menu", {
    selectMenu: { id: "m", placeholder: "pick", options: [{ id: "o1", label: "One", action: { type: "send_channel", content: "picked one" } }] },
  });
  const ok = component(guild, `tplsel:${t.id}:m`, { values: ["o1"] });
  await handleComponentInteraction(ok);
  assert.equal(ok.channel.sent[0].content, "picked one");
  const unknown = component(guild, `tplsel:${t.id}:m`, { values: ["zzz"] });
  await handleComponentInteraction(unknown);
  assert.equal(replied(unknown), "❌ This component has no action configured.");
  const noMenu = upsertTemplate(guild.id, "nomenu", {});
  const missing = component(guild, `tplsel:${noMenu.id}:m`, { values: ["o1"] });
  await handleComponentInteraction(missing);
  assert.equal(replied(missing), "❌ This component has no action configured.");
});

// ---------- logger ----------

test("logModuleEvent only posts when the category is enabled and the channel is a reachable text channel", async () => {
  const guild = roleGuild();
  const out = addChannel(guild, makeChannel({ guildId: guild.id }));
  await logModuleEvent(guild, "kick", "nothing configured");
  setLoggingChannel(guild.id, "kick", out.id, false);
  await logModuleEvent(guild, "kick", "disabled");
  setLoggingChannel(guild.id, "kick", null, true);
  await logModuleEvent(guild, "kick", "no channel");
  setLoggingChannel(guild.id, "kick", "unknown-channel", true);
  await logModuleEvent(guild, "kick", "unreachable channel");
  const voice = addChannel(guild, makeChannel({ guildId: guild.id, textBased: false }));
  setLoggingChannel(guild.id, "kick", voice.id, true);
  await logModuleEvent(guild, "kick", "voice channel");
  assert.equal(out.sent.length + voice.sent.length, 0);
});

test("logModuleEvent builds an embed with colour, title and fields", async () => {
  const guild = roleGuild();
  const out = addChannel(guild, makeChannel({ guildId: guild.id }));
  setLoggingChannel(guild.id, "kick", out.id, true);
  await logModuleEvent(guild, "kick", "plain");
  await logModuleEvent(guild, "kick", "rich", { title: "Title", color: 0x123456, fields: [{ name: "n", value: "v", inline: true }] });
  const [plain, rich] = out.sent.map((p: any) => p.embeds[0].data);
  assert.deepEqual([plain.description, plain.color, plain.title, plain.fields], ["plain", 0x5865f2, undefined, undefined]);
  assert.deepEqual([rich.description, rich.color, rich.title], ["rich", 0x123456, "Title"]);
  assert.deepEqual(rich.fields, [{ name: "n", value: "v", inline: true }]);
  assert.ok(rich.timestamp);
});

test("logModuleEvent swallows delivery failures", async () => {
  const guild = roleGuild();
  const out = addChannel(guild, makeChannel({ guildId: guild.id, send: mock.fn(async () => {
    throw new Error("missing access");
  }) }));
  setLoggingChannel(guild.id, "kick", out.id, true);
  await logModuleEvent(guild, "kick", "x");
  assert.equal(out.send.mock.callCount(), 1);
});

// ---------- role connections ----------

test("evaluateRoleConnectionsForMember grants and revokes main roles according to the conditions", async () => {
  const guild = roleGuild();
  const [a, b, mainAnd, mainOr, mainNot] = [1, 2, 3, 4, 5].map(() => assignable(guild));
  const conn = (mainRoleId: string, logic: "AND" | "OR", conditions: any[], enabled = true) =>
    createRoleConnection({ guildId: guild.id, mainRoleId, logic, conditions, enabled });
  conn(mainAnd, "AND", [{ roleId: a, has: true }, { roleId: b, has: true }]);
  conn(mainOr, "OR", [{ roleId: a, has: true }, { roleId: b, has: true }]);
  conn(mainNot, "AND", [{ roleId: a, has: false }]);

  const onlyA = makeMember({ guild, id: "only-a", roles: [a, mainAnd, mainNot] });
  await evaluateRoleConnectionsForMember(onlyA);
  assert.deepEqual(onlyA.roles.remove.mock.calls.map((c: any) => c.arguments[0]).sort(), [mainAnd, mainNot].sort());
  assert.deepEqual(onlyA.roles.add.mock.calls.map((c: any) => c.arguments[0]), [mainOr]);

  const both = makeMember({ guild, id: "both", roles: [a, b, mainAnd, mainOr] });
  await evaluateRoleConnectionsForMember(both);
  assert.equal(both.roles.add.mock.callCount() + both.roles.remove.mock.callCount(), 0);
});

test("evaluateRoleConnectionsForMember skips disabled connections and connections without conditions", async () => {
  const guild = roleGuild();
  const main = assignable(guild);
  createRoleConnection({ guildId: guild.id, mainRoleId: main, logic: "AND", conditions: [{ roleId: snow(), has: false }], enabled: false });
  createRoleConnection({ guildId: guild.id, mainRoleId: main, logic: "AND", conditions: [], enabled: true });
  const member = makeMember({ guild });
  await evaluateRoleConnectionsForMember(member);
  assert.equal(member.roles.add.mock.callCount() + member.roles.remove.mock.callCount(), 0);
});

test("evaluateRoleConnectionsForMember keeps going when a role change fails", async () => {
  const warn = quiet("warn");
  const guild = roleGuild();
  const first = assignable(guild);
  const second = assignable(guild);
  const trigger = snow();
  createRoleConnection({ guildId: guild.id, mainRoleId: first, logic: "AND", conditions: [{ roleId: trigger, has: false }], enabled: true });
  createRoleConnection({ guildId: guild.id, mainRoleId: second, logic: "AND", conditions: [{ roleId: trigger, has: true }], enabled: true });
  const member = makeMember({ guild, roles: [second] });
  member.roles.add = mock.fn(async () => {
    throw new Error("nope");
  });
  member.roles.remove = mock.fn(async () => {
    throw new Error("nope");
  });
  await evaluateRoleConnectionsForMember(member);
  assert.equal(member.roles.add.mock.callCount(), 1);
  assert.equal(member.roles.remove.mock.callCount(), 1);
  const stale = makeMember({ guild, roles: [first] });
  stale.roles.cache.set(trigger, { id: trigger, position: 0 });
  stale.roles.remove = member.roles.remove;
  await evaluateRoleConnectionsForMember(stale);
  assert.equal(stale.roles.remove.mock.callCount(), 2);
  warn.mock.restore();
});

// ---------- welcome dispatcher ----------

function welcome(guild: any, type: any, over: any = {}) {
  return createWelcomeMessage({ guildId: guild.id, type, channelId: over.channelId ?? null, isDm: over.isDm ?? false, content: over.content ?? { text: "hi ${user}" }, groupId: over.groupId ?? null, weight: over.weight ?? 1, settings: over.settings ?? {}, enabled: over.enabled ?? true });
}

test("sendWelcomeMessage posts enabled messages to their channel with variables and embeds", async () => {
  const guild = roleGuild({ name: "Acme" });
  const channel = addChannel(guild, makeChannel({ guildId: guild.id }));
  const member = makeMember({ guild, id: "w1" });
  welcome(guild, "join", { channelId: channel.id, content: { text: "Welcome ${user} to ${server}", embeds: [{ title: "T" }] } });
  welcome(guild, "join", { channelId: channel.id, content: { text: "off" }, enabled: false });
  welcome(guild, "join", { channelId: channel.id, content: { embeds: [{ title: "only embed" }] } });
  welcome(guild, "leave", { channelId: channel.id, content: { text: "other type" } });
  await sendWelcomeMessage(member, "join");
  assert.equal(channel.sent.length, 2);
  assert.deepEqual(channel.sent[0], { content: "Welcome <@w1> to Acme", embeds: [{ title: "T" }] });
  assert.deepEqual(channel.sent[1], { content: undefined, embeds: [{ title: "only embed" }] });
});

test("sendWelcomeMessage defaults to no embeds when the message has none", async () => {
  const guild = roleGuild();
  const channel = addChannel(guild, makeChannel({ guildId: guild.id }));
  welcome(guild, "join", { channelId: channel.id, content: { text: "x" } });
  await sendWelcomeMessage(makeMember({ guild }), "join");
  assert.deepEqual(channel.sent[0].embeds, []);
});

test("sendWelcomeMessage fills the role variables for role messages", async () => {
  const guild = roleGuild();
  const channel = addChannel(guild, makeChannel({ guildId: guild.id }));
  welcome(guild, "role", { channelId: channel.id, content: { text: "${rolename} ${role}" } });
  await sendWelcomeMessage(makeMember({ guild }), "role", { role: makeRole({ id: "r9", name: "VIP" }) });
  assert.equal(channel.sent[0].content, "VIP <@&r9>");
  await sendWelcomeMessage(makeMember({ guild }), "role");
  assert.equal(channel.sent[1].content, " ");
});

test("sendWelcomeMessage sends direct messages for DM messages and messages without a channel", async () => {
  const guild = roleGuild();
  welcome(guild, "join", { isDm: true, content: { text: "dm" } });
  welcome(guild, "join", { channelId: null, content: { text: "nochannel" } });
  const member = makeMember({ guild });
  await sendWelcomeMessage(member, "join");
  assert.deepEqual(member.send.mock.calls.map((c: any) => c.arguments[0].content), ["dm", "nochannel"]);
  member.send = mock.fn(async () => {
    throw new Error("closed");
  });
  await sendWelcomeMessage(member, "join");
  assert.equal(member.send.mock.callCount(), 2);
});

test("sendWelcomeMessage skips unreachable or non-text channels", async () => {
  const guild = roleGuild();
  const voice = addChannel(guild, makeChannel({ guildId: guild.id, textBased: false }));
  welcome(guild, "join", { channelId: "gone" });
  welcome(guild, "join", { channelId: voice.id });
  await sendWelcomeMessage(makeMember({ guild }), "join");
  assert.equal(voice.sent.length, 0);
});

test("sendWelcomeMessage deletes messages after their configured delay and tolerates failures", async () => {
  const guild = roleGuild();
  const channel = addChannel(guild, makeChannel({ guildId: guild.id }));
  welcome(guild, "join", { channelId: channel.id, settings: { deleteAfterSeconds: 10 } });
  const deleted: any[] = [];
  channel.send = mock.fn(async () => {
    const msg = { delete: mock.fn(async () => { throw new Error("gone"); }) };
    deleted.push(msg);
    return msg;
  });
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await sendWelcomeMessage(makeMember({ guild }), "join");
    assert.equal(deleted[0].delete.mock.callCount(), 0);
    mock.timers.tick(10_000);
    assert.equal(deleted[0].delete.mock.callCount(), 1);
    channel.send = mock.fn(async () => {
      throw new Error("no access");
    });
    await sendWelcomeMessage(makeMember({ guild }), "join");
    mock.timers.tick(10_000);
  } finally {
    mock.timers.reset();
  }
});

test("sendWelcomeMessage delays delivery when sendAfterSeconds is set", async () => {
  const guild = roleGuild();
  const channel = addChannel(guild, makeChannel({ guildId: guild.id }));
  welcome(guild, "join", { channelId: channel.id, settings: { sendAfterSeconds: 5 } });
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await sendWelcomeMessage(makeMember({ guild }), "join");
    assert.equal(channel.sent.length, 0);
    mock.timers.tick(5_000);
    await flush();
    assert.equal(channel.sent.length, 1);
  } finally {
    mock.timers.reset();
  }
});

test("sendWelcomeMessage honours the ignore rules", async () => {
  const guild = roleGuild();
  const channel = addChannel(guild, makeChannel({ guildId: guild.id }));
  welcome(guild, "join", { channelId: channel.id, settings: { ignoreBots: true } });
  welcome(guild, "join", { channelId: channel.id, settings: { ignoreUsers: ["muted-user"] } });
  welcome(guild, "join", { channelId: channel.id, settings: { waitForRulesScreening: true } });
  await sendWelcomeMessage(makeMember({ guild, bot: true, id: "a-bot" }), "join");
  assert.equal(channel.sent.length, 2);
  await sendWelcomeMessage(makeMember({ guild, id: "muted-user", pending: true }), "join");
  assert.equal(channel.sent.length, 3);
  await sendWelcomeMessage(makeMember({ guild, id: "regular", pending: false }), "join");
  assert.equal(channel.sent.length, 6);
});

test("sendWelcomeMessage applies the rules-screening check only to join messages", async () => {
  const guild = roleGuild();
  const channel = addChannel(guild, makeChannel({ guildId: guild.id }));
  welcome(guild, "leave", { channelId: channel.id, settings: { waitForRulesScreening: true } });
  await sendWelcomeMessage(makeMember({ guild, pending: true }), "leave");
  assert.equal(channel.sent.length, 1);
});

test("sendWelcomeMessage only thanks first time boosters when asked to", async () => {
  const guild = roleGuild();
  const channel = addChannel(guild, makeChannel({ guildId: guild.id }));
  welcome(guild, "boost", { channelId: channel.id, settings: { onlyFirstTimeBoost: true } });
  const member = makeMember({ guild, id: "booster" });
  await sendWelcomeMessage(member, "boost");
  await sendWelcomeMessage(member, "boost");
  assert.equal(channel.sent.length, 1);
  const plain = roleGuild();
  const plainChannel = addChannel(plain, makeChannel({ guildId: plain.id }));
  welcome(plain, "boost", { channelId: plainChannel.id });
  await sendWelcomeMessage(makeMember({ guild: plain, id: "booster" }), "boost");
  await sendWelcomeMessage(makeMember({ guild: plain, id: "booster" }), "boost");
  assert.equal(plainChannel.sent.length, 2);
});

test("sendWelcomeMessage requires a minimum membership duration for leave messages", async () => {
  const guild = roleGuild();
  const channel = addChannel(guild, makeChannel({ guildId: guild.id }));
  welcome(guild, "leave", { channelId: channel.id, settings: { requireMembershipDurationMs: 60_000 } });
  await sendWelcomeMessage(makeMember({ guild, joinedTimestamp: Date.now() - 1_000 }), "leave");
  assert.equal(channel.sent.length, 0);
  await sendWelcomeMessage(makeMember({ guild, joinedTimestamp: Date.now() - 120_000 }), "leave");
  assert.equal(channel.sent.length, 1);
  await sendWelcomeMessage(makeMember({ guild }), "leave");
  assert.equal(channel.sent.length, 2);
});

test("sendWelcomeMessage picks exactly one message per group and skips disabled group members", async () => {
  const guild = roleGuild();
  const channel = addChannel(guild, makeChannel({ guildId: guild.id }));
  for (const text of ["g-a", "g-b", "g-c"]) welcome(guild, "join", { channelId: channel.id, groupId: "greetings", content: { text }, weight: 5 });
  welcome(guild, "join", { channelId: channel.id, groupId: "greetings", content: { text: "g-off" }, enabled: false });
  welcome(guild, "join", { channelId: channel.id, groupId: "solo", content: { text: "solo" }, weight: 0 });
  welcome(guild, "join", { channelId: channel.id, content: { text: "single" } });
  await sendWelcomeMessage(makeMember({ guild }), "join");
  const texts = channel.sent.map((p: any) => p.content).sort();
  assert.equal(texts.length, 3);
  assert.ok(texts.includes("single") && texts.includes("solo"));
  assert.ok(texts.some((t: string) => t.startsWith("g-") && t !== "g-off"));
});

// ---------- join guard ----------

function guardUser(over: any = {}): any {
  return makeUser({ username: "alice", createdTimestamp: Date.now() - 400 * 24 * 3_600_000, avatar: "hash", ...over });
}

function guard(guild: any, patch: any = {}) {
  updateJoinGuardConfig(guild.id, {
    enabled: true,
    minAccountAgeHours: 0,
    blockDefaultAvatar: false,
    blockGeneratedName: false,
    flaggedNamePatterns: [],
    blockUnverifiedBots: false,
    action: "log_only",
    logChannelId: null,
    ...patch,
  });
}

test("runJoinGuard does nothing when disabled or when nothing is suspicious", async () => {
  const guild = roleGuild();
  const out = addChannel(guild, makeChannel({ guildId: guild.id }));
  setLoggingChannel(guild.id, "member_join", out.id, true);
  const member = makeMember({ guild, user: guardUser() });
  assert.equal(await runJoinGuard(member), false);
  guard(guild, { enabled: false, minAccountAgeHours: 10_000 });
  assert.equal(await runJoinGuard(member), false);
  guard(guild, { blockDefaultAvatar: true, blockGeneratedName: true, blockUnverifiedBots: true, flaggedNamePatterns: ["^zzz"] });
  assert.equal(await runJoinGuard(member), false);
  assert.equal(out.sent.length, 0);
});

test("runJoinGuard reports every reason it flags a member for", async () => {
  const guild = roleGuild();
  const out = addChannel(guild, makeChannel({ guildId: guild.id }));
  setLoggingChannel(guild.id, "member_join", out.id, true);
  guard(guild, {
    minAccountAgeHours: 48,
    blockDefaultAvatar: true,
    blockGeneratedName: true,
    blockUnverifiedBots: true,
    flaggedNamePatterns: ["(", "^user", "nomatch$"],
  });
  const bot = makeMember({ guild, id: "flagged", user: makeUser({ id: "flagged", username: "user12345", tag: "user12345#0", bot: true, avatar: null, createdTimestamp: Date.now() - 3_600_000 }) });
  assert.equal(await runJoinGuard(bot), false);
  const text = out.sent[0].embeds[0].data.description;
  assert.match(text, /^🛡️ Join Guard flagged <@flagged> \(`user12345#0`\): account age 1\.0h < 48h, default avatar, generated-looking username, unverified bot, username matches flagged pattern `\^user`\. Action: \*\*log_only\*\*\.$/);
  assert.ok(!text.includes("nomatch"));
});

test("runJoinGuard treats verified bots as legitimate", async () => {
  const guild = roleGuild();
  const out = addChannel(guild, makeChannel({ guildId: guild.id }));
  setLoggingChannel(guild.id, "member_join", out.id, true);
  guard(guild, { blockUnverifiedBots: true });
  const verified = makeMember({ guild, user: guardUser({ bot: true, flags: { has: (f: string) => f === "VerifiedBot" } }) });
  assert.equal(await runJoinGuard(verified), false);
  const unverified = makeMember({ guild, user: guardUser({ bot: true, flags: { has: () => false } }) });
  await runJoinGuard(unverified);
  const human = makeMember({ guild, user: guardUser() });
  await runJoinGuard(human);
  assert.equal(out.sent.length, 1);
});

test("runJoinGuard posts flags to the dedicated log channel when configured and tolerates problems", async () => {
  const guild = roleGuild();
  const dedicated = addChannel(guild, makeChannel({ guildId: guild.id }));
  const voice = addChannel(guild, makeChannel({ guildId: guild.id, textBased: false }));
  const broken = addChannel(guild, makeChannel({ guildId: guild.id, send: mock.fn(async () => { throw new Error("no access"); }) }));
  const member = makeMember({ guild, user: guardUser({ avatar: null }) });
  guard(guild, { blockDefaultAvatar: true, logChannelId: dedicated.id });
  await runJoinGuard(member);
  assert.match(dedicated.sent[0], /Join Guard flagged/);
  for (const logChannelId of [voice.id, "gone", broken.id]) {
    guard(guild, { blockDefaultAvatar: true, logChannelId });
    assert.equal(await runJoinGuard(member), false);
  }
  assert.equal(voice.sent.length, 0);
  assert.equal(broken.send.mock.callCount(), 1);
});

test("runJoinGuard kicks flagged members when the bot can", async () => {
  const guild = roleGuild();
  guard(guild, { blockDefaultAvatar: true, action: "kick" });
  const kickable = makeMember({ guild, user: guardUser({ avatar: null }) });
  assert.equal(await runJoinGuard(kickable), true);
  assert.deepEqual(kickable.kick.mock.calls[0].arguments, ["Join Guard"]);
  const protectedMember = makeMember({ guild, user: guardUser({ avatar: null }), kickable: false });
  assert.equal(await runJoinGuard(protectedMember), true);
  assert.equal(protectedMember.kick.mock.callCount(), 0);
  const failing = makeMember({ guild, user: guardUser({ avatar: null }), kick: mock.fn(async () => { throw new Error("hierarchy"); }) });
  assert.equal(await runJoinGuard(failing), true);
});

test("runJoinGuard bans flagged members when the bot can", async () => {
  const guild = roleGuild();
  guard(guild, { blockDefaultAvatar: true, action: "ban" });
  const bannable = makeMember({ guild, user: guardUser({ avatar: null }) });
  assert.equal(await runJoinGuard(bannable), true);
  assert.deepEqual(bannable.ban.mock.calls[0].arguments, [{ reason: "Join Guard" }]);
  const protectedMember = makeMember({ guild, user: guardUser({ avatar: null }), bannable: false });
  assert.equal(await runJoinGuard(protectedMember), true);
  assert.equal(protectedMember.ban.mock.callCount(), 0);
  const failing = makeMember({ guild, user: guardUser({ avatar: null }), ban: mock.fn(async () => { throw new Error("hierarchy"); }) });
  assert.equal(await runJoinGuard(failing), true);
});

test("runJoinGuard leaves the member alone for log-only and quarantine actions", async () => {
  const guild = roleGuild();
  for (const action of ["log_only", "quarantine_role"]) {
    guard(guild, { blockDefaultAvatar: true, action });
    const member = makeMember({ guild, user: guardUser({ avatar: null }) });
    assert.equal(await runJoinGuard(member), false);
    assert.equal(member.kick.mock.callCount() + member.ban.mock.callCount(), 0);
  }
});

