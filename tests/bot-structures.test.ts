import "./helpers/setup";
import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { ChannelType, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { applyArgsToBuilder, parsePrefixArgs, type ArgSpec } from "../src/bot/structures/args";
import { commandName, toSlashJSON } from "../src/bot/structures/command";
import { PrefixContext, SlashContext } from "../src/bot/structures/context";
import { BotClient } from "../src/bot/structures/botClient";
import { checkCooldown } from "../src/bot/utils/cooldowns";
import { COLORS, errorEmbed, infoEmbed, successEmbed } from "../src/bot/utils/embeds";
import { hasModuleAccess, isOwner, isServerManager } from "../src/bot/utils/permissions";
import { addRoleIfAssignable, automatedRoleDenial, removeRoleIfAssignable } from "../src/bot/utils/roleAssignment";
import { updateGuildConfig } from "../src/database/repositories/guildConfig";
import { env } from "../src/shared/env";
import { makeChannel, makeGuild, makeMember, makeRole, quiet, setMe } from "./helpers/botFakes";

const SNOW = "123456789012345678";
const SNOW2 = "223456789012345678";

// ---------- args: slash builder ----------

test("applyArgsToBuilder maps every arg type to the matching slash option", () => {
  const specs: ArgSpec[] = [
    { name: "s", description: "d", type: "string", required: true, choices: [{ name: "A", value: "a" }] },
    { name: "rest", description: "d", type: "string-rest" },
    { name: "i", description: "d", type: "integer", minValue: 1, maxValue: 9 },
    { name: "i2", description: "d", type: "integer" },
    { name: "n", description: "d", type: "number" },
    { name: "b", description: "d", type: "boolean" },
    { name: "u", description: "d", type: "user" },
    { name: "r", description: "d", type: "role" },
    { name: "c", description: "d", type: "channel" },
  ];
  const json: any = applyArgsToBuilder(new SlashCommandBuilder().setName("x").setDescription("y"), specs).toJSON();
  const byName = Object.fromEntries(json.options.map((o: any) => [o.name, o]));
  assert.equal(json.options.length, 9);
  assert.equal(byName.s.required, true);
  assert.deepEqual(byName.s.choices.map((c: any) => [c.name, c.value]), [["A", "a"]]);
  assert.equal(byName.rest.required, false);
  assert.equal(byName.i.min_value, 1);
  assert.equal(byName.i.max_value, 9);
  assert.equal(byName.i2.min_value, undefined);
  assert.equal(byName.n.type, 10);
  assert.equal(byName.b.type, 5);
  assert.equal(byName.u.type, 6);
  assert.equal(byName.r.type, 8);
  assert.deepEqual(byName.c.channel_types, [
    ChannelType.GuildText,
    ChannelType.GuildVoice,
    ChannelType.GuildAnnouncement,
    ChannelType.PublicThread,
  ]);
});

test("applyArgsToBuilder with no args leaves the builder without options", () => {
  const json: any = applyArgsToBuilder(new SlashCommandBuilder().setName("x").setDescription("y")).toJSON();
  assert.equal(json.options.length, 0);
});

// ---------- args: prefix parsing ----------

function prefixFixture() {
  const guild = makeGuild();
  const role = makeRole({ id: SNOW });
  const channel = makeChannel({ id: SNOW });
  const target = makeMember({ guild, id: SNOW });
  guild.roles.cache.set(role.id, role);
  guild.channels.cache.set(channel.id, channel);
  const message: any = { guild };
  return { guild, role, channel, target, message };
}

test("parsePrefixArgs reports a missing required argument", async () => {
  const { message } = prefixFixture();
  const res = await parsePrefixArgs(message, [], [{ name: "reason", description: "d", type: "string", required: true }]);
  assert.equal(res.ok, false);
  assert.equal(res.error, "Missing required argument: `reason`");
});

test("parsePrefixArgs sets absent optional arguments to null", async () => {
  const { message } = prefixFixture();
  const res = await parsePrefixArgs(message, [], [{ name: "opt", description: "d", type: "integer" }]);
  assert.deepEqual(res, { ok: true, values: { opt: null } });
});

test("parsePrefixArgs joins the remaining tokens for string-rest", async () => {
  const { message } = prefixFixture();
  const res = await parsePrefixArgs(message, ["12", "hello", "big", "world"], [
    { name: "n", description: "d", type: "integer" },
    { name: "text", description: "d", type: "string-rest" },
  ]);
  assert.deepEqual(res.values, { n: 12, text: "hello big world" });
});

test("parsePrefixArgs lets the last required string swallow the rest of the line", async () => {
  const { message } = prefixFixture();
  const res = await parsePrefixArgs(message, ["a", "b", "c"], [{ name: "t", description: "d", type: "string", required: true }]);
  assert.equal(res.values.t, "a b c");
});

test("parsePrefixArgs takes one token for a non-last or optional string", async () => {
  const { message } = prefixFixture();
  const res = await parsePrefixArgs(message, ["a", "b"], [
    { name: "first", description: "d", type: "string", required: true },
    { name: "second", description: "d", type: "string" },
  ]);
  assert.deepEqual(res.values, { first: "a", second: "b" });
});

test("parsePrefixArgs parses integers, numbers and booleans", async () => {
  const { message } = prefixFixture();
  const specs: ArgSpec[] = [
    { name: "i", description: "d", type: "integer" },
    { name: "n", description: "d", type: "number" },
    { name: "yes", description: "d", type: "boolean" },
    { name: "no", description: "d", type: "boolean" },
  ];
  const res = await parsePrefixArgs(message, ["7", "2.5", "YES", "nope"], specs);
  assert.deepEqual(res.values, { i: 7, n: 2.5, yes: true, no: false });
});

test("parsePrefixArgs rejects non numeric integers and numbers", async () => {
  const { message } = prefixFixture();
  const bad = await parsePrefixArgs(message, ["x"], [{ name: "i", description: "d", type: "integer" }]);
  assert.equal(bad.error, "`i` must be a whole number.");
  const bad2 = await parsePrefixArgs(message, ["x"], [{ name: "n", description: "d", type: "number" }]);
  assert.equal(bad2.error, "`n` must be a number.");
});

test("parsePrefixArgs resolves users from mentions and raw ids", async () => {
  const { message, target } = prefixFixture();
  const spec: ArgSpec[] = [{ name: "u", description: "d", type: "user" }];
  assert.equal((await parsePrefixArgs(message, [`<@${SNOW}>`], spec)).values.u, target.user);
  assert.equal((await parsePrefixArgs(message, [`<@!${SNOW}>`], spec)).values.u, target.user);
  assert.equal((await parsePrefixArgs(message, [SNOW], spec)).values.u, target.user);
});

test("parsePrefixArgs rejects tokens that are not mentions or ids", async () => {
  const { message } = prefixFixture();
  const res = await parsePrefixArgs(message, ["nobody"], [{ name: "u", description: "d", type: "user" }]);
  assert.equal(res.error, "`u` must be a user mention or ID.");
});

test("parsePrefixArgs reports an unknown member for user args", async () => {
  const { message } = prefixFixture();
  const res = await parsePrefixArgs(message, [SNOW2], [{ name: "u", description: "d", type: "user" }]);
  assert.equal(res.error, "Could not find a member for `u`.");
});

test("parsePrefixArgs resolves roles from the cache or by fetching", async () => {
  const { message, guild, role } = prefixFixture();
  const spec: ArgSpec[] = [{ name: "r", description: "d", type: "role" }];
  assert.equal((await parsePrefixArgs(message, [`<@&${SNOW}>`], spec)).values.r, role);
  const remote = makeRole({ id: SNOW2 });
  guild.roles.fetch = async (id: string) => (id === SNOW2 ? remote : null);
  assert.equal((await parsePrefixArgs(message, [SNOW2], spec)).values.r, remote);
});

test("parsePrefixArgs reports an unknown role, including when fetch throws", async () => {
  const { message, guild } = prefixFixture();
  const spec: ArgSpec[] = [{ name: "r", description: "d", type: "role" }];
  assert.equal((await parsePrefixArgs(message, [SNOW2], spec)).error, "Could not find a role for `r`.");
  guild.roles.fetch = async () => {
    throw new Error("boom");
  };
  assert.equal((await parsePrefixArgs(message, [SNOW2], spec)).error, "Could not find a role for `r`.");
});

test("parsePrefixArgs resolves channels from the cache or by fetching and reports unknown ones", async () => {
  const { message, guild, channel } = prefixFixture();
  const spec: ArgSpec[] = [{ name: "c", description: "d", type: "channel" }];
  assert.equal((await parsePrefixArgs(message, [`<#${SNOW}>`], spec)).values.c, channel);
  const remote = makeChannel({ id: SNOW2 });
  guild.channels.fetch = async (id: string) => {
    if (id === SNOW2) return remote;
    throw new Error("Unknown Channel");
  };
  assert.equal((await parsePrefixArgs(message, [SNOW2], spec)).values.c, remote);
  assert.equal((await parsePrefixArgs(message, ["323456789012345678"], spec)).error, "Could not find a channel for `c`.");
});

// ---------- command ----------

test("toSlashJSON returns the builder JSON of a slash-only command", () => {
  const data = new SlashCommandBuilder().setName("ping").setDescription("Pong");
  const command: any = { kind: "slash", data, category: "x", execute: async () => undefined };
  assert.equal(toSlashJSON(command).name, "ping");
  assert.equal(commandName(command), "ping");
});

test("toSlashJSON builds a simple command with args and default permissions", () => {
  const command: any = {
    kind: "simple",
    name: "kick",
    description: "Kick",
    category: "mod",
    args: [{ name: "u", description: "d", type: "user", required: true }],
    requiredPermissions: [PermissionFlagsBits.KickMembers],
    execute: async () => undefined,
  };
  const json: any = toSlashJSON(command);
  assert.equal(json.name, "kick");
  assert.equal(json.options.length, 1);
  assert.equal(json.default_member_permissions, String(PermissionFlagsBits.KickMembers));
  assert.equal(commandName(command), "kick");
});

test("toSlashJSON builds a simple command without args or permissions", () => {
  const json: any = toSlashJSON({ kind: "simple", name: "hi", description: "Hi", category: "x", execute: async () => undefined } as any);
  assert.equal(json.options.length, 0);
  assert.equal(json.default_member_permissions, undefined);
});

// ---------- context ----------

function slashInteraction(over: any = {}) {
  const options = {
    getString: () => "str",
    getInteger: () => 4,
    getNumber: () => 1.5,
    getBoolean: () => true,
    getUser: () => "user",
    getMember: () => "member",
    getRole: () => "role",
    getChannel: () => "channel",
    getSubcommand: () => "sub",
    ...over.options,
  };
  return {
    client: "client",
    guild: "guild",
    channel: "chan",
    member: "mem",
    user: "usr",
    deferred: false,
    replied: false,
    reply: mock.fn(async (_p: unknown) => undefined),
    followUp: mock.fn(async (_p: unknown) => "followed"),
    fetchReply: mock.fn(async () => "fetched"),
    ...over,
    options,
  };
}

test("SlashContext exposes the interaction identity and option getters", () => {
  const ctx = new SlashContext(slashInteraction() as any);
  assert.equal(ctx.isSlash, true);
  assert.deepEqual([ctx.client, ctx.guild, ctx.channel, ctx.member, ctx.user], ["client", "guild", "chan", "mem", "usr"]);
  assert.deepEqual([ctx.getString("a"), ctx.getInteger("a"), ctx.getNumber("a"), ctx.getBoolean("a")], ["str", 4, 1.5, true]);
  assert.deepEqual(
    [ctx.getUser("a"), ctx.getMember("a"), ctx.getRole("a"), ctx.getChannel("a"), ctx.getSubcommand()],
    ["user", "member", "role", "channel", "sub"],
  );
});

test("SlashContext.getSubcommand returns null when the command has no subcommand", () => {
  const ctx = new SlashContext(
    slashInteraction({
      options: {
        getSubcommand: () => {
          throw new Error("none");
        },
      },
    }) as any,
  );
  assert.equal(ctx.getSubcommand(), null);
});

test("SlashContext.reply replies first, fetches the reply and swallows fetch failures", async () => {
  const it = slashInteraction();
  const ctx = new SlashContext(it as any);
  assert.equal(await ctx.reply("hello"), "fetched");
  assert.deepEqual(it.reply.mock.calls[0].arguments[0], { content: "hello" });

  const failing = slashInteraction({
    fetchReply: async () => {
      throw new Error("gone");
    },
  });
  assert.equal(await new SlashContext(failing as any).reply({ content: "x" }), null);
});

test("SlashContext.reply uses followUp once the interaction was replied or deferred", async () => {
  for (const state of [{ replied: true }, { deferred: true }]) {
    const it = slashInteraction(state);
    assert.equal(await new SlashContext(it as any).reply("again"), "followed");
    assert.deepEqual(it.followUp.mock.calls[0].arguments[0], { content: "again" });
    assert.equal(it.reply.mock.callCount(), 0);
  }
});

test("PrefixContext exposes message identity and typed value getters", () => {
  const guild = makeGuild();
  const member = makeMember({ guild });
  const role = makeRole();
  const channel = makeChannel();
  const message = { client: "cl", guild, channel, member, author: member.user, reply: mock.fn(async (_p: unknown) => "sent") };
  const ctx = new PrefixContext(message as any, {
    s: "text",
    i: 7.9,
    b: false,
    u: member.user,
    m: member,
    r: role,
    c: channel,
    __subcommand: "add",
  });
  assert.equal(ctx.isSlash, false);
  assert.deepEqual([ctx.client, ctx.guild, ctx.channel, ctx.member, ctx.user], ["cl", guild, channel, member, member.user]);
  assert.deepEqual([ctx.getString("s"), ctx.getInteger("i"), ctx.getNumber("i"), ctx.getBoolean("b")], ["text", 7, 7.9, false]);
  assert.deepEqual([ctx.getUser("u"), ctx.getMember("m"), ctx.getRole("r"), ctx.getChannel("c")], [member.user, member, role, channel]);
  assert.equal(ctx.getSubcommand(), "add");
});

test("PrefixContext getters return null for missing or mistyped values", () => {
  const ctx = new PrefixContext({} as any, { s: 1, i: "x", b: "x", u: "x", m: "x", r: "x" });
  assert.deepEqual([ctx.getString("s"), ctx.getInteger("i"), ctx.getNumber("i"), ctx.getBoolean("b")], [null, null, null, null]);
  assert.deepEqual([ctx.getUser("u"), ctx.getMember("m"), ctx.getRole("r"), ctx.getChannel("zzz"), ctx.getSubcommand()], [null, null, null, null, null]);
});

test("PrefixContext.reply strips ephemeral and never pings the replied user", async () => {
  const reply = mock.fn(async (_p: unknown) => "sent");
  const ctx = new PrefixContext({ reply } as any, {});
  assert.equal(await ctx.reply({ content: "a", ephemeral: true }), "sent");
  assert.deepEqual(reply.mock.calls[0].arguments[0], { content: "a", allowedMentions: { repliedUser: false } });
  await ctx.reply("plain");
  assert.deepEqual(reply.mock.calls[1].arguments[0], { content: "plain", allowedMentions: { repliedUser: false } });
});

// ---------- BotClient ----------

test("BotClient owns every guild unless it is excluded", () => {
  const client = new BotClient();
  assert.equal(client.isBranded, false);
  assert.equal(client.ownsGuild("g1"), true);
  client.excludedGuildIds = new Set(["g1"]);
  assert.equal(client.ownsGuild("g1"), false);
  assert.equal(client.ownsGuild("g2"), true);
  void client.destroy();
});

test("a branded BotClient only owns its branded guilds", () => {
  const client = new BotClient(true);
  client.brandedGuildIds = new Set(["g1"]);
  assert.equal(client.isBranded, true);
  assert.equal(client.ownsGuild("g1"), true);
  assert.equal(client.ownsGuild("g2"), false);
  void client.destroy();
});

// ---------- utils ----------

test("checkCooldown never throttles when the cooldown is zero or negative", () => {
  const client = new BotClient();
  assert.equal(checkCooldown(client, "k", "u", 0), 0);
  assert.equal(checkCooldown(client, "k", "u", -3), 0);
  assert.equal(client.cooldowns.size, 0);
  void client.destroy();
});

test("checkCooldown throttles repeated use and releases after the window", () => {
  const client = new BotClient();
  let now = 1_000_000;
  const spy = mock.method(Date, "now", () => now);
  assert.equal(checkCooldown(client, "k", "u", 10), 0);
  now += 4_000;
  assert.equal(checkCooldown(client, "k", "u", 10), 6);
  assert.equal(checkCooldown(client, "k", "other", 10), 0);
  now += 6_000;
  assert.equal(checkCooldown(client, "k", "u", 10), 0);
  spy.mock.restore();
  void client.destroy();
});

test("embed helpers prefix the description and use the matching colour", () => {
  assert.equal(successEmbed("ok").data.description, "✅ ok");
  assert.equal(successEmbed("ok").data.color, COLORS.success);
  assert.equal(errorEmbed("no").data.description, "❌ no");
  assert.equal(errorEmbed("no").data.color, COLORS.error);
  assert.equal(infoEmbed("fyi").data.description, "fyi");
  assert.equal(infoEmbed("fyi").data.color, COLORS.info);
});

test("isServerManager accepts Administrator, Manage Server and configured manager roles", () => {
  const guild = makeGuild({ id: "900000000000000001" });
  updateGuildConfig(guild.id, { managerRoleIds: ["mgr"] });
  assert.equal(isServerManager(makeMember({ guild, permissions: PermissionFlagsBits.Administrator })), true);
  assert.equal(isServerManager(makeMember({ guild, permissions: PermissionFlagsBits.ManageGuild })), true);
  assert.equal(isServerManager(makeMember({ guild, roles: ["mgr"] })), true);
  assert.equal(isServerManager(makeMember({ guild, roles: ["other"] })), false);
});

test("hasModuleAccess honours managers, per-user and per-role advanced permissions", () => {
  const guild = makeGuild({ id: "900000000000000002" });
  const alice = makeMember({ guild, id: "alice", roles: ["modrole"] });
  const bob = makeMember({ guild, id: "bob" });
  updateGuildConfig(guild.id, {
    advancedPermissions: [
      { targetId: "alice", type: "user", modules: ["logging"] },
      { targetId: "modrole", type: "role", modules: ["automod"] },
    ],
  });
  assert.equal(hasModuleAccess(makeMember({ guild, permissions: PermissionFlagsBits.Administrator }), "x"), true);
  assert.equal(hasModuleAccess(alice, "logging"), true);
  assert.equal(hasModuleAccess(alice, "automod"), true);
  assert.equal(hasModuleAccess(alice, "welcome"), false);
  assert.equal(hasModuleAccess(bob, "logging"), false);
});

test("isOwner checks the configured owner ids", () => {
  env.ownerIds.push("owner-1");
  assert.equal(isOwner("owner-1"), true);
  assert.equal(isOwner("someone"), false);
});

// ---------- roleAssignment ----------

function roleFixture(roleOver: any = {}, meOver: any = {}) {
  const guild = makeGuild({ id: "900000000000000003", ownerId: "the-owner" });
  const botRole = makeRole({ id: "botrole", position: 10, guildId: guild.id });
  const target = makeRole({ id: SNOW, position: 3, guildId: guild.id, ...roleOver });
  guild.roles.cache.set(target.id, target);
  const me = makeMember({ guild, id: "bot", roles: [botRole], permissions: PermissionFlagsBits.ManageRoles, ...meOver });
  setMe(guild, me);
  return { guild, target, me };
}

test("automatedRoleDenial rejects ids that are not snowflakes and unknown roles", async () => {
  const { guild } = roleFixture();
  assert.equal(await automatedRoleDenial(guild, "abc"), "That role does not exist in this server.");
  assert.equal(await automatedRoleDenial(guild, SNOW2), "That role does not exist in this server.");
  guild.roles.fetch = async () => {
    throw new Error("x");
  };
  assert.equal(await automatedRoleDenial(guild, SNOW2), "That role does not exist in this server.");
});

test("automatedRoleDenial passes an assignable role and refuses managed ones", async () => {
  const { guild } = roleFixture();
  assert.equal(await automatedRoleDenial(guild, SNOW), null);
  const managed = roleFixture({ managed: true });
  assert.match((await automatedRoleDenial(managed.guild, SNOW))!, /Managed roles/);
});

test("automatedRoleDenial refuses when the bot cannot manage roles", async () => {
  const { guild } = roleFixture({}, { permissions: 0n });
  assert.match((await automatedRoleDenial(guild, SNOW))!, /Manage Roles/);
});

test("automatedRoleDenial fetches the bot member when it is not cached and fails closed without it", async () => {
  const { guild, me } = roleFixture();
  guild.members.me = undefined;
  guild.members.fetchedMe = me;
  assert.equal(await automatedRoleDenial(guild, SNOW), null);
  guild.members.fetchedMe = undefined;
  assert.match((await automatedRoleDenial(guild, SNOW))!, /Manage Roles/);
});

test("automatedRoleDenial enforces that the configuring actor outranks the role", async () => {
  const { guild } = roleFixture();
  const low = makeMember({ guild, id: "low", roles: [makeRole({ id: "lowr", position: 2 })] });
  const high = makeMember({ guild, id: "high", roles: [makeRole({ id: "highr", position: 5 })] });
  const owner = makeMember({ guild, id: "the-owner" });
  assert.equal(await automatedRoleDenial(guild, SNOW, low), "You can only configure roles below your highest role.");
  assert.equal(await automatedRoleDenial(guild, SNOW, high), null);
  assert.equal(await automatedRoleDenial(guild, SNOW, owner), null);
});

test("addRoleIfAssignable adds assignable roles and skips denied ones with a warning", async () => {
  const warn = quiet("warn");
  const { guild } = roleFixture();
  const member = makeMember({ guild, id: "m1" });
  assert.equal(await addRoleIfAssignable(member, SNOW), true);
  assert.deepEqual(member.roles.add.mock.calls[0].arguments, [SNOW]);
  assert.equal(await addRoleIfAssignable(member, "nope"), false);
  assert.equal(member.roles.add.mock.callCount(), 1);
  assert.match(String(warn.mock.calls[0].arguments[0]), /skipped role add/);
  warn.mock.restore();
});

test("removeRoleIfAssignable removes assignable roles and skips denied ones with a warning", async () => {
  const warn = quiet("warn");
  const { guild } = roleFixture();
  const member = makeMember({ guild, id: "m2", roles: [SNOW] });
  assert.equal(await removeRoleIfAssignable(member, SNOW), true);
  assert.deepEqual(member.roles.remove.mock.calls[0].arguments, [SNOW]);
  assert.equal(await removeRoleIfAssignable(member, "nope"), false);
  assert.equal(member.roles.remove.mock.callCount(), 1);
  assert.match(String(warn.mock.calls[0].arguments[0]), /skipped role remove/);
  warn.mock.restore();
});
