import "./helpers/setup";
import assert from "node:assert/strict";
import test, { after, mock } from "node:test";
import { ActivityType, PermissionFlagsBits } from "discord.js";
import { BotClient } from "../src/bot/structures/botClient";
import { addLoggingIgnore, setLoggingChannel } from "../src/database/repositories/logging";
import { addJoinRole } from "../src/database/repositories/joinRoles";
import { createRoleConnection } from "../src/database/repositories/roleConnections";
import { addReactionRoleEntry, createReactionRoleMessage } from "../src/database/repositories/reactionRoles";
import { createWelcomeMessage } from "../src/database/repositories/welcome";
import { updateJoinGuardConfig } from "../src/database/repositories/automod";
import { updateBrandingConfig } from "../src/database/repositories/branding";
import { addPrefix } from "../src/database/repositories/guildConfig";
import { upsertCustomCommand, upsertDefaultCommandSettings } from "../src/database/repositories/commands";
import { env } from "../src/shared/env";
import channelCreate from "../src/bot/events/channelCreate";
import channelDelete from "../src/bot/events/channelDelete";
import channelUpdate from "../src/bot/events/channelUpdate";
import guildBanAdd from "../src/bot/events/guildBanAdd";
import guildBanRemove from "../src/bot/events/guildBanRemove";
import guildMemberAdd from "../src/bot/events/guildMemberAdd";
import guildMemberRemove from "../src/bot/events/guildMemberRemove";
import guildMemberUpdate from "../src/bot/events/guildMemberUpdate";
import interactionCreate from "../src/bot/events/interactionCreate";
import messageCreate from "../src/bot/events/messageCreate";
import messageDelete from "../src/bot/events/messageDelete";
import messageReactionAdd from "../src/bot/events/messageReactionAdd";
import messageReactionRemove from "../src/bot/events/messageReactionRemove";
import messageUpdate from "../src/bot/events/messageUpdate";
import ready from "../src/bot/events/ready";
import roleCreate from "../src/bot/events/roleCreate";
import roleDelete from "../src/bot/events/roleDelete";
import roleUpdate from "../src/bot/events/roleUpdate";
import voiceStateUpdate from "../src/bot/events/voiceStateUpdate";
import { addChannel, flush, makeChannel, makeGuild, makeMember, makeMessage, makeRole, makeUser, quiet, setMe, snow } from "./helpers/botFakes";

const clients: BotClient[] = [];
after(() => {
  for (const c of clients) void c.destroy();
});

function makeClient(botId = "bot-user"): BotClient {
  const client = new BotClient();
  Object.defineProperty(client, "user", { value: { id: botId, tag: "Bot#0001" }, configurable: true });
  clients.push(client);
  return client;
}

function foreignClient(guild: any): BotClient {
  const client = makeClient();
  client.excludedGuildIds.add(guild.id);
  return client;
}

function newGuild(over: any = {}): any {
  return makeGuild({ id: snow(), ...over });
}

/** Enables logging for `category` into a fresh text channel and returns that channel. */
function logTo(guild: any, category: any): any {
  const channel = addChannel(guild, makeChannel({ guildId: guild.id }));
  setLoggingChannel(guild.id, category, channel.id, true);
  return channel;
}

const logged = (channel: any, i = 0): string => channel.sent[i].embeds[0].data.description;

/** Guild whose bot member may assign roles below position 10. */
function roleGuild(): any {
  const guild = newGuild({ ownerId: "the-owner" });
  setMe(guild, makeMember({ guild, id: "bot-user", roles: [makeRole({ id: snow(), position: 10, guildId: guild.id })], permissions: PermissionFlagsBits.ManageRoles }));
  return guild;
}

function assignable(guild: any, position = 3): string {
  const role = makeRole({ id: snow(), position, guildId: guild.id });
  guild.roles.cache.set(role.id, role);
  return role.id;
}

// ---------- simple logging events ----------

test("channelCreate logs new channels only for guilds the instance owns", async () => {
  const guild = newGuild();
  const out = logTo(guild, "channel_create");
  const channel = makeChannel({ id: "c-1", name: "general", guild });
  Object.defineProperty(channel, "guild", { value: guild });
  await channelCreate.execute(foreignClient(guild), channel);
  assert.equal(out.sent.length, 0);
  await channelCreate.execute(makeClient(), channel);
  assert.equal(logged(out), "📁 Channel created: general (`c-1`)");
});

test("channelDelete ignores channels without a guild and foreign guilds, and logs the rest", async () => {
  const guild = newGuild();
  const out = logTo(guild, "channel_delete");
  const channel: any = { id: "c-2", name: "old", guild };
  await channelDelete.execute(makeClient(), { id: "dm" } as any);
  await channelDelete.execute(foreignClient(guild), channel);
  assert.equal(out.sent.length, 0);
  await channelDelete.execute(makeClient(), channel);
  assert.equal(logged(out), "🗑️ Channel deleted: old (`c-2`)");
});

test("channelUpdate logs only renames in owned guilds", async () => {
  const guild = newGuild();
  const out = logTo(guild, "channel_update");
  const renamed: any = { id: "c-3", name: "new", guild };
  await channelUpdate.execute(makeClient(), { id: "c-3", name: "old" } as any, { id: "dm" } as any);
  await channelUpdate.execute(foreignClient(guild), { id: "c-3", name: "old" } as any, renamed);
  await channelUpdate.execute(makeClient(), { id: "c-3", name: "new" } as any, renamed);
  assert.equal(out.sent.length, 0);
  await channelUpdate.execute(makeClient(), { id: "c-3", name: "old" } as any, renamed);
  assert.equal(logged(out), "✏️ Channel renamed: `old` → `new`");
  await channelUpdate.execute(makeClient(), { id: "c-4" } as any, renamed);
  assert.equal(logged(out, 1), "✏️ Channel renamed: `c-4` → `new`");
});

test("guildBanAdd and guildBanRemove log bans and unbans for owned guilds", async () => {
  const guild = newGuild();
  const added = logTo(guild, "ban_add");
  const removed = logTo(guild, "ban_remove");
  const ban = { guild, user: { id: "u9", tag: "bad#0" } } as any;
  await guildBanAdd.execute(foreignClient(guild), ban);
  await guildBanRemove.execute(foreignClient(guild), ban);
  assert.equal(added.sent.length + removed.sent.length, 0);
  await guildBanAdd.execute(makeClient(), ban);
  await guildBanRemove.execute(makeClient(), ban);
  assert.equal(logged(added), "🔨 <@u9> (`bad#0`) was banned.");
  assert.equal(logged(removed), "🕊️ <@u9> (`bad#0`) was unbanned.");
});

test("role events log creation, deletion and meaningful updates only", async () => {
  const guild = newGuild();
  const created = logTo(guild, "role_create");
  const deleted = logTo(guild, "role_delete");
  const updated = logTo(guild, "role_update");
  const role = (over: any = {}) => ({ ...makeRole({ id: "r1", name: "Mods" }), guild, ...over });
  await roleCreate.execute(foreignClient(guild), role());
  await roleDelete.execute(foreignClient(guild), role());
  await roleUpdate.execute(foreignClient(guild), role(), role({ name: "Other" }));
  assert.equal(created.sent.length + deleted.sent.length + updated.sent.length, 0);

  const client = makeClient();
  await roleCreate.execute(client, role());
  await roleDelete.execute(client, role());
  assert.equal(logged(created), "🎭 Role created: **Mods** (`r1`)");
  assert.equal(logged(deleted), "🗑️ Role deleted: **Mods** (`r1`)");

  await roleUpdate.execute(client, role(), role());
  assert.equal(updated.sent.length, 0);
  await roleUpdate.execute(client, role(), role({ name: "Admins" }));
  await roleUpdate.execute(client, role(), role({ permissions: { bitfield: 8n } }));
  await roleUpdate.execute(client, role(), role({ color: 5 }));
  assert.equal(updated.sent.length, 3);
  assert.equal(logged(updated), "✏️ Role updated: **Mods** → **Admins**");
});

test("voiceStateUpdate logs joins, leaves and moves and ignores everything else", async () => {
  const guild = newGuild();
  const out = logTo(guild, "voice_state");
  const member = makeMember({ guild, id: "vm" });
  const state = (channelId: string | null, m: any = member) => ({ guild, member: m, channelId });
  const client = makeClient();
  await voiceStateUpdate.execute(foreignClient(guild), state(null) as any, state("v1") as any);
  await voiceStateUpdate.execute(client, state(null) as any, state("v1", null) as any);
  await voiceStateUpdate.execute(client, state("v1") as any, state("v1") as any);
  await voiceStateUpdate.execute(client, state(null) as any, state(null) as any);
  assert.equal(out.sent.length, 0);
  await voiceStateUpdate.execute(client, state(null) as any, state("v1") as any);
  await voiceStateUpdate.execute(client, state("v1") as any, state(null) as any);
  await voiceStateUpdate.execute(client, state("v1") as any, state("v2") as any);
  assert.equal(logged(out, 0), "🔊 <@vm> joined voice channel <#v1>.");
  assert.equal(logged(out, 1), "🔇 <@vm> left voice channel <#v1>.");
  assert.equal(logged(out, 2), "🔀 <@vm> moved voice channels: <#v1> → <#v2>.");
});

test("messageDelete logs deleted messages unless they are bot, foreign, DM or ignored", async () => {
  const guild = newGuild();
  const out = logTo(guild, "message_delete");
  const channel = makeChannel({ guildId: guild.id });
  const author = makeUser({ id: "au" });
  const msg = (over: any = {}) => ({ ...makeMessage({ guild, channel, author }), content: "hello", ...over });
  const client = makeClient();
  await messageDelete.execute(client, msg({ inGuild: () => false }));
  await messageDelete.execute(foreignClient(guild), msg());
  await messageDelete.execute(client, msg({ author: makeUser({ bot: true }) }));
  assert.equal(out.sent.length, 0);

  addLoggingIgnore(guild.id, "channel", "ignored-channel");
  addLoggingIgnore(guild.id, "user", "ignored-user");
  await messageDelete.execute(client, msg({ channelId: "ignored-channel" }));
  await messageDelete.execute(client, msg({ author: makeUser({ id: "ignored-user" }) }));
  assert.equal(out.sent.length, 0);

  await messageDelete.execute(client, msg());
  assert.match(logged(out), /Message by <@au> deleted in <#\d+>:\nhello/);
  assert.equal(out.sent[0].embeds[0].data.title, "Message Delete");
});

test("messageDelete falls back for uncached content and unknown authors and truncates long content", async () => {
  const guild = newGuild();
  const out = logTo(guild, "message_delete");
  const client = makeClient();
  const base = makeMessage({ guild });
  await messageDelete.execute(client, { ...base, author: null, content: "" } as any);
  assert.equal(logged(out), `🗑️ Message by <@unknown> deleted in <#${base.channelId}>:\n*(no cached content - message was not in the bot's cache)*`);
  await messageDelete.execute(client, { ...base, author: makeUser({ id: "au" }), content: "x".repeat(1500) } as any);
  assert.ok(logged(out, 1).endsWith(`:\n${"x".repeat(1000)}`));
});

test("messageUpdate logs content edits with truncated before and after text", async () => {
  const guild = newGuild();
  const out = logTo(guild, "message_edit");
  const channel = makeChannel({ guildId: guild.id });
  const author = makeUser({ id: "au" });
  const update = (over: any = {}) => ({ ...makeMessage({ guild, channel, author }), content: "after", ...over });
  const client = makeClient();
  await messageUpdate.execute(client, { content: "before" } as any, update({ inGuild: () => false }));
  await messageUpdate.execute(foreignClient(guild), { content: "before" } as any, update());
  await messageUpdate.execute(client, { content: "before" } as any, update({ author: makeUser({ bot: true }) }));
  await messageUpdate.execute(client, { content: "after" } as any, update());
  addLoggingIgnore(guild.id, "channel", "ignored-channel");
  await messageUpdate.execute(client, { content: "before" } as any, update({ channelId: "ignored-channel" }));
  assert.equal(out.sent.length, 0);

  await messageUpdate.execute(client, { content: "before" } as any, update());
  assert.equal(
    logged(out),
    `✏️ Message by <@au> edited in <#${channel.id}> ([jump](https://discord.com/channels/x/y/z)):\n**Before:** before\n**After:** after`,
  );
  assert.equal(out.sent[0].embeds[0].data.title, "Message Edit");

  await messageUpdate.execute(client, { content: undefined } as any, update({ content: "y".repeat(800) }));
  assert.ok(logged(out, 1).includes("**Before:** *(uncached)*"));
  assert.ok(logged(out, 1).endsWith(`**After:** ${"y".repeat(500)}`));
});

// ---------- ready ----------

function readyClient(over: any = {}) {
  const client = makeClient();
  const setPresence = mock.fn((_p: unknown) => undefined);
  Object.defineProperty(client, "user", { value: { tag: "Bot#0001", setPresence }, configurable: true });
  if (over.branded) {
    Object.defineProperty(client, "isBranded", { value: true });
    client.brandedGuildIds = over.guildIds === undefined ? null : new Set(over.guildIds);
  }
  return { client, setPresence };
}

test("ready sets the default watching presence on the main instance", () => {
  const log = quiet("log");
  const { client, setPresence } = readyClient();
  ready.execute(client, client as any);
  assert.deepEqual(setPresence.mock.calls[0].arguments[0], {
    status: "online",
    activities: [{ name: "s!help | dashboard.sapph.local", type: ActivityType.Watching }],
  });
  assert.match(String(log.mock.calls[0].arguments[0]), /Main instance ready as Bot#0001/);
  log.mock.restore();
});

test("ready uses the custom status of a branded instance when one is configured", () => {
  const log = quiet("log");
  const guildId = snow();
  updateBrandingConfig(guildId, { botStatusText: "Serving Acme" });
  const { client, setPresence } = readyClient({ branded: true, guildIds: [guildId] });
  ready.execute(client, client as any);
  assert.equal(setPresence.mock.callCount(), 1);
  assert.deepEqual(setPresence.mock.calls[0].arguments[0], {
    status: "online",
    activities: [{ name: "Serving Acme", type: ActivityType.Custom }],
  });
  assert.match(String(log.mock.calls[0].arguments[0]), /Branded instance ready/);
  log.mock.restore();
});

test("ready leaves a branded instance without status text or guilds without a presence", () => {
  const log = quiet("log");
  const plain = readyClient({ branded: true, guildIds: [snow()] });
  ready.execute(plain.client, plain.client as any);
  const noGuilds = readyClient({ branded: true, guildIds: [] });
  ready.execute(noGuilds.client, noGuilds.client as any);
  assert.equal(plain.setPresence.mock.callCount() + noGuilds.setPresence.mock.callCount(), 0);
  log.mock.restore();
});

// ---------- member events ----------

test("guildMemberAdd does nothing for guilds owned by another instance", async () => {
  const guild = roleGuild();
  const roleId = assignable(guild);
  addJoinRole({ guildId: guild.id, roleId, delaySeconds: 0, requiresRulesScreening: false, isBotRole: false, userId: null });
  const member = makeMember({ guild });
  await guildMemberAdd.execute(foreignClient(guild), member);
  assert.equal(member.roles.add.mock.callCount(), 0);
});

test("guildMemberAdd applies the join roles that match the member kind", async () => {
  const guild = roleGuild();
  const [humanRole, botRole, personalRole, otherPersonalRole, screenedRole, brokenRole] = [1, 2, 3, 4, 5, 6].map(() => assignable(guild));
  const add = (roleId: string, over: any = {}) =>
    addJoinRole({ guildId: guild.id, roleId, delaySeconds: 0, requiresRulesScreening: false, isBotRole: false, userId: null, ...over });
  add(humanRole);
  add(botRole, { isBotRole: true });
  add(personalRole, { userId: "member-1" });
  add(otherPersonalRole, { userId: "someone-else" });
  add(screenedRole, { requiresRulesScreening: true });
  add(brokenRole);
  const log = quiet("log");

  const human = makeMember({ guild, id: "member-1", pending: true });
  human.roles.add = mock.fn(async (rid: string) => {
    if (rid === brokenRole) throw new Error("cannot add");
  });
  await guildMemberAdd.execute(makeClient(), human);
  assert.deepEqual(human.roles.add.mock.calls.map((c: any) => c.arguments[0]).sort(), [humanRole, personalRole, brokenRole].sort());

  const bot = makeMember({ guild, id: "bot-member", bot: true });
  await guildMemberAdd.execute(makeClient(), bot);
  assert.deepEqual(bot.roles.add.mock.calls.map((c: any) => c.arguments[0]), [botRole]);

  const screened = makeMember({ guild, id: "member-2", pending: false });
  await guildMemberAdd.execute(makeClient(), screened);
  assert.ok(screened.roles.add.mock.calls.some((c: any) => c.arguments[0] === screenedRole));
  log.mock.restore();
});

test("guildMemberAdd delays join roles that have a delay", async () => {
  const guild = roleGuild();
  const roleId = assignable(guild);
  addJoinRole({ guildId: guild.id, roleId, delaySeconds: 30, requiresRulesScreening: false, isBotRole: false, userId: null });
  const member = makeMember({ guild });
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await guildMemberAdd.execute(makeClient(), member);
    assert.equal(member.roles.add.mock.callCount(), 0);
    mock.timers.tick(29_000);
    await flush();
    assert.equal(member.roles.add.mock.callCount(), 0);
    mock.timers.tick(1_000);
    await flush();
    assert.deepEqual(member.roles.add.mock.calls[0].arguments, [roleId]);
  } finally {
    mock.timers.reset();
  }
});

test("guildMemberAdd logs the join and stops when Join Guard actions the member", async () => {
  const guild = roleGuild();
  const out = logTo(guild, "member_join");
  const roleId = assignable(guild);
  addJoinRole({ guildId: guild.id, roleId, delaySeconds: 0, requiresRulesScreening: false, isBotRole: false, userId: null });
  const member = makeMember({ guild, id: "joiner", user: makeUser({ id: "joiner", tag: "joiner#1" }) });
  await guildMemberAdd.execute(makeClient(), member);
  assert.equal(logged(out), "📥 <@joiner> (`joiner#1`) joined the server.");
  assert.equal(member.roles.add.mock.callCount(), 1);

  updateJoinGuardConfig(guild.id, { enabled: true, action: "kick", minAccountAgeHours: 100000, logChannelId: null });
  const young = makeMember({ guild, id: "young", user: makeUser({ id: "young", createdTimestamp: Date.now() }) });
  await guildMemberAdd.execute(makeClient(), young);
  assert.equal(young.kick.mock.callCount(), 1);
  assert.equal(young.roles.add.mock.callCount(), 0);
});

test("guildMemberAdd keeps processing when Join Guard itself fails", async () => {
  const guild = roleGuild();
  const roleId = assignable(guild);
  addJoinRole({ guildId: guild.id, roleId, delaySeconds: 0, requiresRulesScreening: false, isBotRole: false, userId: null });
  updateJoinGuardConfig(guild.id, { enabled: true, action: "log_only", minAccountAgeHours: 100000, logChannelId: snow() });
  guild.channels.fetch = () => {
    throw new Error("guard exploded");
  };
  const errors = quiet("error");
  const member = makeMember({ guild, user: makeUser({ createdTimestamp: Date.now() }) });
  await guildMemberAdd.execute(makeClient(), member);
  assert.equal(errors.mock.calls[0].arguments[0], "[joinGuard]");
  assert.equal(member.roles.add.mock.callCount(), 1);
  errors.mock.restore();
});

test("guildMemberAdd reports welcome and role connection failures without aborting", async () => {
  const guild = roleGuild();
  createWelcomeMessage({ guildId: guild.id, type: "join", channelId: snow(), isDm: false, content: { text: "hi" }, groupId: null, weight: 1, settings: {}, enabled: true });
  createRoleConnection({ guildId: guild.id, mainRoleId: snow(), logic: "AND", conditions: [{ roleId: snow(), has: true }], enabled: true });
  guild.channels.fetch = () => {
    throw new Error("channel lookup failed");
  };
  const member = makeMember({ guild });
  member.roles.cache.has = () => {
    throw new Error("cache failure");
  };
  const errors = quiet("error");
  await guildMemberAdd.execute(makeClient(), member);
  assert.deepEqual(errors.mock.calls.map((c) => c.arguments[0]), ["[welcome:join]", "[roleConnections]"]);
  errors.mock.restore();
});

test("guildMemberAdd sends the welcome message and applies role connections", async () => {
  const guild = roleGuild();
  const channel = addChannel(guild, makeChannel({ guildId: guild.id }));
  createWelcomeMessage({ guildId: guild.id, type: "join", channelId: channel.id, isDm: false, content: { text: "Welcome ${user}!" }, groupId: null, weight: 1, settings: {}, enabled: true });
  const triggerRole = assignable(guild);
  const mainRole = assignable(guild);
  createRoleConnection({ guildId: guild.id, mainRoleId: mainRole, logic: "AND", conditions: [{ roleId: triggerRole, has: false }], enabled: true });
  const member = makeMember({ guild, id: "newbie" });
  await guildMemberAdd.execute(makeClient(), member);
  assert.equal(channel.sent[0].content, "Welcome <@newbie>!");
  assert.deepEqual(member.roles.add.mock.calls[0].arguments, [mainRole]);
});

test("guildMemberRemove logs departures and sends the leave message unless ignored or foreign", async () => {
  const guild = newGuild();
  const out = logTo(guild, "member_leave");
  const welcome = addChannel(guild, makeChannel({ guildId: guild.id }));
  createWelcomeMessage({ guildId: guild.id, type: "leave", channelId: welcome.id, isDm: false, content: { text: "Bye ${username}" }, groupId: null, weight: 1, settings: {}, enabled: true });
  const member = makeMember({ guild, user: makeUser({ id: "leaver", username: "lee", tag: "lee#1" }) });
  await guildMemberRemove.execute(foreignClient(guild), member);
  assert.equal(out.sent.length, 0);
  addLoggingIgnore(guild.id, "user", "ignored-leaver");
  await guildMemberRemove.execute(makeClient(), makeMember({ guild, user: makeUser({ id: "ignored-leaver" }) }));
  assert.equal(out.sent.length, 0);
  assert.equal(welcome.sent.length, 0);

  await guildMemberRemove.execute(makeClient(), member);
  assert.equal(logged(out), "📤 <@leaver> (`lee#1`) left the server.");
  assert.equal(welcome.sent[0].content, "Bye lee");
});

test("guildMemberRemove reports a failing leave message", async () => {
  const guild = newGuild();
  createWelcomeMessage({ guildId: guild.id, type: "leave", channelId: snow(), isDm: false, content: { text: "bye" }, groupId: null, weight: 1, settings: {}, enabled: true });
  guild.channels.fetch = () => {
    throw new Error("nope");
  };
  const errors = quiet("error");
  await guildMemberRemove.execute(makeClient(), makeMember({ guild }));
  assert.equal(errors.mock.calls[0].arguments[0], "[welcome:leave]");
  errors.mock.restore();
});

test("guildMemberUpdate ignores foreign guilds and ignored users", async () => {
  const guild = newGuild();
  const out = logTo(guild, "member_update");
  const oldM = makeMember({ guild, id: "um1" });
  const newM = makeMember({ guild, id: "um1", roles: [snow()], register: false });
  await guildMemberUpdate.execute(foreignClient(guild), oldM, newM);
  addLoggingIgnore(guild.id, "user", "um1");
  await guildMemberUpdate.execute(makeClient(), oldM, newM);
  assert.equal(out.sent.length, 0);
});

test("guildMemberUpdate logs boosts and sends the boost welcome", async () => {
  const guild = newGuild();
  const out = logTo(guild, "member_update");
  const welcome = addChannel(guild, makeChannel({ guildId: guild.id }));
  createWelcomeMessage({ guildId: guild.id, type: "boost", channelId: welcome.id, isDm: false, content: { text: "Thanks ${user}" }, groupId: null, weight: 1, settings: {}, enabled: true });
  const oldM = makeMember({ guild, id: "booster" });
  const newM = makeMember({ guild, id: "booster", premiumSince: new Date(), register: false });
  await guildMemberUpdate.execute(makeClient(), oldM, newM);
  assert.equal(welcome.sent[0].content, "Thanks <@booster>");
  assert.equal(logged(out), "💎 <@booster> started boosting the server.");

  const stillBoosting = makeMember({ guild, id: "booster", premiumSince: new Date(), register: false });
  await guildMemberUpdate.execute(makeClient(), stillBoosting, newM);
  assert.equal(out.sent.length, 1);
});

test("guildMemberUpdate reports a failing boost welcome and still logs the boost", async () => {
  const guild = newGuild();
  const out = logTo(guild, "member_update");
  createWelcomeMessage({ guildId: guild.id, type: "boost", channelId: snow(), isDm: false, content: { text: "x" }, groupId: null, weight: 1, settings: {}, enabled: true });
  const realFetch = guild.channels.fetch;
  guild.channels.fetch = (id: string) => {
    if (id === out.id) return realFetch(id);
    throw new Error("nope");
  };
  const errors = quiet("error");
  const oldM = makeMember({ guild, id: "b2" });
  const newM = makeMember({ guild, id: "b2", premiumSince: new Date(), register: false });
  await guildMemberUpdate.execute(makeClient(), oldM, newM);
  assert.equal(errors.mock.calls[0].arguments[0], "[welcome:boost]");
  assert.equal(out.sent.length, 1);
  errors.mock.restore();
});

test("guildMemberUpdate logs role changes, greets new roles and re-evaluates role connections", async () => {
  const guild = roleGuild();
  const out = logTo(guild, "member_update");
  const welcome = addChannel(guild, makeChannel({ guildId: guild.id }));
  const gained = makeRole({ id: snow(), name: "Gained", position: 2, guildId: guild.id });
  const lost = makeRole({ id: snow(), name: "Lost", position: 2, guildId: guild.id });
  const kept = makeRole({ id: snow(), name: "Kept", position: 2, guildId: guild.id });
  createWelcomeMessage({ guildId: guild.id, type: "role", channelId: welcome.id, isDm: false, content: { text: "Got ${rolename}" }, groupId: null, weight: 1, settings: {}, enabled: true });
  const mainRole = assignable(guild);
  guild.roles.cache.set(gained.id, gained);
  createRoleConnection({ guildId: guild.id, mainRoleId: mainRole, logic: "OR", conditions: [{ roleId: gained.id, has: true }], enabled: true });

  const client = makeClient();
  const oldM = makeMember({ guild, id: "rm", roles: [kept, lost] });
  const newM = makeMember({ guild, id: "rm", roles: [kept, gained], register: false });
  await guildMemberUpdate.execute(client, oldM, newM);
  assert.equal(logged(out), "🔧 Roles updated for <@rm>: +Gained -Lost");
  assert.equal(welcome.sent.length, 1);
  assert.deepEqual(newM.roles.add.mock.calls[0].arguments, [mainRole]);

  const onlyAdded = makeMember({ guild, id: "rm", roles: [kept, gained], register: false });
  await guildMemberUpdate.execute(client, makeMember({ guild, id: "rm", roles: [kept], register: false }), onlyAdded);
  assert.equal(logged(out, 1), "🔧 Roles updated for <@rm>: +Gained");
  await guildMemberUpdate.execute(client, makeMember({ guild, id: "rm", roles: [kept, lost], register: false }), makeMember({ guild, id: "rm", roles: [kept], register: false }));
  assert.equal(logged(out, 2), "🔧 Roles updated for <@rm>: -Lost");

  await guildMemberUpdate.execute(client, makeMember({ guild, id: "rm", roles: [kept], register: false }), makeMember({ guild, id: "rm", roles: [kept], register: false }));
  assert.equal(out.sent.length, 3);
});

test("guildMemberUpdate reports failing role connections and role welcomes", async () => {
  const guild = newGuild();
  const out = logTo(guild, "member_update");
  createWelcomeMessage({ guildId: guild.id, type: "role", channelId: snow(), isDm: false, content: { text: "x" }, groupId: null, weight: 1, settings: {}, enabled: true });
  createRoleConnection({ guildId: guild.id, mainRoleId: snow(), logic: "AND", conditions: [{ roleId: snow(), has: true }], enabled: true });
  const realFetch = guild.channels.fetch;
  guild.channels.fetch = (id: string) => {
    if (id === out.id) return realFetch(id);
    throw new Error("nope");
  };
  const oldM = makeMember({ guild, id: "rf" });
  const newM = makeMember({ guild, id: "rf", roles: [makeRole({ id: snow(), name: "New" })], register: false });
  newM.roles.cache.has = () => {
    throw new Error("cache failure");
  };
  const errors = quiet("error");
  await guildMemberUpdate.execute(makeClient(), oldM, newM);
  assert.deepEqual(errors.mock.calls.map((c) => c.arguments[0]), ["[roleConnections]", "[welcome:role]"]);
  assert.equal(out.sent.length, 1);
  errors.mock.restore();
});

// ---------- reaction roles ----------

function reactionFixture(opts: any = {}) {
  const guild = roleGuild();
  const roleId = assignable(guild);
  const messageId = snow();
  const config = createReactionRoleMessage({ guildId: guild.id, messageId, channelId: snow(), ...opts });
  const extraRoleId = assignable(guild);
  const entry = addReactionRoleEntry(config.id, "🎉", roleId, opts.removeRoleIds ?? []);
  const member = makeMember({ guild, id: "reactor", roles: opts.memberRoles ?? [] });
  const remove = mock.fn(async (_id: string) => {
    if (opts.removeFails) throw new Error("cannot remove reaction");
  });
  const reaction: any = {
    message: { id: messageId, guildId: guild.id, guild, inGuild: () => opts.inGuild ?? true },
    emoji: opts.emoji ?? { id: null, name: "🎉" },
    users: { remove },
  };
  return { guild, roleId, extraRoleId, entry, member, reaction, remove, user: { id: "reactor", bot: false }, config };
}

test("messageReactionAdd ignores bots, DMs, foreign guilds, unknown messages and unknown members", async () => {
  const f = reactionFixture();
  await messageReactionAdd.execute(makeClient(), f.reaction, { id: "x", bot: true } as any, {} as any);
  await messageReactionAdd.execute(makeClient(), { ...f.reaction, message: { ...f.reaction.message, inGuild: () => false } }, f.user as any, {} as any);
  await messageReactionAdd.execute(foreignClient(f.guild), f.reaction, f.user as any, {} as any);
  await messageReactionAdd.execute(makeClient(), { ...f.reaction, message: { ...f.reaction.message, id: snow() } }, f.user as any, {} as any);
  await messageReactionAdd.execute(makeClient(), f.reaction, { id: "stranger", bot: false } as any, {} as any);
  assert.equal(f.member.roles.add.mock.callCount(), 0);
  assert.equal(f.remove.mock.callCount(), 0);
});

test("messageReactionAdd grants the role and removes the roles the entry replaces", async () => {
  const guild = roleGuild();
  const replaced = assignable(guild);
  const f = reactionFixture({ removeRoleIds: [] });
  addReactionRoleEntry(f.config.id, "🔥", f.roleId, [replaced]);
  const member = makeMember({ guild: f.guild, id: "swap", roles: [] });
  f.guild.roles.cache.set(replaced, makeRole({ id: replaced, position: 3, guildId: f.guild.id }));
  member.roles.cache.set(replaced, { id: replaced, position: 0 });
  await messageReactionAdd.execute(makeClient(), { ...f.reaction, emoji: { id: null, name: "🔥" } }, { id: "swap", bot: false } as any, {} as any);
  assert.deepEqual(member.roles.add.mock.calls[0].arguments, [f.roleId]);
  assert.deepEqual(member.roles.remove.mock.calls[0].arguments, [replaced]);
  assert.equal(f.remove.mock.callCount(), 0);
});

test("messageReactionAdd matches custom emoji by id and ignores unmapped emoji", async () => {
  const f = reactionFixture();
  addReactionRoleEntry(f.config.id, "555", f.extraRoleId);
  await messageReactionAdd.execute(makeClient(), { ...f.reaction, emoji: { id: "555", name: "custom" } }, f.user as any, {} as any);
  assert.deepEqual(f.member.roles.add.mock.calls[0].arguments, [f.extraRoleId]);
  await messageReactionAdd.execute(makeClient(), { ...f.reaction, emoji: { id: null, name: "🙈" } }, f.user as any, {} as any);
  await messageReactionAdd.execute(makeClient(), { ...f.reaction, emoji: { id: null, name: null } }, f.user as any, {} as any);
  assert.equal(f.member.roles.add.mock.callCount(), 1);
  assert.equal(f.remove.mock.callCount(), 0);
});

test("messageReactionAdd removes the reaction when role lists or the role limit block the member", async () => {
  const black = reactionFixture({ blacklistRoleIds: ["banned-role"], memberRoles: ["banned-role"] });
  await messageReactionAdd.execute(makeClient(), black.reaction, black.user as any, {} as any);
  assert.equal(black.remove.mock.callCount(), 1);
  assert.equal(black.member.roles.add.mock.callCount(), 0);

  const whiteOut = reactionFixture({ whitelistRoleIds: ["vip"], memberRoles: [] });
  await messageReactionAdd.execute(makeClient(), whiteOut.reaction, whiteOut.user as any, {} as any);
  assert.equal(whiteOut.remove.mock.callCount(), 1);

  const whiteIn = reactionFixture({ whitelistRoleIds: ["vip"], memberRoles: ["vip"] });
  await messageReactionAdd.execute(makeClient(), whiteIn.reaction, whiteIn.user as any, {} as any);
  assert.equal(whiteIn.remove.mock.callCount(), 0);
  assert.equal(whiteIn.member.roles.add.mock.callCount(), 1);

  const limited = reactionFixture({ maxRolesPerUser: 1 });
  addReactionRoleEntry(limited.config.id, "🚀", limited.extraRoleId);
  limited.member.roles.cache.set(limited.extraRoleId, { id: limited.extraRoleId, position: 0 });
  await messageReactionAdd.execute(makeClient(), limited.reaction, limited.user as any, {} as any);
  assert.equal(limited.remove.mock.callCount(), 1);
  assert.equal(limited.member.roles.add.mock.callCount(), 0);

  const holding = reactionFixture({ maxRolesPerUser: 1 });
  holding.member.roles.cache.set(holding.roleId, { id: holding.roleId, position: 0 });
  await messageReactionAdd.execute(makeClient(), holding.reaction, holding.user as any, {} as any);
  assert.equal(holding.remove.mock.callCount(), 0);

  const unlimitedEmoji = reactionFixture({ maxRolesPerUser: 1 });
  await messageReactionAdd.execute(makeClient(), { ...unlimitedEmoji.reaction, emoji: { id: null, name: "🙈" } }, unlimitedEmoji.user as any, {} as any);
  assert.equal(unlimitedEmoji.remove.mock.callCount(), 0);
});

test("messageReactionAdd removes the reaction when the role cannot be assigned", async () => {
  const f = reactionFixture();
  f.guild.roles.cache.get(f.roleId).managed = true;
  const warn = quiet("warn");
  await messageReactionAdd.execute(makeClient(), f.reaction, f.user as any, {} as any);
  assert.equal(f.remove.mock.callCount(), 1);
  assert.equal(f.member.roles.add.mock.callCount(), 0);

  const g = reactionFixture();
  g.member.roles.add = mock.fn(async () => {
    throw new Error("discord says no");
  });
  await messageReactionAdd.execute(makeClient(), g.reaction, g.user as any, {} as any);
  assert.equal(g.remove.mock.callCount(), 1);
  warn.mock.restore();
});

test("messageReactionAdd survives failures while removing the reaction or the replaced roles", async () => {
  const warn = quiet("warn");
  const blocked = reactionFixture({ blacklistRoleIds: ["banned-role"], memberRoles: ["banned-role"], removeFails: true });
  await messageReactionAdd.execute(makeClient(), blocked.reaction, blocked.user as any, {} as any);
  assert.equal(blocked.remove.mock.callCount(), 1);

  const reversed = reactionFixture({ mode: "reversed", removeFails: true });
  reversed.guild.roles.cache.get(reversed.roleId).managed = true;
  await messageReactionAdd.execute(makeClient(), reversed.reaction, reversed.user as any, {} as any);
  assert.equal(reversed.remove.mock.callCount(), 1);

  const normal = reactionFixture({ removeFails: true });
  normal.guild.roles.cache.get(normal.roleId).managed = true;
  await messageReactionAdd.execute(makeClient(), normal.reaction, normal.user as any, {} as any);
  assert.equal(normal.remove.mock.callCount(), 1);

  const swap = reactionFixture();
  addReactionRoleEntry(swap.config.id, "🔁", swap.roleId, [swap.extraRoleId]);
  swap.member.roles.remove = mock.fn(async () => {
    throw new Error("cannot remove role");
  });
  await messageReactionAdd.execute(makeClient(), { ...swap.reaction, emoji: { id: null, name: "🔁" } }, swap.user as any, {} as any);
  assert.equal(swap.member.roles.remove.mock.callCount(), 1);
  assert.equal(swap.remove.mock.callCount(), 0);
  warn.mock.restore();
});

test("messageReactionAdd in reversed mode takes the role away and drops the reaction when that fails", async () => {
  const f = reactionFixture({ mode: "reversed", memberRoles: [] });
  f.member.roles.cache.set(f.roleId, { id: f.roleId, position: 0 });
  await messageReactionAdd.execute(makeClient(), f.reaction, f.user as any, {} as any);
  assert.deepEqual(f.member.roles.remove.mock.calls[0].arguments, [f.roleId]);
  assert.equal(f.remove.mock.callCount(), 0);

  const g = reactionFixture({ mode: "reversed" });
  g.member.roles.remove = mock.fn(async () => {
    throw new Error("nope");
  });
  await messageReactionAdd.execute(makeClient(), g.reaction, g.user as any, {} as any);
  assert.equal(g.remove.mock.callCount(), 1);
});

test("messageReactionRemove grants or revokes the role depending on the mode", async () => {
  const normal = reactionFixture();
  normal.member.roles.cache.set(normal.roleId, { id: normal.roleId, position: 0 });
  await messageReactionRemove.execute(makeClient(), normal.reaction, normal.user as any, {} as any);
  assert.deepEqual(normal.member.roles.remove.mock.calls[0].arguments, [normal.roleId]);

  const reversed = reactionFixture({ mode: "reversed" });
  await messageReactionRemove.execute(makeClient(), reversed.reaction, reversed.user as any, {} as any);
  assert.deepEqual(reversed.member.roles.add.mock.calls[0].arguments, [reversed.roleId]);
});

test("messageReactionRemove tolerates role failures and matches custom emoji by id", async () => {
  const f = reactionFixture();
  f.member.roles.remove = mock.fn(async () => {
    throw new Error("nope");
  });
  await messageReactionRemove.execute(makeClient(), f.reaction, f.user as any, {} as any);
  assert.equal(f.member.roles.remove.mock.callCount(), 1);

  const r = reactionFixture({ mode: "reversed" });
  r.member.roles.add = mock.fn(async () => {
    throw new Error("nope");
  });
  await messageReactionRemove.execute(makeClient(), r.reaction, r.user as any, {} as any);
  assert.equal(r.member.roles.add.mock.callCount(), 1);

  const c = reactionFixture();
  addReactionRoleEntry(c.config.id, "777", c.extraRoleId);
  c.member.roles.cache.set(c.extraRoleId, { id: c.extraRoleId, position: 0 });
  await messageReactionRemove.execute(makeClient(), { ...c.reaction, emoji: { id: "777", name: "x" } }, c.user as any, {} as any);
  assert.deepEqual(c.member.roles.remove.mock.calls[0].arguments, [c.extraRoleId]);
});

test("messageReactionRemove ignores bots, DMs, foreign guilds, unknown messages, unmapped emoji and unknown members", async () => {
  const f = reactionFixture();
  await messageReactionRemove.execute(makeClient(), f.reaction, { id: "x", bot: true } as any, {} as any);
  await messageReactionRemove.execute(makeClient(), { ...f.reaction, message: { ...f.reaction.message, inGuild: () => false } }, f.user as any, {} as any);
  await messageReactionRemove.execute(foreignClient(f.guild), f.reaction, f.user as any, {} as any);
  await messageReactionRemove.execute(makeClient(), { ...f.reaction, message: { ...f.reaction.message, id: snow() } }, f.user as any, {} as any);
  await messageReactionRemove.execute(makeClient(), { ...f.reaction, emoji: { id: null, name: null } }, f.user as any, {} as any);
  await messageReactionRemove.execute(makeClient(), f.reaction, { id: "stranger", bot: false } as any, {} as any);
  assert.equal(f.member.roles.remove.mock.callCount() + f.member.roles.add.mock.callCount(), 0);
});

// ---------- interactionCreate ----------

function slashInteraction(guild: any, over: any = {}): any {
  const member = over.member ?? makeMember({ guild, id: "invoker" });
  return {
    inCachedGuild: () => over.cached ?? true,
    isChatInputCommand: () => over.kind === undefined || over.kind === "chat",
    isButton: () => over.kind === "button",
    isStringSelectMenu: () => over.kind === "select",
    guildId: guild.id,
    commandName: over.commandName ?? "demo",
    channelId: over.channelId ?? "chan-1",
    user: member.user,
    member,
    deferred: over.deferred ?? false,
    replied: over.replied ?? false,
    customId: over.customId,
    channel: makeChannel({ guildId: guild.id }),
    reply: over.reply ?? mock.fn(async (_p: unknown) => undefined),
    followUp: mock.fn(async (_p: unknown) => undefined),
    deferUpdate: mock.fn(async () => undefined),
  };
}

function simpleCommand(over: any = {}) {
  return { kind: "simple", name: "demo", description: "d", category: "x", execute: mock.fn(async (_ctx: unknown) => undefined), ...over } as any;
}

const replyText = (it: any): string => it.reply.mock.calls[0].arguments[0].embeds[0].data.description;

async function runSlash(guild: any, command: any, over: any = {}, client?: BotClient) {
  const c = client ?? makeClient();
  if (command) c.commands.set(command.kind === "slash" ? command.data.name : command.name, command);
  const interaction = slashInteraction(guild, { commandName: command ? (command.kind === "slash" ? command.data.name : command.name) : "missing", ...over });
  await interactionCreate.execute(c, interaction);
  return interaction;
}

test("interactionCreate ignores interactions outside cached guilds, from foreign guilds and for unknown commands", async () => {
  const guild = newGuild();
  assert.equal((await runSlash(guild, simpleCommand(), { cached: false })).reply.mock.callCount(), 0);
  const foreign = foreignClient(guild);
  const cmd = simpleCommand();
  assert.equal((await runSlash(guild, cmd, {}, foreign)).reply.mock.callCount(), 0);
  assert.equal(cmd.execute.mock.callCount(), 0);
  const unknown = await runSlash(guild, null);
  assert.equal(unknown.reply.mock.callCount(), 0);
});

test("interactionCreate runs simple commands through a SlashContext and slash commands with the raw interaction", async () => {
  const guild = newGuild();
  const simple = simpleCommand();
  await runSlash(guild, simple);
  assert.equal(simple.execute.mock.calls[0].arguments[0].isSlash, true);

  const slash: any = { kind: "slash", data: { name: "rawcmd" }, category: "x", execute: mock.fn(async (_i: unknown) => undefined) };
  const it = await runSlash(guild, slash);
  assert.equal(slash.execute.mock.calls[0].arguments[0], it);
});

test("interactionCreate refuses owner-only commands to non-owners and lets owners through", async () => {
  const guild = newGuild();
  const cmd = simpleCommand({ ownerOnly: true });
  const denied = await runSlash(guild, cmd);
  assert.equal(replyText(denied), "❌ This command is restricted to the bot owner.");
  assert.equal(denied.reply.mock.calls[0].arguments[0].ephemeral, true);
  assert.equal(cmd.execute.mock.callCount(), 0);

  env.ownerIds.push("the-bot-owner");
  const owner = makeMember({ guild, id: "the-bot-owner" });
  await runSlash(guild, cmd, { member: owner });
  assert.equal(cmd.execute.mock.callCount(), 1);
});

test("interactionCreate enforces required permissions unless the member manages the server or holds them", async () => {
  const guild = newGuild();
  const cmd = simpleCommand({ requiredPermissions: [PermissionFlagsBits.BanMembers] });
  const denied = await runSlash(guild, cmd);
  assert.equal(replyText(denied), "❌ You do not have permission to use this command.");
  await runSlash(guild, cmd, { member: makeMember({ guild, id: "mgr", permissions: PermissionFlagsBits.ManageGuild }) });
  await runSlash(guild, cmd, { member: makeMember({ guild, id: "banner", permissions: PermissionFlagsBits.BanMembers }) });
  assert.equal(cmd.execute.mock.callCount(), 2);

  const slashOnly: any = { kind: "slash", data: { name: "slashy" }, category: "x", requiredPermissions: [PermissionFlagsBits.BanMembers], execute: mock.fn(async () => undefined) };
  await runSlash(guild, slashOnly);
  assert.equal(slashOnly.execute.mock.callCount(), 1);
});

test("interactionCreate applies per-guild command settings", async () => {
  const guild = newGuild();
  const cmd = simpleCommand();
  upsertDefaultCommandSettings(guild.id, "demo", { enabled: false });
  assert.equal(replyText(await runSlash(guild, cmd)), "❌ This command is disabled on this server.");

  upsertDefaultCommandSettings(guild.id, "demo", { enabled: true, roleRestrict: ["allowed"] });
  assert.equal(replyText(await runSlash(guild, cmd)), "❌ You do not have a role allowed to use this command.");
  await runSlash(guild, cmd, { member: makeMember({ guild, id: "withrole", roles: ["allowed"] }) });
  await runSlash(guild, cmd, { member: makeMember({ guild, id: "manager", permissions: PermissionFlagsBits.Administrator }) });
  assert.equal(cmd.execute.mock.callCount(), 2);

  upsertDefaultCommandSettings(guild.id, "demo", { roleRestrict: [], channelRestrict: ["only-here"] });
  assert.equal(replyText(await runSlash(guild, cmd)), "❌ This command cannot be used in this channel.");
  await runSlash(guild, cmd, { channelId: "only-here" });
  assert.equal(cmd.execute.mock.callCount(), 3);
});

test("interactionCreate rate limits repeated use with the remaining cooldown", async () => {
  const guild = newGuild();
  const cmd = simpleCommand();
  upsertDefaultCommandSettings(guild.id, "demo", { cooldownSeconds: 60 });
  const client = makeClient();
  const member = makeMember({ guild, id: "spammer" });
  await runSlash(guild, cmd, { member }, client);
  const second = await runSlash(guild, cmd, { member }, client);
  assert.match(replyText(second), /^❌ Please wait \d+s before using this again\.$/);
  assert.equal(cmd.execute.mock.callCount(), 1);
});

test("interactionCreate answers command failures with an ephemeral error, replying or following up as needed", async () => {
  const guild = newGuild();
  const errors = quiet("error");
  const failing = simpleCommand({ execute: async () => { throw new Error("boom"); } });
  const fresh = await runSlash(guild, failing);
  assert.equal(fresh.reply.mock.calls[0].arguments[0].ephemeral, true);
  assert.equal(replyText(fresh), "❌ Something went wrong running that command.");
  for (const state of [{ deferred: true }, { replied: true }]) {
    const it = await runSlash(guild, failing, state);
    assert.equal(it.reply.mock.callCount(), 0);
    assert.equal(it.followUp.mock.callCount(), 1);
  }
  assert.equal(errors.mock.calls[0].arguments[0], "[command:demo]");
  errors.mock.restore();
});

test("interactionCreate routes button and select menu interactions to the component router", async () => {
  const guild = newGuild();
  const client = makeClient();
  for (const kind of ["button", "select"]) {
    const it = slashInteraction(guild, { kind, customId: "other:1:2" });
    await interactionCreate.execute(client, it);
    assert.equal(it.reply.mock.callCount(), 0);
  }
  const errors = quiet("error");
  const failing = slashInteraction(guild, {
    kind: "button",
    customId: "tplbtn:999999:nothing",
    reply: async () => {
      throw new Error("reply failed");
    },
  });
  await interactionCreate.execute(client, failing);
  assert.equal(errors.mock.calls[0].arguments[0], "[component]");
  errors.mock.restore();
});

test("interactionCreate ignores other interaction types", async () => {
  const guild = newGuild();
  const it = slashInteraction(guild, { kind: "modal" });
  await interactionCreate.execute(makeClient(), it);
  assert.equal(it.reply.mock.callCount(), 0);
});

// ---------- messageCreate ----------

function prefixSetup(over: any = {}) {
  const guild = newGuild();
  const channel = makeChannel({ guildId: guild.id });
  const member = over.member ?? makeMember({ guild, id: "talker" });
  const message = makeMessage({ guild, channel, member, author: member.user, content: over.content ?? "s!demo", ...over.message });
  Object.defineProperty(message, "channelId", { value: over.channelId ?? channel.id });
  return { guild, channel, member, message };
}

async function send(setup: any, command: any = null, client: BotClient = makeClient()) {
  if (command) client.commands.set(command.name, command);
  await messageCreate.execute(client, setup.message);
  return client;
}

const repliedText = (message: any, i = 0): string => message.reply.mock.calls[i].arguments[0].embeds[0].data.description;

test("messageCreate ignores bots, DMs, foreign guilds and messages without a command", async () => {
  const s = prefixSetup({ content: "s!demo" });
  const cmd = simpleCommand();
  const client = makeClient();
  await send({ message: { ...s.message, author: makeUser({ bot: true }) } }, cmd, client);
  await send({ message: { ...s.message, inGuild: () => false } }, cmd, client);
  await send(s, cmd, foreignClient(s.guild));
  for (const content of ["hello there", "s!", "s!   "]) {
    await send({ message: { ...s.message, content } }, cmd, client);
  }
  assert.equal(cmd.execute.mock.callCount(), 0);
});

test("messageCreate reports automod failures but keeps handling the message", async () => {
  const s = prefixSetup({ content: "plain text" });
  s.message.member = { roles: { cache: { keys: () => { throw new Error("automod broke"); } } } };
  const errors = quiet("error");
  await send(s);
  assert.equal(errors.mock.calls[0].arguments[0], "[automod]");
  errors.mock.restore();
});

test("messageCreate recognises the default, custom and mention prefixes case-insensitively", async () => {
  const cmd = simpleCommand();
  const client = makeClient();
  const s = prefixSetup({ content: "S!DEMO" });
  await send(s, cmd, client);
  addPrefix(s.guild.id, "!!");
  await send({ message: { ...s.message, content: "!!demo" } }, null, client);
  await send({ message: { ...s.message, content: "s!demo" } }, null, client);
  await send({ message: { ...s.message, content: "<@bot-user> demo" } }, null, client);
  await send({ message: { ...s.message, content: "<@!bot-user>demo" } }, null, client);
  assert.equal(cmd.execute.mock.callCount(), 4);
});

test("messageCreate resolves commands through aliases and hands the parsed values to the command", async () => {
  const cmd = simpleCommand({ args: [{ name: "n", description: "d", type: "integer", required: true }] });
  const client = makeClient();
  client.aliases.set("d", "demo");
  const s = prefixSetup({ content: "s!d 42" });
  await send(s, cmd, client);
  const ctx = cmd.execute.mock.calls[0].arguments[0];
  assert.equal(ctx.isSlash, false);
  assert.equal(ctx.getInteger("n"), 42);
});

test("messageCreate replies with the parse error and skips the command on bad arguments", async () => {
  const cmd = simpleCommand({ args: [{ name: "n", description: "d", type: "integer", required: true }] });
  const s = prefixSetup({ content: "s!demo abc" });
  await send(s, cmd);
  assert.equal(repliedText(s.message), "❌ `n` must be a whole number.");
  assert.equal(cmd.execute.mock.callCount(), 0);
});

test("messageCreate replies with a generic error when a prefix command throws", async () => {
  const cmd = simpleCommand({ execute: async () => { throw new Error("kaput"); } });
  const s = prefixSetup({ content: "s!demo" });
  const errors = quiet("error");
  await send(s, cmd);
  assert.equal(errors.mock.calls[0].arguments[0], "[command:demo]");
  assert.equal(repliedText(s.message), "❌ Something went wrong running that command.");
  errors.mock.restore();
});

test("messageCreate silently drops owner-only commands from non-owners", async () => {
  const cmd = simpleCommand({ ownerOnly: true });
  const s = prefixSetup();
  await send(s, cmd);
  assert.equal(s.message.reply.mock.callCount(), 0);
  assert.equal(cmd.execute.mock.callCount(), 0);
  env.ownerIds.push("talker");
  await send(s, cmd);
  assert.equal(cmd.execute.mock.callCount(), 1);
});

test("messageCreate tells members lacking permissions, but lets managers and holders through", async () => {
  const cmd = simpleCommand({ requiredPermissions: [PermissionFlagsBits.KickMembers] });
  const s = prefixSetup();
  await send(s, cmd);
  assert.equal(repliedText(s.message), "❌ You do not have permission to use this command.");
  const guild = s.guild;
  for (const [id, permissions] of [["m1", PermissionFlagsBits.Administrator], ["m2", PermissionFlagsBits.KickMembers]] as const) {
    const member = makeMember({ guild, id, permissions });
    await send({ message: { ...s.message, member, author: member.user } }, cmd);
  }
  assert.equal(cmd.execute.mock.callCount(), 2);
});

test("messageCreate silently honours disabled commands, role and channel restrictions", async () => {
  const cmd = simpleCommand();
  const s = prefixSetup();
  upsertDefaultCommandSettings(s.guild.id, "demo", { enabled: false });
  await send(s, cmd);
  upsertDefaultCommandSettings(s.guild.id, "demo", { enabled: true, roleRestrict: ["allowed"] });
  await send(s, cmd);
  assert.equal(cmd.execute.mock.callCount(), 0);
  assert.equal(s.message.reply.mock.callCount(), 0);

  const withRole = makeMember({ guild: s.guild, id: "r1", roles: ["allowed"] });
  const manager = makeMember({ guild: s.guild, id: "r2", permissions: PermissionFlagsBits.ManageGuild });
  for (const member of [withRole, manager]) await send({ message: { ...s.message, member, author: member.user } }, cmd);
  assert.equal(cmd.execute.mock.callCount(), 2);

  upsertDefaultCommandSettings(s.guild.id, "demo", { roleRestrict: [], channelRestrict: ["somewhere-else"] });
  await send(s, cmd);
  assert.equal(cmd.execute.mock.callCount(), 2);
  Object.defineProperty(s.message, "channelId", { value: "somewhere-else" });
  await send(s, cmd);
  assert.equal(cmd.execute.mock.callCount(), 3);
});

test("messageCreate applies the command cooldown and tells the member how long to wait", async () => {
  const cmd = simpleCommand();
  const s = prefixSetup();
  upsertDefaultCommandSettings(s.guild.id, "demo", { cooldownSeconds: 60 });
  const client = makeClient();
  await send(s, cmd, client);
  await send(s, cmd, client);
  assert.match(repliedText(s.message), /^❌ Please wait \d+s before using this again\.$/);
  assert.equal(cmd.execute.mock.callCount(), 1);
});

test("messageCreate runs custom commands and honours their restrictions and cooldown", async () => {
  const s = prefixSetup({ content: "s!hello" });
  upsertCustomCommand(s.guild.id, "hello", { aliases: ["hi"], actions: [{ type: "send_channel", content: "Hi ${user}" }] });
  const client = makeClient();
  await send(s, null, client);
  assert.equal(s.channel.sent[0].content, "Hi <@talker>");
  await send({ message: { ...s.message, content: "s!HI" } }, null, client);
  assert.equal(s.channel.sent.length, 2);

  await send({ message: { ...s.message, content: "s!unknowncmd" } }, null, client);
  upsertCustomCommand(s.guild.id, "off", { prefixEnabled: false, actions: [{ type: "send_channel", content: "no" }] });
  await send({ message: { ...s.message, content: "s!off" } }, null, client);
  assert.equal(s.channel.sent.length, 2);

  upsertCustomCommand(s.guild.id, "vip", { roleRestrict: ["vip-role"], actions: [{ type: "send_channel", content: "vip" }] });
  await send({ message: { ...s.message, content: "s!vip" } }, null, client);
  const vip = makeMember({ guild: s.guild, id: "vipper", roles: ["vip-role"] });
  await send({ message: { ...s.message, content: "s!vip", member: vip, author: vip.user } }, null, client);
  assert.equal(s.channel.sent.length, 3);

  upsertCustomCommand(s.guild.id, "here", { channelRestrict: ["other-channel"], actions: [{ type: "send_channel", content: "here" }] });
  await send({ message: { ...s.message, content: "s!here" } }, null, client);
  assert.equal(s.channel.sent.length, 3);

  upsertCustomCommand(s.guild.id, "slow", { cooldownSeconds: 60, actions: [{ type: "send_channel", content: "slow" }] });
  await send({ message: { ...s.message, content: "s!slow" } }, null, client);
  await send({ message: { ...s.message, content: "s!slow" } }, null, client);
  assert.equal(s.channel.sent.length, 4);
});

test("messageCreate treats slash-only registered commands as custom command lookups", async () => {
  const s = prefixSetup({ content: "s!slashy" });
  const slash: any = { kind: "slash", data: { name: "slashy" }, category: "x", execute: mock.fn(async () => undefined) };
  const client = makeClient();
  client.commands.set("slashy", slash);
  upsertCustomCommand(s.guild.id, "slashy", { actions: [{ type: "send_channel", content: "custom wins" }] });
  await send(s, null, client);
  assert.equal(slash.execute.mock.callCount(), 0);
  assert.equal(s.channel.sent[0].content, "custom wins");
});

test("messageCreate deletes the invoking message of custom commands after the configured delay", async () => {
  const s = prefixSetup({ content: "s!tidy" });
  upsertCustomCommand(s.guild.id, "tidy", { autoDeleteSeconds: 5, actions: [{ type: "send_channel", content: "bye" }] });
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await send(s);
    assert.equal(s.message.delete.mock.callCount(), 0);
    mock.timers.tick(5_000);
    assert.equal(s.message.delete.mock.callCount(), 1);
    s.message.delete = mock.fn(async () => {
      throw new Error("already deleted");
    });
    await send(s);
    mock.timers.tick(5_000);
    await flush();
    assert.equal(s.message.delete.mock.callCount(), 1);
  } finally {
    mock.timers.reset();
  }
});

