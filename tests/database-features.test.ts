import "./helpers/setup";
import assert from "node:assert/strict";
import test from "node:test";
import { db } from "../src/database/db";
import {
  deleteCustomCommand,
  deleteTemplate,
  getCustomCommand,
  getCustomCommandByNameOrAlias,
  getDefaultCommandSettings,
  getTemplate,
  getTemplateById,
  listCustomCommands,
  listTemplates,
  upsertCustomCommand,
  upsertDefaultCommandSettings,
  upsertTemplate,
} from "../src/database/repositories/commands";
import {
  createWelcomeMessage,
  deleteWelcomeMessage,
  getWelcomeMessage,
  listWelcomeMessages,
  pickWeighted,
  updateWelcomeMessage,
  type WelcomeMessage,
} from "../src/database/repositories/welcome";
import {
  addReactionRoleEntry,
  createReactionRoleMessage,
  deleteReactionRoleMessage,
  getReactionRoleMessage,
  listReactionRoleMessages,
  removeReactionRoleEntry,
} from "../src/database/repositories/reactionRoles";
import {
  createRoleConnection,
  deleteRoleConnection,
  listRoleConnections,
  updateRoleConnection,
} from "../src/database/repositories/roleConnections";
import {
  addSubscription,
  listAllSubscriptions,
  listSubscriptions,
  removeSubscription,
  updateSubscriptionState,
} from "../src/database/repositories/social";

// ---- custom commands ----

test("upsertCustomCommand creates a command with defaults and lowercases the name", () => {
  const c = upsertCustomCommand("cc1", "HeLLo", {});
  assert.equal(c.name, "hello");
  assert.deepEqual(c.aliases, []);
  assert.equal(c.prefixEnabled, true);
  assert.equal(c.slashEnabled, false);
  assert.equal(c.ephemeral, false);
  assert.equal(c.cooldownSeconds, 0);
  assert.equal(c.autoDeleteSeconds, null);
  assert.equal(c.autoReply, false);
});

test("upsertCustomCommand stores every provided field", () => {
  const c = upsertCustomCommand("cc2", "full", {
    aliases: ["f"],
    actions: [{ type: "send_channel", content: "hi" }],
    prefixEnabled: false,
    slashEnabled: true,
    ephemeral: true,
    roleRestrict: ["r"],
    channelRestrict: ["c"],
    cooldownSeconds: 5,
    autoDeleteSeconds: 10,
    autoReply: true,
  });
  assert.deepEqual(c.aliases, ["f"]);
  assert.equal(c.actions[0].content, "hi");
  assert.equal(c.prefixEnabled, false);
  assert.equal(c.slashEnabled, true);
  assert.equal(c.ephemeral, true);
  assert.deepEqual(c.roleRestrict, ["r"]);
  assert.deepEqual(c.channelRestrict, ["c"]);
  assert.equal(c.cooldownSeconds, 5);
  assert.equal(c.autoDeleteSeconds, 10);
  assert.equal(c.autoReply, true);
});

test("upsertCustomCommand on an existing command keeps unpatched fields", () => {
  upsertCustomCommand("cc3", "keep", {
    aliases: ["k"],
    actions: [{ type: "dm_user", content: "x" }],
    prefixEnabled: false,
    slashEnabled: true,
    ephemeral: true,
    roleRestrict: ["r"],
    channelRestrict: ["c"],
    cooldownSeconds: 7,
    autoDeleteSeconds: 3,
    autoReply: true,
  });
  const c = upsertCustomCommand("cc3", "KEEP", { cooldownSeconds: 1 });
  assert.equal(c.cooldownSeconds, 1);
  assert.deepEqual(c.aliases, ["k"]);
  assert.equal(c.actions[0].type, "dm_user");
  assert.equal(c.prefixEnabled, false);
  assert.equal(c.slashEnabled, true);
  assert.equal(c.ephemeral, true);
  assert.deepEqual(c.roleRestrict, ["r"]);
  assert.deepEqual(c.channelRestrict, ["c"]);
  assert.equal(c.autoDeleteSeconds, 3);
  assert.equal(c.autoReply, true);
  assert.equal(listCustomCommands("cc3").length, 1);
});

test("upsertCustomCommand patch values override existing falsy values", () => {
  upsertCustomCommand("cc4", "x", { prefixEnabled: true, slashEnabled: true, autoReply: true });
  const c = upsertCustomCommand("cc4", "x", { prefixEnabled: false, slashEnabled: false, autoReply: false });
  assert.equal(c.prefixEnabled, false);
  assert.equal(c.slashEnabled, false);
  assert.equal(c.autoReply, false);
});

test("getCustomCommand is case-insensitive on name and null when missing", () => {
  upsertCustomCommand("cc5", "Look", {});
  assert.equal(getCustomCommand("cc5", "LOOK")!.name, "look");
  assert.equal(getCustomCommand("cc5", "nope"), null);
});

test("getCustomCommandByNameOrAlias resolves by name, by alias, or null", () => {
  upsertCustomCommand("cc6", "main", { aliases: ["alt"] });
  assert.equal(getCustomCommandByNameOrAlias("cc6", "MAIN")!.name, "main");
  assert.equal(getCustomCommandByNameOrAlias("cc6", "ALT")!.name, "main");
  assert.equal(getCustomCommandByNameOrAlias("cc6", "zzz"), null);
});

test("deleteCustomCommand returns true once and false afterwards", () => {
  upsertCustomCommand("cc7", "gone", {});
  assert.equal(deleteCustomCommand("cc7", "GONE"), true);
  assert.equal(deleteCustomCommand("cc7", "gone"), false);
});

test("getDefaultCommandSettings returns defaults when nothing is stored", () => {
  assert.deepEqual(getDefaultCommandSettings("dc1", "ping"), {
    guildId: "dc1",
    commandName: "ping",
    enabled: true,
    aliases: [],
    roleRestrict: [],
    channelRestrict: [],
    cooldownSeconds: 0,
  });
});

test("upsertDefaultCommandSettings persists and merges successive patches", () => {
  upsertDefaultCommandSettings("dc2", "ping", { enabled: false, aliases: ["p"], roleRestrict: ["r"], channelRestrict: ["c"], cooldownSeconds: 4 });
  assert.deepEqual(getDefaultCommandSettings("dc2", "ping"), {
    guildId: "dc2",
    commandName: "ping",
    enabled: false,
    aliases: ["p"],
    roleRestrict: ["r"],
    channelRestrict: ["c"],
    cooldownSeconds: 4,
  });
  const merged = upsertDefaultCommandSettings("dc2", "ping", { enabled: true });
  assert.equal(merged.enabled, true);
  assert.equal(getDefaultCommandSettings("dc2", "ping").enabled, true);
  assert.deepEqual(getDefaultCommandSettings("dc2", "ping").aliases, ["p"]);
});

// ---- templates ----

test("upsertTemplate creates with defaults, lists, and gets by name and id", () => {
  const t = upsertTemplate("t1", "Welcome", { text: "hi" });
  assert.equal(t.name, "welcome");
  assert.equal(t.sticky, false);
  assert.equal(t.scheduledAt, null);
  assert.deepEqual(t.content, { text: "hi" });
  assert.deepEqual(getTemplate("t1", "WELCOME"), t);
  assert.deepEqual(getTemplateById(t.id), t);
  assert.equal(listTemplates("t1").length, 1);
});

test("upsertTemplate updates an existing template including sticky and schedule", () => {
  upsertTemplate("t2", "n", { text: "a" });
  const t = upsertTemplate("t2", "N", { text: "b" }, true, "2030-01-01T00:00:00Z");
  assert.equal(t.sticky, true);
  assert.equal(t.scheduledAt, "2030-01-01T00:00:00Z");
  assert.deepEqual(t.content, { text: "b" });
  assert.equal(listTemplates("t2").length, 1);
});

test("template lookups return null when missing", () => {
  assert.equal(getTemplate("t3", "nope"), null);
  assert.equal(getTemplateById(987654), null);
});

test("deleteTemplate returns true once and false afterwards", () => {
  upsertTemplate("t4", "del", {});
  assert.equal(deleteTemplate("t4", "DEL"), true);
  assert.equal(deleteTemplate("t4", "del"), false);
});

// ---- welcome messages ----

const welcome = (guildId: string, over: Partial<Omit<WelcomeMessage, "id">> = {}): Omit<WelcomeMessage, "id"> => ({
  guildId,
  type: "join",
  channelId: "ch",
  isDm: true,
  content: { text: "hello" },
  groupId: "grp",
  weight: 3,
  settings: { ignoreBots: true },
  enabled: true,
  ...over,
});

test("createWelcomeMessage stores and returns every field", () => {
  const m = createWelcomeMessage(welcome("w1"));
  assert.deepEqual({ ...m, id: 0 }, { ...welcome("w1"), id: 0 });
  assert.deepEqual(getWelcomeMessage("w1", m.id), m);
});

test("createWelcomeMessage stores false flags as false", () => {
  const m = createWelcomeMessage(welcome("w2", { isDm: false, enabled: false, channelId: null, groupId: null }));
  assert.equal(m.isDm, false);
  assert.equal(m.enabled, false);
  assert.equal(m.channelId, null);
  assert.equal(m.groupId, null);
});

test("getWelcomeMessage returns null for an unknown id or another guild", () => {
  const m = createWelcomeMessage(welcome("w3"));
  assert.equal(getWelcomeMessage("w3", 99999), null);
  assert.equal(getWelcomeMessage("w-other", m.id), null);
});

test("listWelcomeMessages can filter by type", () => {
  createWelcomeMessage(welcome("w4", { type: "join" }));
  createWelcomeMessage(welcome("w4", { type: "leave" }));
  assert.equal(listWelcomeMessages("w4").length, 2);
  assert.deepEqual(listWelcomeMessages("w4", "leave").map((m) => m.type), ["leave"]);
});

test("updateWelcomeMessage merges a patch and toggles booleans", () => {
  const m = createWelcomeMessage(welcome("w5"));
  const out = updateWelcomeMessage("w5", m.id, { isDm: false, enabled: false, weight: 9 })!;
  assert.equal(out.isDm, false);
  assert.equal(out.enabled, false);
  assert.equal(out.weight, 9);
  assert.deepEqual(out.content, { text: "hello" });
  const back = updateWelcomeMessage("w5", m.id, { isDm: true, enabled: true })!;
  assert.equal(back.isDm, true);
  assert.equal(back.enabled, true);
});

test("updateWelcomeMessage returns null for an unknown message", () => {
  assert.equal(updateWelcomeMessage("w6", 424242, { weight: 2 }), null);
});

test("deleteWelcomeMessage returns true once and false afterwards", () => {
  const m = createWelcomeMessage(welcome("w7"));
  assert.equal(deleteWelcomeMessage("w7", m.id), true);
  assert.equal(deleteWelcomeMessage("w7", m.id), false);
});

test("welcome message JSON columns fall back to empty objects when corrupt", () => {
  const m = createWelcomeMessage(welcome("w8"));
  db.prepare("UPDATE welcome_messages SET content='x', settings='y' WHERE id=?").run(m.id);
  const got = getWelcomeMessage("w8", m.id)!;
  assert.deepEqual(got.content, {});
  assert.deepEqual(got.settings, {});
});

const msg = (id: number, weight: number): WelcomeMessage => ({ ...welcome("pw"), id, weight });

test("pickWeighted returns null for an empty list", () => {
  assert.equal(pickWeighted([]), null);
});

test("pickWeighted returns the only message of a single-item list", () => {
  assert.equal(pickWeighted([msg(1, 5)])!.id, 1);
});

test("pickWeighted treats non-positive weights as 1 and always returns a list member", () => {
  const list = [msg(1, 0), msg(2, -4), msg(3, 2)];
  const seen = new Set<number>();
  for (let i = 0; i < 400; i++) seen.add(pickWeighted(list)!.id);
  assert.deepEqual([...seen].sort(), [1, 2, 3]);
});

test("pickWeighted favours heavier messages", () => {
  const list = [msg(1, 1), msg(2, 1000)];
  let heavy = 0;
  for (let i = 0; i < 300; i++) if (pickWeighted(list)!.id === 2) heavy++;
  assert.ok(heavy > 250);
});

test("pickWeighted handles fractional weights and always returns a list member", () => {
  const list = [msg(1, 1.5), msg(2, 1.5)];
  const seen = new Set<number>();
  for (let i = 0; i < 200; i++) seen.add(pickWeighted(list)!.id);
  assert.deepEqual([...seen].sort(), [1, 2]);
});

// ---- reaction roles ----

test("createReactionRoleMessage applies defaults", () => {
  const m = createReactionRoleMessage({ guildId: "rr1", messageId: "m1", channelId: "c1" });
  assert.equal(m.mode, "normal");
  assert.equal(m.maxRolesPerUser, null);
  assert.deepEqual(m.whitelistRoleIds, []);
  assert.deepEqual(m.blacklistRoleIds, []);
  assert.deepEqual(m.entries, []);
});

test("createReactionRoleMessage stores provided options", () => {
  const m = createReactionRoleMessage({
    guildId: "rr2",
    messageId: "m2",
    channelId: "c2",
    mode: "unique" as any,
    maxRolesPerUser: 2,
    whitelistRoleIds: ["w"],
    blacklistRoleIds: ["b"],
  });
  assert.equal(m.mode, "unique");
  assert.equal(m.maxRolesPerUser, 2);
  assert.deepEqual(m.whitelistRoleIds, ["w"]);
  assert.deepEqual(m.blacklistRoleIds, ["b"]);
});

test("reaction role entries are attached to the message and can be removed", () => {
  const m = createReactionRoleMessage({ guildId: "rr3", messageId: "m3", channelId: "c" });
  const e1 = addReactionRoleEntry(m.id, "A", "role1");
  const e2 = addReactionRoleEntry(m.id, "B", "role2", ["role1"]);
  assert.deepEqual(e1.removeRoleIds, []);
  assert.deepEqual(e2.removeRoleIds, ["role1"]);
  assert.deepEqual(getReactionRoleMessage("m3")!.entries.map((e) => e.emoji), ["A", "B"]);
  removeReactionRoleEntry(m.id, "A");
  assert.deepEqual(getReactionRoleMessage("m3")!.entries.map((e) => e.emoji), ["B"]);
});

test("getReactionRoleMessage returns null for an unknown message id", () => {
  assert.equal(getReactionRoleMessage("missing"), null);
});

test("listReactionRoleMessages is scoped to the guild", () => {
  createReactionRoleMessage({ guildId: "rr4", messageId: "m4", channelId: "c" });
  createReactionRoleMessage({ guildId: "rr5", messageId: "m5", channelId: "c" });
  assert.deepEqual(listReactionRoleMessages("rr4").map((m) => m.messageId), ["m4"]);
});

test("deleteReactionRoleMessage removes the message and cascades to its entries", () => {
  const m = createReactionRoleMessage({ guildId: "rr6", messageId: "m6", channelId: "c" });
  addReactionRoleEntry(m.id, "A", "r");
  assert.equal(deleteReactionRoleMessage("wrong", m.id), false);
  assert.equal(deleteReactionRoleMessage("rr6", m.id), true);
  assert.equal(deleteReactionRoleMessage("rr6", m.id), false);
  assert.equal((db.prepare("SELECT COUNT(*) c FROM reaction_role_entries WHERE reaction_role_id=?").get(m.id) as any).c, 0);
});

// ---- role connections ----

const conn = (guildId: string, over: Record<string, unknown> = {}) => ({
  guildId,
  mainRoleId: "main",
  logic: "AND" as any,
  conditions: [{ roleId: "r", has: true }],
  enabled: true,
  ...over,
});

test("createRoleConnection stores and lists a connection", () => {
  const c = createRoleConnection(conn("rc1"));
  assert.deepEqual({ ...c, id: 0 }, { ...conn("rc1"), id: 0 });
  assert.deepEqual(listRoleConnections("rc1"), [c]);
});

test("createRoleConnection stores a disabled connection as disabled", () => {
  assert.equal(createRoleConnection(conn("rc2", { enabled: false })).enabled, false);
});

test("updateRoleConnection merges a patch and toggles enabled", () => {
  const c = createRoleConnection(conn("rc3"));
  const off = updateRoleConnection("rc3", c.id, { enabled: false, logic: "OR" as any })!;
  assert.equal(off.enabled, false);
  assert.equal(off.logic, "OR");
  assert.equal(off.mainRoleId, "main");
  assert.equal(updateRoleConnection("rc3", c.id, { enabled: true })!.enabled, true);
});

test("updateRoleConnection returns null for an unknown connection or another guild", () => {
  const c = createRoleConnection(conn("rc4"));
  assert.equal(updateRoleConnection("rc4", 99999, { enabled: false }), null);
  assert.equal(updateRoleConnection("other", c.id, { enabled: false }), null);
});

test("deleteRoleConnection returns true once and false afterwards", () => {
  const c = createRoleConnection(conn("rc5"));
  assert.equal(deleteRoleConnection("rc5", c.id), true);
  assert.equal(deleteRoleConnection("rc5", c.id), false);
});

// ---- social subscriptions ----

const sub = (guildId: string, over: Record<string, unknown> = {}) => ({
  guildId,
  platform: "twitch" as any,
  externalId: "ext",
  displayName: "Name",
  channelId: "ch",
  webhookUrl: "https://w",
  messageTemplate: "tpl",
  pingRoleId: "pr",
  autoPublish: true,
  deleteWhenOffline: true,
  ...over,
});

test("addSubscription stores fields and starts with empty live state", () => {
  const s = addSubscription(sub("s1"));
  assert.equal(s.autoPublish, true);
  assert.equal(s.deleteWhenOffline, true);
  assert.equal(s.lastSeenId, null);
  assert.equal(s.liveMessageId, null);
  assert.equal(s.isLive, false);
  assert.equal(s.displayName, "Name");
});

test("addSubscription stores false flags as false", () => {
  const s = addSubscription(sub("s2", { autoPublish: false, deleteWhenOffline: false }));
  assert.equal(s.autoPublish, false);
  assert.equal(s.deleteWhenOffline, false);
});

test("listSubscriptions can filter by platform and listAllSubscriptions spans guilds", () => {
  addSubscription(sub("s3", { platform: "twitch", externalId: "a" }));
  addSubscription(sub("s3", { platform: "youtube", externalId: "b" }));
  addSubscription(sub("s4", { platform: "youtube", externalId: "c" }));
  assert.equal(listSubscriptions("s3").length, 2);
  assert.deepEqual(listSubscriptions("s3", "youtube" as any).map((s) => s.externalId), ["b"]);
  const allYt = listAllSubscriptions("youtube" as any).filter((s) => ["s3", "s4"].includes(s.guildId));
  assert.deepEqual(allYt.map((s) => s.externalId).sort(), ["b", "c"]);
});

test("removeSubscription returns true once and false afterwards", () => {
  const s = addSubscription(sub("s5"));
  assert.equal(removeSubscription("s5", s.id), true);
  assert.equal(removeSubscription("s5", s.id), false);
});

test("updateSubscriptionState updates provided fields and keeps the others", () => {
  const s = addSubscription(sub("s6"));
  updateSubscriptionState(s.id, { lastSeenId: "v1", liveMessageId: "m1", isLive: true });
  let cur = listSubscriptions("s6")[0];
  assert.deepEqual([cur.lastSeenId, cur.liveMessageId, cur.isLive], ["v1", "m1", true]);
  updateSubscriptionState(s.id, { lastSeenId: "v2" });
  cur = listSubscriptions("s6")[0];
  assert.deepEqual([cur.lastSeenId, cur.liveMessageId, cur.isLive], ["v2", "m1", true]);
  updateSubscriptionState(s.id, { isLive: false });
  assert.equal(listSubscriptions("s6")[0].isLive, false);
});

test("updateSubscriptionState does nothing for an unknown subscription", () => {
  assert.doesNotThrow(() => updateSubscriptionState(999999, { isLive: true }));
  assert.equal(listAllSubscriptions("twitch" as any).some((s) => s.id === 999999), false);
});
