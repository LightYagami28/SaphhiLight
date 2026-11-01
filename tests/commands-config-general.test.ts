import "./helpers/setup";
import assert from "node:assert/strict";
import test from "node:test";
import general from "../src/bot/commands/config/general";
import logging from "../src/bot/commands/config/logging";
import modsettings from "../src/bot/commands/config/modsettings";
import { LOG_CATEGORIES } from "../src/shared/constants";
import { getGuildConfig, listBackups, logError, listErrorLogs } from "../src/database/repositories/guildConfig";
import { getLoggingConfig, isIgnored } from "../src/database/repositories/logging";
import { getModSettings, isRoleImmune, listImmuneRoles } from "../src/database/repositories/moderation";
import { description, fakeChannel, fakeGuild, fakeInteraction, fakeRole } from "./helpers/discordFakes";

let counter = 0;
const nextGuild = (prefix: string) => fakeGuild(`${prefix}-${++counter}`);

async function exec(command: any, opts: Record<string, any>) {
  const i = fakeInteraction(opts);
  await command.execute(i);
  return i;
}

// ---------------------------------------------------------------- /general

test("general update changes only the provided settings", async () => {
  const guild = nextGuild("gen");
  const before = getGuildConfig(guild.id);
  const i = await exec(general, { guild, sub: "update", values: { dateformat: "DD/MM/YYYY", durationlanguage: "it", deletedataonkick: false } });
  const after = getGuildConfig(guild.id);
  assert.equal(after.dateFormat, "DD/MM/YYYY");
  assert.equal(after.durationLanguage, "it");
  assert.equal(after.deleteDataOnKick, false);
  assert.match(description(i.replies[0]), /Date format: `DD\/MM\/YYYY`, language: `it`/);
  assert.equal(after.managerRoleIds.length, before.managerRoleIds.length);
});

test("general update without options keeps the current settings", async () => {
  const guild = nextGuild("gen");
  const before = getGuildConfig(guild.id);
  const i = await exec(general, { guild, sub: "update" });
  assert.deepEqual(getGuildConfig(guild.id), before);
  assert.match(description(i.replies[0]), /Settings updated/);
});

test("general backup stores a snapshot of the guild config", async () => {
  const guild = nextGuild("gen");
  const i = await exec(general, { guild, sub: "backup" });
  const backups = listBackups(guild.id);
  assert.equal(backups.length, 1);
  assert.match(description(i.replies[0]), new RegExp(`Backup #${(backups[0] as { id: number }).id} created`));
});

test("general managerrole add, list and remove maintain the manager roles", async () => {
  const guild = nextGuild("gen");
  const role = fakeRole("111111111111111111");
  const run = (sub: string, values: Record<string, unknown> = {}) => exec(general, { guild, group: "managerrole", sub, values });

  assert.equal(description((await run("list")).replies[0]), "No manager roles configured.");

  const added = await run("add", { role });
  assert.match(description(added.replies[0]), /Added <@&111111111111111111> as a manager role/);
  await run("add", { role });
  assert.deepEqual(getGuildConfig(guild.id).managerRoleIds, ["111111111111111111"]);
  assert.equal(description((await run("list")).replies[0]), "<@&111111111111111111>");

  const removed = await run("remove", { role });
  assert.match(description(removed.replies[0]), /Removed <@&111111111111111111> as a manager role/);
  assert.deepEqual(getGuildConfig(guild.id).managerRoleIds, []);
});

test("general errorlog view lists errors then clear removes them", async () => {
  const guild = nextGuild("gen");
  const view = () => exec(general, { guild, group: "errorlog", sub: "view" });

  const empty = await view();
  assert.equal(description(empty.replies[0]), "No errors logged.");
  assert.equal(empty.replies[0].ephemeral, true);

  logError(guild.id, "boom happened");
  const filled = await view();
  assert.match(description(filled.replies[0]), /boom happened/);

  const cleared = await exec(general, { guild, group: "errorlog", sub: "clear" });
  assert.match(description(cleared.replies[0]), /Error log cleared/);
  assert.equal(cleared.replies[0].ephemeral, true);
  assert.equal(listErrorLogs(guild.id).length, 0);
});

test("general ignores unknown subcommands", async () => {
  const i = await exec(general, { guild: nextGuild("gen"), sub: "bogus" });
  assert.equal(i.replies.length, 0);
});

// ---------------------------------------------------------------- /modsettings

test("modsettings update applies flags, channels and a parsed default mute duration", async () => {
  const guild = nextGuild("ms");
  const i = await exec(modsettings, {
    guild,
    sub: "update",
    values: {
      dmonpunish: true,
      dmonunpunish: false,
      mandatoryreason: true,
      modlogchannel: fakeChannel("modlog"),
      reportchannel: fakeChannel("reports"),
      defaultmuteduration: "2h",
    },
  });
  const settings = getModSettings(guild.id);
  assert.equal(settings.dmOnPunish, true);
  assert.equal(settings.dmOnUnpunish, false);
  assert.equal(settings.mandatoryReason, true);
  assert.equal(settings.modLogChannelId, "modlog");
  assert.equal(settings.reportChannelId, "reports");
  assert.equal(settings.defaultMuteDurationMs, 2 * 60 * 60 * 1000);
  assert.match(description(i.replies[0]), /Settings updated\. Default mute duration/);
});

test("modsettings update without options changes nothing", async () => {
  const guild = nextGuild("ms");
  const before = getModSettings(guild.id);
  await exec(modsettings, { guild, sub: "update" });
  assert.deepEqual(getModSettings(guild.id), before);
});

test("modsettings update rejects an unparsable default mute duration", async () => {
  const guild = nextGuild("ms");
  const before = getModSettings(guild.id);
  const i = await exec(modsettings, { guild, sub: "update", values: { defaultmuteduration: "later" } });
  assert.match(description(i.replies[0]), /Could not parse that duration/);
  assert.equal(i.replies[0].ephemeral, true);
  assert.deepEqual(getModSettings(guild.id), before);
});

test("modsettings immune add, list and remove maintain immune roles", async () => {
  const guild = nextGuild("ms");
  const role = fakeRole("222222222222222222");
  const run = (sub: string, values: Record<string, unknown> = {}) => exec(modsettings, { guild, group: "immune", sub, values });

  assert.equal(description((await run("list")).replies[0]), "No immune roles configured.");

  const added = await run("add", { role, scope: "ban" });
  assert.match(description(added.replies[0]), /Immune role added/);
  assert.equal(isRoleImmune(guild.id, ["222222222222222222"], "ban"), true);
  assert.equal(description((await run("list")).replies[0]), "<@&222222222222222222> - ban");

  const removed = await run("remove", { role, scope: "ban" });
  assert.match(description(removed.replies[0]), /Immune role removed/);
  assert.equal(listImmuneRoles(guild.id).length, 0);
});

test("modsettings ignores unknown subcommands", async () => {
  const i = await exec(modsettings, { guild: nextGuild("ms"), sub: "bogus" });
  assert.equal(i.replies.length, 0);
});

// ---------------------------------------------------------------- /logging

test("logging set routes one category to a channel and honours enabled", async () => {
  const guild = nextGuild("log");
  const channel = fakeChannel("logch");
  const i = await exec(logging, { guild, sub: "set", values: { category: LOG_CATEGORIES[0], channel } });
  assert.match(description(i.replies[0]), /will now log to <#logch>/);
  assert.deepEqual(getLoggingConfig(guild.id)[LOG_CATEGORIES[0]], { channelId: "logch", enabled: true });

  await exec(logging, { guild, sub: "set", values: { category: LOG_CATEGORIES[0], channel, enabled: false } });
  assert.equal(getLoggingConfig(guild.id)[LOG_CATEGORIES[0]].enabled, false);
});

test("logging setall points every category to the channel", async () => {
  const guild = nextGuild("log");
  const i = await exec(logging, { guild, sub: "setall", values: { channel: fakeChannel("all") } });
  assert.match(description(i.replies[0]), /All log categories now point to <#all>/);
  for (const cat of LOG_CATEGORIES) assert.equal(getLoggingConfig(guild.id)[cat].channelId, "all");
});

test("logging status lists enabled channels and disabled categories", async () => {
  const guild = nextGuild("log");
  await exec(logging, { guild, sub: "set", values: { category: LOG_CATEGORIES[0], channel: fakeChannel("only") } });
  const i = await exec(logging, { guild, sub: "status" });
  const lines = description(i.replies[0]).split("\n");
  assert.equal(lines.length, LOG_CATEGORIES.length);
  assert.ok(lines.includes(`\`${LOG_CATEGORIES[0]}\`: <#only>`));
  assert.ok(lines.includes(`\`${LOG_CATEGORIES[1]}\`: disabled`));
});

test("logging ignore add and remove maintain the ignore list", async () => {
  const guild = nextGuild("log");
  const run = (sub: string) => exec(logging, { guild, group: "ignore", sub, values: { type: "channel", id: "777" } });
  const added = await run("add");
  assert.match(description(added.replies[0]), /Now ignoring channel `777`/);
  assert.equal(isIgnored(guild.id, "channel", "777"), true);
  const removed = await run("remove");
  assert.match(description(removed.replies[0]), /No longer ignoring channel `777`/);
  assert.equal(isIgnored(guild.id, "channel", "777"), false);
});

test("logging ignore with an unknown subcommand replies nothing", async () => {
  const i = await exec(logging, { guild: nextGuild("log"), group: "ignore", sub: "bogus", values: { type: "channel", id: "1" } });
  assert.equal(i.replies.length, 0);
});

test("logging ignores unknown top-level subcommands", async () => {
  const i = await exec(logging, { guild: nextGuild("log"), sub: "bogus" });
  assert.equal(i.replies.length, 0);
});
