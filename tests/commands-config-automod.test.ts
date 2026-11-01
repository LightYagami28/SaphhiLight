import "./helpers/setup";
import assert from "node:assert/strict";
import test from "node:test";
import { ActivityType } from "discord.js";
import automod from "../src/bot/commands/config/automod";
import branding from "../src/bot/commands/config/branding";
import { getActiveClients } from "../src/bot/runner";
import { getAutomodRule, getJoinGuardConfig, listAutomodRules, updateAutomodRule } from "../src/database/repositories/automod";
import { getBrandingConfig, updateBrandingConfig } from "../src/database/repositories/branding";
import { decryptSecret } from "../src/shared/crypto";
import { description, fakeChannel, fakeGuild, fakeInteraction } from "./helpers/discordFakes";

process.env.ENCRYPTION_KEY ??= "test-encryption-key-0123456789abcdef";

let counter = 0;
const nextGuild = (prefix: string) => fakeGuild(`${prefix}-${++counter}`);

async function exec(command: any, opts: Record<string, any>) {
  const i = fakeInteraction(opts);
  await command.execute(i);
  return i;
}

// ---------------------------------------------------------------- /automod rules

const rule = (guild: any, sub: string, values: Record<string, unknown> = {}) => exec(automod, { guild, group: "rule", sub, values });

test("automod addkeyword creates a keyword rule with filtered, normalized actions", async () => {
  const guild = nextGuild("am");
  const i = await rule(guild, "addkeyword", { name: "Bad words", words: "foo,bar", actions: " Delete, WARN ,nonsense,ban" });
  const [stored] = listAutomodRules(guild.id);
  assert.equal(stored.name, "Bad words");
  assert.equal(stored.type, "keyword");
  assert.equal(stored.enabled, true);
  assert.deepEqual(stored.config, { words: ["foo", "bar"], regex: false });
  assert.deepEqual(stored.actions, ["delete", "warn", "ban"]);
  assert.match(description(i.replies[0]), new RegExp(`Rule \\*\\*Bad words\\*\\* created \\(ID \`${stored.id}\``));
});

test("automod addkeyword honours the regex flag", async () => {
  const guild = nextGuild("am");
  await rule(guild, "addkeyword", { name: "re", words: "a.*b", regex: true, actions: "delete" });
  assert.deepEqual(listAutomodRules(guild.id)[0].config, { words: ["a.*b"], regex: true });
});

test("automod addspam stores the message threshold", async () => {
  const guild = nextGuild("am");
  await rule(guild, "addspam", { name: "spam", threshold: 6, actions: "mute" });
  const [stored] = listAutomodRules(guild.id);
  assert.equal(stored.type, "spam");
  assert.deepEqual(stored.config, { messageThreshold: 6 });
});

test("automod addmentionspam stores the mention threshold", async () => {
  const guild = nextGuild("am");
  await rule(guild, "addmentionspam", { name: "mentions", threshold: 5, actions: "kick" });
  const [stored] = listAutomodRules(guild.id);
  assert.equal(stored.type, "mention_spam");
  assert.deepEqual(stored.config, { mentionThreshold: 5 });
});

test("automod addinvite creates an invite link rule", async () => {
  const guild = nextGuild("am");
  await rule(guild, "addinvite", { name: "invites", actions: "delete" });
  const [stored] = listAutomodRules(guild.id);
  assert.equal(stored.type, "invite_link");
  assert.deepEqual(stored.config, {});
});

test("automod addlink creates a link rule", async () => {
  const guild = nextGuild("am");
  await rule(guild, "addlink", { name: "links", actions: "report" });
  const [stored] = listAutomodRules(guild.id);
  assert.equal(stored.type, "link");
  assert.deepEqual(stored.actions, ["report"]);
});

test("automod addai creates an AI rule with the chosen sensitivity", async () => {
  const guild = nextGuild("am");
  await rule(guild, "addai", { name: "ai", sensitivity: "high", actions: "message" });
  const [stored] = listAutomodRules(guild.id);
  assert.equal(stored.type, "ai");
  assert.deepEqual(stored.config, { sensitivity: "high" });
});

test("automod rule creation is refused when no valid action is given", async () => {
  const guild = nextGuild("am");
  const i = await rule(guild, "addlink", { name: "links", actions: "nonsense, ,also-bad" });
  assert.match(description(i.replies[0]), /No valid actions provided/);
  assert.equal(i.replies[0].ephemeral, true);
  assert.equal(listAutomodRules(guild.id).length, 0);
});

test("automod rule list reports when empty and describes enabled and disabled rules", async () => {
  const guild = nextGuild("am");
  assert.equal(description((await rule(guild, "list")).replies[0]), "No automod rules configured.");
  await rule(guild, "addlink", { name: "links", actions: "delete,warn" });
  await rule(guild, "addinvite", { name: "invites", actions: "ban" });
  const [first, second] = listAutomodRules(guild.id);
  updateAutomodRule(guild.id, second.id, { enabled: false });
  const lines = description((await rule(guild, "list")).replies[0]).split("\n");
  assert.deepEqual(lines, [
    `\`#${first.id}\` **links** (link) - enabled - actions: delete, warn`,
    `\`#${second.id}\` **invites** (invite_link) - disabled - actions: ban`,
  ]);
});

test("automod rule remove deletes the rule and reports unknown ids", async () => {
  const guild = nextGuild("am");
  await rule(guild, "addlink", { name: "links", actions: "delete" });
  const [stored] = listAutomodRules(guild.id);
  assert.match(description((await rule(guild, "remove", { id: stored.id })).replies[0]), /Rule deleted/);
  assert.equal(getAutomodRule(guild.id, stored.id), null);
  assert.match(description((await rule(guild, "remove", { id: stored.id })).replies[0]), /Rule not found/);
});

test("automod rule toggle updates the state and reports unknown ids", async () => {
  const guild = nextGuild("am");
  await rule(guild, "addlink", { name: "links", actions: "delete" });
  const [stored] = listAutomodRules(guild.id);
  const off = await rule(guild, "toggle", { id: stored.id, enabled: false });
  assert.match(description(off.replies[0]), /Rule disabled/);
  assert.equal(getAutomodRule(guild.id, stored.id)!.enabled, false);
  const on = await rule(guild, "toggle", { id: stored.id, enabled: true });
  assert.match(description(on.replies[0]), /Rule enabled/);
  assert.match(description((await rule(guild, "toggle", { id: 987654, enabled: true })).replies[0]), /Rule not found/);
});

test("automod ignores unknown subcommands and groups", async () => {
  const guild = nextGuild("am");
  assert.equal((await rule(guild, "bogus")).replies.length, 0);
  assert.equal((await exec(automod, { guild, group: "other", sub: "list" })).replies.length, 0);
});

// ---------------------------------------------------------------- /automod joinguard

const jg = (guild: any, sub: string, values: Record<string, unknown> = {}) => exec(automod, { guild, group: "joinguard", sub, values });

test("automod joinguard configure applies every provided option", async () => {
  const guild = nextGuild("jg");
  const i = await jg(guild, "configure", {
    enabled: true,
    minaccountagehours: 48,
    blockdefaultavatar: true,
    action: "ban",
    logchannel: fakeChannel("jglog"),
  });
  assert.deepEqual(
    (({ enabled, minAccountAgeHours, blockDefaultAvatar, action, logChannelId }) => ({ enabled, minAccountAgeHours, blockDefaultAvatar, action, logChannelId }))(getJoinGuardConfig(guild.id)),
    { enabled: true, minAccountAgeHours: 48, blockDefaultAvatar: true, action: "ban", logChannelId: "jglog" },
  );
  assert.match(description(i.replies[0]), /Join Guard enabled\. Min age: 48h, action: ban\./);
});

test("automod joinguard configure can disable it and zero out options", async () => {
  const guild = nextGuild("jg");
  await jg(guild, "configure", { enabled: true, minaccountagehours: 10 });
  const i = await jg(guild, "configure", { enabled: false, minaccountagehours: 0, blockdefaultavatar: false });
  const config = getJoinGuardConfig(guild.id);
  assert.equal(config.enabled, false);
  assert.equal(config.minAccountAgeHours, 0);
  assert.equal(config.blockDefaultAvatar, false);
  assert.match(description(i.replies[0]), /Join Guard disabled\. Min age: 0h/);
});

test("automod joinguard configure without options keeps the current configuration", async () => {
  const guild = nextGuild("jg");
  const before = getJoinGuardConfig(guild.id);
  await jg(guild, "configure");
  assert.deepEqual(getJoinGuardConfig(guild.id), before);
});

test("automod joinguard status shows the configuration without a log channel", async () => {
  const guild = nextGuild("jg");
  const c = getJoinGuardConfig(guild.id);
  const text = description((await jg(guild, "status")).replies[0]);
  assert.equal(
    text,
    `**Enabled:** ${c.enabled}\n**Min account age:** ${c.minAccountAgeHours}h\n**Block default avatar:** ${c.blockDefaultAvatar}\n**Action:** ${c.action}\n**Log channel:** None`,
  );
});

test("automod joinguard status shows the configured log channel", async () => {
  const guild = nextGuild("jg");
  await jg(guild, "configure", { logchannel: fakeChannel("jglog") });
  assert.ok(description((await jg(guild, "status")).replies[0]).endsWith("**Log channel:** <#jglog>"));
});

// ---------------------------------------------------------------- /branding

const brand = (guild: any, sub: string, values: Record<string, unknown> = {}) => exec(branding, { guild, sub, values });
const VALID_TOKEN = `${"a".repeat(24)}.${"b".repeat(6)}.${"c".repeat(27)}`;

test("branding status shows an inactive subscription", async () => {
  const guild = nextGuild("br");
  const i = await brand(guild, "status");
  assert.match(description(i.replies[0]), /\*\*Status:\*\* inactive\n\*\*Tier:\*\* None\n\*\*Bot attached:\*\* No/);
  assert.equal(i.replies[0].ephemeral, true);
});

test("branding status shows the tier and an attached bot", async () => {
  const guild = nextGuild("br");
  updateBrandingConfig(guild.id, { status: "active", tier: "medium", assignedTokenRef: "ref" });
  const text = description((await brand(guild, "status")).replies[0]);
  assert.match(text, /\*\*Status:\*\* active\n\*\*Tier:\*\* medium\n\*\*Bot attached:\*\* Yes/);
});

test("branding settoken refuses when branding is not active", async () => {
  const guild = nextGuild("br");
  const i = await brand(guild, "settoken", { token: VALID_TOKEN });
  assert.match(description(i.replies[0]), /Custom Branding is not active/);
  assert.equal(getBrandingConfig(guild.id).assignedTokenRef, null);
});

test("branding settoken rejects values that do not look like a bot token", async () => {
  const guild = nextGuild("br");
  updateBrandingConfig(guild.id, { status: "active" });
  const i = await brand(guild, "settoken", { token: "not-a-token" });
  assert.match(description(i.replies[0]), /valid Discord bot token/);
  assert.equal(getBrandingConfig(guild.id).assignedTokenRef, null);
});

test("branding settoken stores the token encrypted", async () => {
  const guild = nextGuild("br");
  updateBrandingConfig(guild.id, { status: "active" });
  const i = await brand(guild, "settoken", { token: `  ${VALID_TOKEN}  ` });
  const ref = getBrandingConfig(guild.id).assignedTokenRef!;
  assert.notEqual(ref, VALID_TOKEN);
  assert.equal(decryptSecret(ref), VALID_TOKEN);
  assert.match(description(i.replies[0]), /Token saved and encrypted/);
  assert.equal(i.replies[0].ephemeral, true);
});

test("branding setidentity refuses when branding is inactive", async () => {
  const guild = nextGuild("br");
  const i = await brand(guild, "setidentity", { statustext: "hi" });
  assert.match(description(i.replies[0]), /No active branded instance/);
});

test("branding setidentity refuses when no bot token is attached", async () => {
  const guild = nextGuild("br");
  updateBrandingConfig(guild.id, { status: "active" });
  const i = await brand(guild, "setidentity", { statustext: "hi" });
  assert.match(description(i.replies[0]), /No active branded instance/);
});

function brandedGuild() {
  const guild = nextGuild("br");
  updateBrandingConfig(guild.id, { status: "active", assignedTokenRef: "ref" });
  (getActiveClients() as any[]).length = 0;
  return guild;
}

function fakeBotClient(extra: Record<string, unknown>) {
  const presences: any[] = [];
  return { presences, user: { setPresence: (p: any) => void presences.push(p) }, ...extra } as any;
}

test("branding setidentity stores the status and applies it to the matching branded client", async () => {
  const guild = brandedGuild();
  const client = fakeBotClient({ isBranded: true, brandedGuildIds: new Set([guild.id]) });
  (getActiveClients() as any[]).push(client);
  const i = await brand(guild, "setidentity", { statustext: "Serving you" });
  assert.equal(getBrandingConfig(guild.id).botStatusText, "Serving you");
  assert.deepEqual(client.presences, [{ activities: [{ name: "Serving you", type: ActivityType.Custom }] }]);
  assert.match(description(i.replies[0]), /Identity updated/);
});

test("branding setidentity does not touch clients of other guilds or main clients", async () => {
  const guild = brandedGuild();
  const other = fakeBotClient({ isBranded: true, brandedGuildIds: new Set(["someone-else"]) });
  const main = fakeBotClient({ isBranded: false, brandedGuildIds: new Set([guild.id]) });
  const noSet = fakeBotClient({ isBranded: true });
  (getActiveClients() as any[]).push(other, main, noSet);
  await brand(guild, "setidentity", { statustext: "Hello" });
  assert.deepEqual(other.presences, []);
  assert.deepEqual(main.presences, []);
  assert.deepEqual(noSet.presences, []);
});

test("branding setidentity without a status text clears it and leaves the presence alone", async () => {
  const guild = brandedGuild();
  updateBrandingConfig(guild.id, { botStatusText: "old" });
  const client = fakeBotClient({ isBranded: true, brandedGuildIds: new Set([guild.id]) });
  (getActiveClients() as any[]).push(client);
  await brand(guild, "setidentity");
  assert.equal(getBrandingConfig(guild.id).botStatusText, null);
  assert.deepEqual(client.presences, []);
});

test("branding setidentity copes with a matching client that is not logged in", async () => {
  const guild = brandedGuild();
  (getActiveClients() as any[]).push({ isBranded: true, brandedGuildIds: new Set([guild.id]), user: null });
  const i = await brand(guild, "setidentity", { statustext: "Hello" });
  assert.match(description(i.replies[0]), /Identity updated/);
});

test("branding setidentity applies the status when no branded client is running", async () => {
  const guild = brandedGuild();
  const i = await brand(guild, "setidentity", { statustext: "Hello" });
  assert.equal(getBrandingConfig(guild.id).botStatusText, "Hello");
  assert.match(description(i.replies[0]), /Identity updated/);
});

test("branding ignores unknown subcommands", async () => {
  const i = await brand(nextGuild("br"), "bogus");
  assert.equal(i.replies.length, 0);
});
