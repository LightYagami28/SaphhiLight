import "./helpers/setup";
import assert from "node:assert/strict";
import test from "node:test";
import joinroles from "../src/bot/commands/config/joinroles";
import reactionroles from "../src/bot/commands/config/reactionroles";
import roleconnections from "../src/bot/commands/config/roleconnections";
import { addJoinRole, listJoinRoles } from "../src/database/repositories/joinRoles";
import { createReactionRoleMessage, getReactionRoleMessage, listReactionRoleMessages } from "../src/database/repositories/reactionRoles";
import { listRoleConnections } from "../src/database/repositories/roleConnections";
import { description, fakeChannel, fakeGuild, fakeInteraction, fakeMember, fakeMessage, fakeRole, fakeUser } from "./helpers/discordFakes";

let counter = 0;
const nextGuild = (prefix: string) => fakeGuild(`${prefix}-${++counter}`);
let roleSeq = 100000000000000000n;
const nextRoleId = () => String(++roleSeq);

/** Interaction whose invoking member outranks the (position 5) roles created by `goodRole`. */
async function exec(command: any, opts: Record<string, any>) {
  const guild = opts.guild;
  const user = fakeUser("mod");
  const i = fakeInteraction({ user, member: fakeMember(user, { guild, position: 10 }), ...opts });
  await command.execute(i);
  return i;
}

const goodRole = (guild: any, extra: Record<string, unknown> = {}) => guild.addRole(fakeRole(nextRoleId(), { position: 5, ...extra }));

// ---------------------------------------------------------------- /joinroles

const jr = (guild: any, sub: string, values: Record<string, unknown> = {}) => exec(joinroles, { guild, sub, values });

test("joinroles add stores an assignable role with defaults", async () => {
  const guild = nextGuild("jr");
  const role = goodRole(guild);
  const i = await jr(guild, "add", { role });
  const [stored] = listJoinRoles(guild.id);
  assert.equal(stored.roleId, role.id);
  assert.equal(stored.delaySeconds, 0);
  assert.equal(stored.isBotRole, false);
  assert.equal(stored.requiresRulesScreening, false);
  assert.equal(stored.userId, null);
  assert.match(description(i.replies[0]), new RegExp(`Join role added \\(ID \`${stored.id}\`\\)`));
});

test("joinroles add stores the provided options", async () => {
  const guild = nextGuild("jr");
  const role = goodRole(guild);
  await jr(guild, "add", { role, delay: 30, botrole: true, requiresrulesscreening: true, user: fakeUser("vip") });
  const [stored] = listJoinRoles(guild.id);
  assert.equal(stored.delaySeconds, 30);
  assert.equal(stored.isBotRole, true);
  assert.equal(stored.requiresRulesScreening, true);
  assert.equal(stored.userId, "vip");
});

test("joinroles add refuses roles the bot cannot assign", async () => {
  const guild = nextGuild("jr");
  const role = goodRole(guild, { managed: true });
  const i = await jr(guild, "add", { role });
  assert.match(description(i.replies[0]), /Managed roles cannot be assigned/);
  assert.equal(i.replies[0].ephemeral, true);
  assert.equal(listJoinRoles(guild.id).length, 0);
});

test("joinroles list reports when empty and describes bot-only and user-only roles", async () => {
  const guild = nextGuild("jr");
  assert.equal(description((await jr(guild, "list")).replies[0]), "No join roles configured.");
  const plain = addJoinRole({ guildId: guild.id, roleId: "r-plain", delaySeconds: 0, requiresRulesScreening: false, isBotRole: false, userId: null });
  const bots = addJoinRole({ guildId: guild.id, roleId: "r-bots", delaySeconds: 5, requiresRulesScreening: false, isBotRole: true, userId: null });
  const single = addJoinRole({ guildId: guild.id, roleId: "r-user", delaySeconds: 0, requiresRulesScreening: false, isBotRole: false, userId: "u9" });
  const lines = description((await jr(guild, "list")).replies[0]).split("\n");
  assert.deepEqual(lines, [
    `\`#${plain.id}\` <@&r-plain> - delay 0s`,
    `\`#${bots.id}\` <@&r-bots> (bots only) - delay 5s`,
    `\`#${single.id}\` <@&r-user> (user <@u9> only) - delay 0s`,
  ]);
});

test("joinroles remove deletes a join role and reports unknown ids", async () => {
  const guild = nextGuild("jr");
  const role = goodRole(guild);
  await jr(guild, "add", { role });
  const [stored] = listJoinRoles(guild.id);
  assert.match(description((await jr(guild, "remove", { id: stored.id })).replies[0]), /Join role removed/);
  assert.equal(listJoinRoles(guild.id).length, 0);
  assert.match(description((await jr(guild, "remove", { id: stored.id })).replies[0]), /Not found/);
});

function syncGuild() {
  const guild = nextGuild("jr-sync");
  const human = goodRole(guild);
  const botRole = goodRole(guild);
  const managed = goodRole(guild, { managed: true });
  const base = { guildId: guild.id, delaySeconds: 0, requiresRulesScreening: false, userId: null };
  addJoinRole({ ...base, roleId: human.id, isBotRole: false });
  addJoinRole({ ...base, roleId: botRole.id, isBotRole: true });
  addJoinRole({ ...base, roleId: managed.id, isBotRole: false });
  addJoinRole({ ...base, roleId: nextRoleId(), isBotRole: false, userId: "only-this-user" });

  const alice = guild.addMember(fakeMember(fakeUser("alice")));
  const bob = guild.addMember(fakeMember(fakeUser("bob"), { roles: [human] }));
  const botUser = guild.addMember(fakeMember(fakeUser("robot", { bot: true })));
  const carol = guild.addMember(fakeMember(fakeUser("carol")));
  carol.roles.add = async () => {
    throw new Error("Missing Permissions");
  };
  return { guild, human, botRole, managed, alice, bob, botUser, carol };
}

test("joinroles sync assigns missing roles, skips unassignable ones and reports counts", async () => {
  const { guild, human, botRole, alice, bob, botUser } = syncGuild();
  const i = await jr(guild, "sync");
  assert.equal(i.state.deferred, true);
  assert.deepEqual(alice.calls.added, [human.id]);
  assert.deepEqual(bob.calls.added, []);
  assert.deepEqual(botUser.calls.added, [botRole.id]);
  // members: alice, bob, robot, carol and the bot itself; assignments: alice, robot, carol, bot itself.
  assert.match(description(i.edits[0]), /Synced roles for 5 member\(s\), 4 role assignment\(s\) made\. 1 role\(s\) skipped because they are not assignable\.$/);
});

test("joinroles sync omits the skipped note when every role is assignable", async () => {
  const guild = nextGuild("jr-sync");
  const role = goodRole(guild);
  addJoinRole({ guildId: guild.id, roleId: role.id, delaySeconds: 0, requiresRulesScreening: false, isBotRole: false, userId: null });
  const member = guild.addMember(fakeMember(fakeUser("alice")));
  const i = await jr(guild, "sync");
  assert.deepEqual(member.calls.added, [role.id]);
  assert.ok(!description(i.edits[0]).includes("skipped"));
});

test("joinroles ignores unknown subcommands", async () => {
  const i = await jr(nextGuild("jr"), "bogus");
  assert.equal(i.replies.length, 0);
});

// ---------------------------------------------------------------- /roleconnections

const rc = (guild: any, sub: string, values: Record<string, unknown> = {}) => exec(roleconnections, { guild, sub, values });

test("roleconnections create stores parsed conditions", async () => {
  const guild = nextGuild("rc");
  const main = goodRole(guild);
  const i = await rc(guild, "create", { mainrole: main, logic: "AND", conditions: " +123 , -<@&456>,,junk,+" });
  const [stored] = listRoleConnections(guild.id);
  assert.equal(stored.mainRoleId, main.id);
  assert.equal(stored.logic, "AND");
  assert.equal(stored.enabled, true);
  assert.deepEqual(stored.conditions, [
    { has: true, roleId: "123" },
    { has: false, roleId: "456" },
  ]);
  assert.match(description(i.replies[0]), /via AND of 2 condition\(s\)/);
});

test("roleconnections create rejects input without valid conditions", async () => {
  const guild = nextGuild("rc");
  const i = await rc(guild, "create", { mainrole: goodRole(guild), logic: "OR", conditions: "junk, ,+" });
  assert.match(description(i.replies[0]), /No valid conditions provided/);
  assert.equal(i.replies[0].ephemeral, true);
  assert.equal(listRoleConnections(guild.id).length, 0);
});

test("roleconnections create refuses a main role the bot cannot assign", async () => {
  const guild = nextGuild("rc");
  const i = await rc(guild, "create", { mainrole: goodRole(guild, { managed: true }), logic: "OR", conditions: "+1" });
  assert.match(description(i.replies[0]), /Managed roles cannot be assigned/);
  assert.equal(listRoleConnections(guild.id).length, 0);
});

test("roleconnections list reports when empty and describes connections", async () => {
  const guild = nextGuild("rc");
  assert.equal(description((await rc(guild, "list")).replies[0]), "No role connections configured.");
  const main = goodRole(guild);
  await rc(guild, "create", { mainrole: main, logic: "OR", conditions: "+11,-22" });
  const [stored] = listRoleConnections(guild.id);
  assert.equal(description((await rc(guild, "list")).replies[0]), `\`#${stored.id}\` <@&${main.id}> [OR] +<@&11> -<@&22>`);
  await rc(guild, "toggle", { id: stored.id, enabled: false });
  assert.equal(description((await rc(guild, "list")).replies[0]), `\`#${stored.id}\` <@&${main.id}> *(disabled)* [OR] +<@&11> -<@&22>`);
});

test("roleconnections toggle updates the state and reports unknown ids", async () => {
  const guild = nextGuild("rc");
  await rc(guild, "create", { mainrole: goodRole(guild), logic: "AND", conditions: "+1" });
  const [stored] = listRoleConnections(guild.id);
  const off = await rc(guild, "toggle", { id: stored.id, enabled: false });
  assert.match(description(off.replies[0]), /Role connection disabled/);
  assert.equal(listRoleConnections(guild.id)[0].enabled, false);
  const on = await rc(guild, "toggle", { id: stored.id, enabled: true });
  assert.match(description(on.replies[0]), /Role connection enabled/);
  assert.match(description((await rc(guild, "toggle", { id: 987654, enabled: true })).replies[0]), /Not found/);
});

test("roleconnections delete removes a connection and reports unknown ids", async () => {
  const guild = nextGuild("rc");
  await rc(guild, "create", { mainrole: goodRole(guild), logic: "AND", conditions: "+1" });
  const [stored] = listRoleConnections(guild.id);
  assert.match(description((await rc(guild, "delete", { id: stored.id })).replies[0]), /Deleted/);
  assert.equal(listRoleConnections(guild.id).length, 0);
  assert.match(description((await rc(guild, "delete", { id: stored.id })).replies[0]), /Not found/);
});

test("roleconnections ignores unknown subcommands", async () => {
  const i = await rc(nextGuild("rc"), "bogus");
  assert.equal(i.replies.length, 0);
});

// ---------------------------------------------------------------- /reactionroles

let messageSeq = 0;

/** A text channel in the guild whose sent messages get globally unique ids. */
function rrChannel(guild: any, id: string, extra: Record<string, unknown> = {}) {
  return guild.addChannel(
    fakeChannel(id, {
      guildId: guild.id,
      send: async function (this: any, payload: any) {
        this.calls.sent.push(payload);
        return { id: `msg-${++messageSeq}` };
      },
      ...extra,
    }),
  );
}

const rr = (guild: any, sub: string, values: Record<string, unknown> = {}) => exec(reactionroles, { guild, sub, values });

test("reactionroles create posts the message and registers it with defaults", async () => {
  const guild = nextGuild("rr");
  const channel = rrChannel(guild, "rrc");
  const i = await rr(guild, "create", { channel, text: "Pick a role" });
  assert.deepEqual(channel.calls.sent, [{ content: "Pick a role" }]);
  const [stored] = listReactionRoleMessages(guild.id);
  assert.equal(stored.channelId, "rrc");
  assert.equal(stored.mode, "normal");
  assert.equal(stored.maxRolesPerUser, null);
  assert.match(description(i.replies[0]), new RegExp(`config ID \`${stored.id}\`, message ID \`${stored.messageId}\``));
});

test("reactionroles create stores the chosen mode and role limit", async () => {
  const guild = nextGuild("rr");
  await rr(guild, "create", { channel: rrChannel(guild, "rrc"), text: "x", mode: "reversed", maxroles: 2 });
  const [stored] = listReactionRoleMessages(guild.id);
  assert.equal(stored.mode, "reversed");
  assert.equal(stored.maxRolesPerUser, 2);
});

test("reactionroles addtoexisting registers an existing message", async () => {
  const guild = nextGuild("rr");
  const channel = rrChannel(guild, "rrc");
  channel.messages.cache.set("existing-1", fakeMessage("existing-1", "someone"));
  const i = await rr(guild, "addtoexisting", { channel, messageid: "existing-1" });
  const stored = getReactionRoleMessage("existing-1")!;
  assert.equal(stored.guildId, guild.id);
  assert.equal(stored.mode, "normal");
  assert.match(description(i.replies[0]), /Message registered/);
});

test("reactionroles addtoexisting honours the mode option", async () => {
  const guild = nextGuild("rr");
  const channel = rrChannel(guild, "rrc");
  channel.messages.cache.set("existing-2", fakeMessage("existing-2", "someone"));
  await rr(guild, "addtoexisting", { channel, messageid: "existing-2", mode: "reversed" });
  assert.equal(getReactionRoleMessage("existing-2")!.mode, "reversed");
});

test("reactionroles addtoexisting reports a message that cannot be found", async () => {
  const guild = nextGuild("rr");
  const i = await rr(guild, "addtoexisting", { channel: rrChannel(guild, "rrc"), messageid: "nope" });
  assert.match(description(i.replies[0]), /Message not found in that channel/);
  assert.equal(i.replies[0].ephemeral, true);
  assert.equal(getReactionRoleMessage("nope"), null);
});

function registerMessage(guild: any, messageId: string, channelId = "rrc") {
  return createReactionRoleMessage({ guildId: guild.id, messageId, channelId, mode: "normal" });
}

test("reactionroles addentry rejects unknown messages", async () => {
  const guild = nextGuild("rr");
  const i = await rr(guild, "addentry", { messageid: "unknown", emoji: "A", role: goodRole(guild) });
  assert.match(description(i.replies[0]), /No reaction-role config found/);
});

test("reactionroles addentry rejects messages configured for another guild", async () => {
  const guild = nextGuild("rr");
  registerMessage(nextGuild("rr-other"), "foreign-msg");
  const i = await rr(guild, "addentry", { messageid: "foreign-msg", emoji: "A", role: goodRole(guild) });
  assert.match(description(i.replies[0]), /No reaction-role config found/);
});

test("reactionroles addentry refuses roles the bot cannot assign", async () => {
  const guild = nextGuild("rr");
  registerMessage(guild, "denied-msg");
  const i = await rr(guild, "addentry", { messageid: "denied-msg", emoji: "A", role: goodRole(guild, { managed: true }) });
  assert.match(description(i.replies[0]), /Managed roles cannot be assigned/);
  assert.equal(getReactionRoleMessage("denied-msg")!.entries.length, 0);
});

test("reactionroles addentry refuses an unassignable role to remove", async () => {
  const guild = nextGuild("rr");
  registerMessage(guild, "denied-remove-msg");
  const i = await rr(guild, "addentry", { messageid: "denied-remove-msg", emoji: "A", role: goodRole(guild), removerole: goodRole(guild, { managed: true }) });
  assert.match(description(i.replies[0]), /Managed roles cannot be assigned/);
  assert.equal(getReactionRoleMessage("denied-remove-msg")!.entries.length, 0);
});

test("reactionroles addentry stores the entry and reacts on the message", async () => {
  const guild = nextGuild("rr");
  const channel = rrChannel(guild, "rrc");
  const message = fakeMessage("react-msg", "bot");
  channel.messages.cache.set("react-msg", message);
  registerMessage(guild, "react-msg");
  const role = goodRole(guild);
  const removeRole = goodRole(guild);
  const i = await rr(guild, "addentry", { messageid: "react-msg", emoji: "🔥", role, removerole: removeRole });
  const [entry] = getReactionRoleMessage("react-msg")!.entries;
  assert.equal(entry.emoji, "🔥");
  assert.equal(entry.roleId, role.id);
  assert.deepEqual(entry.removeRoleIds, [removeRole.id]);
  assert.deepEqual(message.reacted, ["🔥"]);
  assert.match(description(i.replies[0]), /Entry added: 🔥 → /);
});

test("reactionroles addentry without a role to remove stores an empty remove list and tolerates reaction failures", async () => {
  const guild = nextGuild("rr");
  const channel = rrChannel(guild, "rrc");
  channel.messages.cache.set("fail-react", {
    id: "fail-react",
    react: async () => {
      throw new Error("Unknown Emoji");
    },
  });
  registerMessage(guild, "fail-react");
  const i = await rr(guild, "addentry", { messageid: "fail-react", emoji: "A", role: goodRole(guild) });
  assert.deepEqual(getReactionRoleMessage("fail-react")!.entries[0].removeRoleIds, []);
  assert.match(description(i.replies[0]), /Entry added/);
});

test("reactionroles addentry still succeeds when the channel or message is unavailable", async () => {
  const guild = nextGuild("rr");
  registerMessage(guild, "no-channel", "missing-channel");
  const noChannel = await rr(guild, "addentry", { messageid: "no-channel", emoji: "A", role: goodRole(guild) });
  assert.match(description(noChannel.replies[0]), /Entry added/);

  rrChannel(guild, "rrc");
  registerMessage(guild, "no-message");
  const noMessage = await rr(guild, "addentry", { messageid: "no-message", emoji: "A", role: goodRole(guild) });
  assert.match(description(noMessage.replies[0]), /Entry added/);

  guild.addChannel(fakeChannel("voice", { isTextBased: () => false }));
  registerMessage(guild, "voice-msg", "voice");
  const voice = await rr(guild, "addentry", { messageid: "voice-msg", emoji: "A", role: goodRole(guild) });
  assert.match(description(voice.replies[0]), /Entry added/);
});

test("reactionroles list reports when empty and describes configured messages", async () => {
  const guild = nextGuild("rr");
  assert.equal(description((await rr(guild, "list")).replies[0]), "No reaction-role messages configured.");
  const created = registerMessage(guild, "listed-msg", "chan-9");
  assert.equal(description((await rr(guild, "list")).replies[0]), `\`#${created.id}\` <#chan-9> (normal) - 0 entries`);
});

test("reactionroles delete removes a configuration and reports unknown ids", async () => {
  const guild = nextGuild("rr");
  const created = registerMessage(guild, "deleted-msg");
  assert.match(description((await rr(guild, "delete", { id: created.id })).replies[0]), /Deleted/);
  assert.equal(getReactionRoleMessage("deleted-msg"), null);
  assert.match(description((await rr(guild, "delete", { id: created.id })).replies[0]), /Not found/);
});

test("reactionroles ignores unknown subcommands", async () => {
  const i = await rr(nextGuild("rr"), "bogus");
  assert.equal(i.replies.length, 0);
});
