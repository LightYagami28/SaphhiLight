import "./helpers/setup";
import assert from "node:assert/strict";
import test from "node:test";
import { db } from "../src/database/db";
import {
  addPrefix,
  clearAllErrorLogs,
  clearErrorLog,
  createBackup,
  deleteAllGuildData,
  getBackup,
  getGuildConfig,
  getPrefixes,
  listBackups,
  listErrorLogs,
  logError,
  removePrefix,
  updateGuildConfig,
} from "../src/database/repositories/guildConfig";
import {
  addLoggingIgnore,
  getLoggingConfig,
  isIgnored,
  listLoggingIgnores,
  removeLoggingIgnore,
  setLoggingChannel,
  setLoggingChannelForAll,
} from "../src/database/repositories/logging";
import { addJoinRole, listJoinRoles, removeJoinRole } from "../src/database/repositories/joinRoles";
import { hasBoostedBefore, recordFirstBoost } from "../src/database/repositories/boostHistory";
import { getDashboardUser, upsertDashboardUser } from "../src/database/repositories/dashboardUsers";
import {
  findGuildByStripeCustomer,
  getBrandingConfig,
  listActiveBrandedGuilds,
  updateBrandingConfig,
} from "../src/database/repositories/branding";
import { DEFAULT_PREFIX, LOG_CATEGORIES } from "../src/shared/constants";

test("getGuildConfig creates a default row on first access", () => {
  const cfg = getGuildConfig("gc1");
  assert.equal(cfg.guildId, "gc1");
  assert.equal(cfg.durationLanguage, "en");
  assert.equal(cfg.errorLogEnabled, true);
  assert.equal(cfg.deleteDataOnKick, false);
  assert.deepEqual(cfg.managerRoleIds, []);
  assert.deepEqual(cfg.advancedPermissions, []);
});

test("updateGuildConfig persists a partial patch and keeps other fields", () => {
  const out = updateGuildConfig("gc2", {
    durationLanguage: "it",
    errorLogEnabled: false,
    deleteDataOnKick: true,
    managerRoleIds: ["r1"],
    advancedPermissions: [{ targetId: "u1", type: "user", modules: ["mod"] }],
  });
  assert.equal(out.durationLanguage, "it");
  const stored = getGuildConfig("gc2");
  assert.equal(stored.durationLanguage, "it");
  assert.equal(stored.errorLogEnabled, false);
  assert.equal(stored.deleteDataOnKick, true);
  assert.deepEqual(stored.managerRoleIds, ["r1"]);
  assert.equal(stored.advancedPermissions[0].targetId, "u1");
  assert.equal(stored.dateFormat, "DD/MM/YYYY - HH:mm");
});

test("updateGuildConfig can switch booleans back off", () => {
  updateGuildConfig("gc3", { errorLogEnabled: true, deleteDataOnKick: false });
  const stored = getGuildConfig("gc3");
  assert.equal(stored.errorLogEnabled, true);
  assert.equal(stored.deleteDataOnKick, false);
});

test("getGuildConfig falls back to empty arrays on corrupt JSON columns", () => {
  getGuildConfig("gc4");
  db.prepare("UPDATE guild_config SET manager_role_ids = 'x', advanced_permissions = 'y' WHERE guild_id = 'gc4'").run();
  const cfg = getGuildConfig("gc4");
  assert.deepEqual(cfg.managerRoleIds, []);
  assert.deepEqual(cfg.advancedPermissions, []);
});

test("getPrefixes returns the default prefix when none is stored", () => {
  assert.deepEqual(getPrefixes("gp1"), [DEFAULT_PREFIX]);
});

test("addPrefix stores prefixes without duplicates and removePrefix deletes them", () => {
  addPrefix("gp2", "!");
  addPrefix("gp2", "!");
  addPrefix("gp2", "?");
  assert.deepEqual(getPrefixes("gp2").sort(), ["!", "?"]);
  removePrefix("gp2", "!");
  assert.deepEqual(getPrefixes("gp2"), ["?"]);
});

test("logError stores context when given and null otherwise", () => {
  logError("ge1", "first", "ctx");
  logError("ge1", "second");
  const logs = listErrorLogs("ge1") as any[];
  assert.equal(logs.length, 2);
  assert.equal(logs[0].message, "second");
  assert.equal(logs[0].context, null);
  assert.equal(logs[1].context, "ctx");
});

test("listErrorLogs honours the limit", () => {
  for (let i = 0; i < 4; i++) logError("ge2", `m${i}`);
  assert.equal(listErrorLogs("ge2", 2).length, 2);
});

test("clearErrorLog removes one entry and clearAllErrorLogs removes the rest", () => {
  logError("ge3", "a");
  logError("ge3", "b");
  const [newest] = listErrorLogs("ge3") as any[];
  clearErrorLog("ge3", newest.id);
  assert.equal(listErrorLogs("ge3").length, 1);
  clearAllErrorLogs("ge3");
  assert.equal(listErrorLogs("ge3").length, 0);
});

test("createBackup/getBackup round-trips data and listBackups is scoped to the guild", () => {
  const id = createBackup("gb1", { a: [1, 2] });
  assert.equal(typeof id, "number");
  assert.deepEqual(getBackup("gb1", id), { a: [1, 2] });
  assert.equal(listBackups("gb1").length, 1);
  assert.equal(listBackups("gb1", 0).length, 0);
  assert.equal(listBackups("other").length, 0);
});

test("getBackup returns null for an unknown backup or another guild", () => {
  const id = createBackup("gb2", {});
  assert.equal(getBackup("gb2", id + 100), null);
  assert.equal(getBackup("gb-other", id), null);
});

test("deleteAllGuildData wipes the guild's rows but not other guilds", () => {
  getGuildConfig("gd1");
  getGuildConfig("gd2");
  addPrefix("gd1", "!");
  logError("gd1", "x");
  createBackup("gd1", {});
  deleteAllGuildData("gd1");
  assert.equal((db.prepare("SELECT COUNT(*) c FROM guild_config WHERE guild_id='gd1'").get() as any).c, 0);
  assert.equal((db.prepare("SELECT COUNT(*) c FROM prefixes WHERE guild_id='gd1'").get() as any).c, 0);
  assert.equal(listErrorLogs("gd1").length, 0);
  assert.equal(listBackups("gd1").length, 0);
  assert.equal((db.prepare("SELECT COUNT(*) c FROM guild_config WHERE guild_id='gd2'").get() as any).c, 1);
});

// ---- logging ----

test("getLoggingConfig returns every category disabled by default", () => {
  const cfg = getLoggingConfig("l1");
  assert.deepEqual(Object.keys(cfg).sort(), [...LOG_CATEGORIES].sort());
  for (const c of LOG_CATEGORIES) assert.deepEqual(cfg[c], { channelId: null, enabled: false });
});

test("setLoggingChannel upserts a single category", () => {
  const cat = LOG_CATEGORIES[0];
  setLoggingChannel("l2", cat, "c1", true);
  setLoggingChannel("l2", cat, "c2", false);
  const cfg = getLoggingConfig("l2");
  assert.deepEqual(cfg[cat], { channelId: "c2", enabled: false });
  assert.deepEqual(cfg[LOG_CATEGORIES[1]], { channelId: null, enabled: false });
});

test("setLoggingChannelForAll enables every category by default", () => {
  setLoggingChannelForAll("l3", "chan");
  const cfg = getLoggingConfig("l3");
  for (const c of LOG_CATEGORIES) assert.deepEqual(cfg[c], { channelId: "chan", enabled: true });
});

test("setLoggingChannelForAll can set categories as disabled", () => {
  setLoggingChannelForAll("l4", "chan", false);
  for (const c of LOG_CATEGORIES) assert.equal(getLoggingConfig("l4")[c].enabled, false);
});

test("logging ignores can be added, listed, checked and removed", () => {
  addLoggingIgnore("l5", "channel", "c1");
  addLoggingIgnore("l5", "channel", "c1");
  addLoggingIgnore("l5", "role", "r1");
  assert.equal(listLoggingIgnores("l5").length, 2);
  assert.equal(isIgnored("l5", "channel", "c1"), true);
  assert.equal(isIgnored("l5", "user", "c1"), false);
  removeLoggingIgnore("l5", "channel", "c1");
  assert.equal(isIgnored("l5", "channel", "c1"), false);
  assert.deepEqual(listLoggingIgnores("l5"), [{ targetType: "role", targetId: "r1" }]);
});

// ---- join roles ----

test("addJoinRole stores flags and listJoinRoles returns them", () => {
  const role = addJoinRole({
    guildId: "j1",
    roleId: "r1",
    delaySeconds: 30,
    requiresRulesScreening: true,
    isBotRole: true,
    userId: "u1",
  });
  assert.equal(role.requiresRulesScreening, true);
  assert.equal(role.isBotRole, true);
  assert.equal(role.userId, "u1");
  assert.deepEqual(listJoinRoles("j1"), [role]);
});

test("addJoinRole stores false flags as false", () => {
  const role = addJoinRole({
    guildId: "j2",
    roleId: "r2",
    delaySeconds: 0,
    requiresRulesScreening: false,
    isBotRole: false,
    userId: null,
  });
  assert.equal(role.requiresRulesScreening, false);
  assert.equal(role.isBotRole, false);
  assert.equal(role.userId, null);
});

test("removeJoinRole returns true only when a row of that guild was deleted", () => {
  const role = addJoinRole({
    guildId: "j3",
    roleId: "r",
    delaySeconds: 0,
    requiresRulesScreening: false,
    isBotRole: false,
    userId: null,
  });
  assert.equal(removeJoinRole("wrong-guild", role.id), false);
  assert.equal(removeJoinRole("j3", role.id), true);
  assert.equal(removeJoinRole("j3", role.id), false);
  assert.deepEqual(listJoinRoles("j3"), []);
});

// ---- boost history ----

test("hasBoostedBefore is false until recordFirstBoost is called and is idempotent", () => {
  assert.equal(hasBoostedBefore("b1", "u1"), false);
  recordFirstBoost("b1", "u1");
  recordFirstBoost("b1", "u1");
  assert.equal(hasBoostedBefore("b1", "u1"), true);
  assert.equal(hasBoostedBefore("b1", "u2"), false);
  assert.equal(hasBoostedBefore("b2", "u1"), false);
});

// ---- dashboard users ----

test("getDashboardUser returns null for an unknown user", () => {
  assert.equal(getDashboardUser("nobody"), null);
});

test("upsertDashboardUser inserts then updates the same user", () => {
  const base = {
    discordId: "d1",
    username: "alice",
    avatarUrl: null,
    accessToken: "a1",
    refreshToken: "r1",
    tokenExpiresAt: "2030-01-01",
  };
  upsertDashboardUser(base);
  assert.deepEqual(getDashboardUser("d1"), base);
  upsertDashboardUser({ ...base, username: "bob", avatarUrl: "https://x/y.png", accessToken: "a2" });
  const updated = getDashboardUser("d1")!;
  assert.equal(updated.username, "bob");
  assert.equal(updated.avatarUrl, "https://x/y.png");
  assert.equal(updated.accessToken, "a2");
  assert.equal(updated.refreshToken, "r1");
});

// ---- branding ----

test("getBrandingConfig creates an inactive default row", () => {
  const cfg = getBrandingConfig("br1");
  assert.equal(cfg.status, "inactive");
  assert.equal(cfg.tier, null);
  assert.equal(cfg.disableLoggingWebhooks, false);
  assert.equal(cfg.globalUserTracking, false);
});

test("updateBrandingConfig persists patches and booleans", () => {
  const merged = updateBrandingConfig("br2", {
    tier: "small",
    status: "active",
    stripeCustomerId: "cus_1",
    botUsername: "Bot",
    disableLoggingWebhooks: true,
    globalUserTracking: true,
    currentPeriodEnd: "2031-01-01",
  });
  assert.equal(merged.status, "active");
  const stored = getBrandingConfig("br2");
  assert.equal(stored.tier, "small");
  assert.equal(stored.stripeCustomerId, "cus_1");
  assert.equal(stored.botUsername, "Bot");
  assert.equal(stored.disableLoggingWebhooks, true);
  assert.equal(stored.globalUserTracking, true);
  assert.equal(stored.currentPeriodEnd, "2031-01-01");
});

test("updateBrandingConfig can switch booleans back off", () => {
  updateBrandingConfig("br3", { disableLoggingWebhooks: true, globalUserTracking: true });
  updateBrandingConfig("br3", { disableLoggingWebhooks: false, globalUserTracking: false });
  const stored = getBrandingConfig("br3");
  assert.equal(stored.disableLoggingWebhooks, false);
  assert.equal(stored.globalUserTracking, false);
});

test("findGuildByStripeCustomer finds the guild or returns null", () => {
  updateBrandingConfig("br4", { stripeCustomerId: "cus_find" });
  assert.equal(findGuildByStripeCustomer("cus_find")!.guildId, "br4");
  assert.equal(findGuildByStripeCustomer("cus_missing"), null);
});

test("listActiveBrandedGuilds returns only guilds with active status", () => {
  updateBrandingConfig("br5", { status: "active" });
  updateBrandingConfig("br6", { status: "canceled" });
  const ids = new Set(listActiveBrandedGuilds().map((b) => b.guildId));
  assert.ok(ids.has("br5"));
  assert.ok(!ids.has("br6"));
});
