import "./helpers/setup";
import assert from "node:assert/strict";
import test from "node:test";
import appealform from "../src/bot/commands/config/appealform";
import customcommand from "../src/bot/commands/config/customcommand";
import social from "../src/bot/commands/config/social";
import template from "../src/bot/commands/config/template";
import welcome from "../src/bot/commands/config/welcome";
import { getAppealForm, listAppealForms } from "../src/database/repositories/appeals";
import { getCustomCommand, getTemplate, listCustomCommands } from "../src/database/repositories/commands";
import { listSubscriptions } from "../src/database/repositories/social";
import { createWelcomeMessage, listWelcomeMessages } from "../src/database/repositories/welcome";
import { description, fakeChannel, fakeGuild, fakeInteraction, fakeMember, fakeRole, fakeUser } from "./helpers/discordFakes";

let counter = 0;
const nextGuild = (prefix: string) => fakeGuild(`${prefix}-${++counter}`);

/** Interaction whose invoking member outranks the roles used in these tests. */
async function exec(command: any, opts: Record<string, any>) {
  const guild = opts.guild;
  const user = fakeUser("mod");
  const i = fakeInteraction({ user, member: fakeMember(user, { guild, position: 10 }), ...opts });
  await command.execute(i);
  return i;
}

const ROLE_ID = "333333333333333333";
const goodRole = (guild: any) => guild.addRole(fakeRole(ROLE_ID, { position: 5 }));

// ---------------------------------------------------------------- /welcome

test("welcome create posts to the channel by default and stores the text", async () => {
  const guild = nextGuild("wel");
  const i = await exec(welcome, { guild, sub: "create", values: { type: "join", text: "Hello!", channel: fakeChannel("wc") } });
  const [stored] = listWelcomeMessages(guild.id);
  assert.equal(stored.channelId, "wc");
  assert.equal(stored.isDm, false);
  assert.equal(stored.content.text, "Hello!");
  assert.match(description(i.replies[0]), new RegExp(`Welcome message created \\(ID \`${stored.id}\``));
});

test("welcome create without a channel defaults to a DM", async () => {
  const guild = nextGuild("wel");
  await exec(welcome, { guild, sub: "create", values: { type: "join", text: "Hi" } });
  const [stored] = listWelcomeMessages(guild.id);
  assert.equal(stored.channelId, null);
  assert.equal(stored.isDm, true);
});

test("welcome create honours an explicit dm flag", async () => {
  const guild = nextGuild("wel");
  await exec(welcome, { guild, sub: "create", values: { type: "leave", text: "Bye", channel: fakeChannel("wc"), dm: true } });
  assert.equal(listWelcomeMessages(guild.id)[0].isDm, true);
});

test("welcome list reports when nothing is configured", async () => {
  const i = await exec(welcome, { guild: nextGuild("wel"), sub: "list" });
  assert.equal(description(i.replies[0]), "No welcome messages configured.");
});

test("welcome list shows channel and DM messages, disabled markers and truncated text", async () => {
  const guild = nextGuild("wel");
  const base = { guildId: guild.id, groupId: null, weight: 1, settings: {}, enabled: true };
  const inChannel = createWelcomeMessage({ ...base, type: "join", channelId: "wc", isDm: false, content: { text: "t".repeat(100) } });
  const dm = createWelcomeMessage({ ...base, type: "join", channelId: null, isDm: true, content: {}, enabled: false });
  const leave = createWelcomeMessage({ ...base, type: "leave", channelId: "wc", isDm: false, content: { text: "bye" } });

  const all = description((await exec(welcome, { guild, sub: "list" })).replies[0]).split("\n");
  assert.ok(all.includes(`\`#${inChannel.id}\` [join] <#wc> - ${"t".repeat(60)}`));
  assert.ok(all.includes(`\`#${dm.id}\` [join] *(disabled)* DM - `));
  assert.equal(all.length, 3);

  const onlyLeave = description((await exec(welcome, { guild, sub: "list", values: { type: "leave" } })).replies[0]);
  assert.equal(onlyLeave, `\`#${leave.id}\` [leave] <#wc> - bye`);
});

test("welcome delete removes a message and reports unknown ids", async () => {
  const guild = nextGuild("wel");
  await exec(welcome, { guild, sub: "create", values: { type: "join", text: "x" } });
  const [stored] = listWelcomeMessages(guild.id);
  const ok = await exec(welcome, { guild, sub: "delete", values: { id: stored.id } });
  assert.match(description(ok.replies[0]), /Deleted/);
  assert.equal(listWelcomeMessages(guild.id).length, 0);
  const missing = await exec(welcome, { guild, sub: "delete", values: { id: stored.id } });
  assert.match(description(missing.replies[0]), /Not found/);
});

test("welcome toggle enables and disables a message and reports unknown ids", async () => {
  const guild = nextGuild("wel");
  await exec(welcome, { guild, sub: "create", values: { type: "join", text: "x" } });
  const [stored] = listWelcomeMessages(guild.id);
  const off = await exec(welcome, { guild, sub: "toggle", values: { id: stored.id, enabled: false } });
  assert.match(description(off.replies[0]), /Message disabled/);
  assert.equal(listWelcomeMessages(guild.id)[0].enabled, false);
  const on = await exec(welcome, { guild, sub: "toggle", values: { id: stored.id, enabled: true } });
  assert.match(description(on.replies[0]), /Message enabled/);
  const missing = await exec(welcome, { guild, sub: "toggle", values: { id: 424242, enabled: true } });
  assert.match(description(missing.replies[0]), /Not found/);
});

test("welcome ignores unknown subcommands", async () => {
  const i = await exec(welcome, { guild: nextGuild("wel"), sub: "bogus" });
  assert.equal(i.replies.length, 0);
});

// ---------------------------------------------------------------- /social

const textChannel = (guild: any, id: string) => fakeChannel(id, { guildId: guild.id });

test("social add stores a subscription with the optional settings", async () => {
  const guild = nextGuild("soc");
  const i = await exec(social, {
    guild,
    sub: "add",
    values: {
      platform: "youtube",
      externalid: "UC123",
      channel: textChannel(guild, "sc"),
      displayname: "Cool Channel",
      message: "New video!",
      pingrole: fakeRole("999"),
      autopublish: true,
    },
  });
  const [stored] = listSubscriptions(guild.id);
  assert.equal(stored.externalId, "UC123");
  assert.equal(stored.displayName, "Cool Channel");
  assert.equal(stored.channelId, "sc");
  assert.equal(stored.messageTemplate, "New video!");
  assert.equal(stored.pingRoleId, "999");
  assert.equal(stored.autoPublish, true);
  const text = description(i.replies[0]);
  assert.match(text, /Subscription added .* for \*\*youtube\*\*: `UC123` → <#sc>\./);
  assert.ok(!text.includes("TikTok"));
});

test("social add defaults optional settings and warns about TikTok scraping", async () => {
  const guild = nextGuild("soc");
  const i = await exec(social, { guild, sub: "add", values: { platform: "tiktok", externalid: "@someone", channel: textChannel(guild, "sc") } });
  const [stored] = listSubscriptions(guild.id);
  assert.equal(stored.pingRoleId, null);
  assert.equal(stored.autoPublish, false);
  assert.match(description(i.replies[0]), /TikTok has no official API/);
});

test("social add rejects channels from another guild", async () => {
  const guild = nextGuild("soc");
  const i = await exec(social, { guild, sub: "add", values: { platform: "twitch", externalid: "x", channel: fakeChannel("far", { guildId: "other" }) } });
  assert.match(description(i.replies[0]), /Pick a text channel in this server/);
  assert.equal(i.replies[0].ephemeral, true);
  assert.equal(listSubscriptions(guild.id).length, 0);
});

test("social add rejects channels that are not text based", async () => {
  const guild = nextGuild("soc");
  const channel = fakeChannel("vc", { guildId: guild.id, isTextBased: () => false });
  const i = await exec(social, { guild, sub: "add", values: { platform: "twitch", externalid: "x", channel } });
  assert.match(description(i.replies[0]), /Pick a text channel in this server/);
  assert.equal(listSubscriptions(guild.id).length, 0);
});

test("social list reports when nothing is subscribed, then lists subscriptions, optionally by platform", async () => {
  const guild = nextGuild("soc");
  assert.equal(description((await exec(social, { guild, sub: "list" })).replies[0]), "No subscriptions configured.");
  await exec(social, { guild, sub: "add", values: { platform: "youtube", externalid: "yt1", channel: textChannel(guild, "sc") } });
  await exec(social, { guild, sub: "add", values: { platform: "twitch", externalid: "tw1", channel: textChannel(guild, "sc") } });

  const all = description((await exec(social, { guild, sub: "list" })).replies[0]).split("\n");
  assert.equal(all.length, 2);
  const twitchOnly = description((await exec(social, { guild, sub: "list", values: { platform: "twitch" } })).replies[0]);
  assert.match(twitchOnly, /^`#\d+` \[twitch\] tw1 → <#sc>$/);
});

test("social remove deletes a subscription and reports unknown ids", async () => {
  const guild = nextGuild("soc");
  await exec(social, { guild, sub: "add", values: { platform: "youtube", externalid: "yt1", channel: textChannel(guild, "sc") } });
  const [stored] = listSubscriptions(guild.id);
  const ok = await exec(social, { guild, sub: "remove", values: { id: stored.id } });
  assert.match(description(ok.replies[0]), /Removed/);
  assert.equal(listSubscriptions(guild.id).length, 0);
  const missing = await exec(social, { guild, sub: "remove", values: { id: stored.id } });
  assert.match(description(missing.replies[0]), /Not found/);
});

test("social ignores unknown subcommands", async () => {
  const i = await exec(social, { guild: nextGuild("soc"), sub: "bogus" });
  assert.equal(i.replies.length, 0);
});

// ---------------------------------------------------------------- /appealform

test("appealform create stores an unpublished form and returns the dashboard link", async () => {
  const guild = nextGuild("af");
  const i = await exec(appealform, {
    guild,
    sub: "create",
    values: { name: "Ban appeal", description: "Tell us why", channel: fakeChannel("ac"), requirespunishment: false },
  });
  const [form] = listAppealForms(guild.id);
  assert.equal(form.name, "Ban appeal");
  assert.equal(form.description, "Tell us why");
  assert.equal(form.channelId, "ac");
  assert.equal(form.requiresPunishment, false);
  assert.equal(form.published, false);
  assert.ok(description(i.replies[0]).includes(`/appeal/${guild.id}/${form.id}`));
});

test("appealform create defaults to requiring a punishment and no channel", async () => {
  const guild = nextGuild("af");
  await exec(appealform, { guild, sub: "create", values: { name: "Plain" } });
  const [form] = listAppealForms(guild.id);
  assert.equal(form.requiresPunishment, true);
  assert.equal(form.channelId, null);
  assert.equal(form.description, null);
});

test("appealform publish toggles publication and reports unknown forms", async () => {
  const guild = nextGuild("af");
  await exec(appealform, { guild, sub: "create", values: { name: "F" } });
  const [form] = listAppealForms(guild.id);
  const on = await exec(appealform, { guild, sub: "publish", values: { id: form.id, published: true } });
  assert.match(description(on.replies[0]), /Form published/);
  assert.equal(getAppealForm(form.id)!.published, true);
  const off = await exec(appealform, { guild, sub: "publish", values: { id: form.id, published: false } });
  assert.match(description(off.replies[0]), /Form unpublished/);
  const missing = await exec(appealform, { guild, sub: "publish", values: { id: 987654, published: true } });
  assert.match(description(missing.replies[0]), /Not found/);
});

test("appealform list reports when empty, then shows drafts and published forms", async () => {
  const guild = nextGuild("af");
  assert.equal(description((await exec(appealform, { guild, sub: "list" })).replies[0]), "No appeal forms configured.");
  await exec(appealform, { guild, sub: "create", values: { name: "Draft" } });
  await exec(appealform, { guild, sub: "create", values: { name: "Live" } });
  const forms = listAppealForms(guild.id);
  await exec(appealform, { guild, sub: "publish", values: { id: forms[1].id, published: true } });
  const lines = description((await exec(appealform, { guild, sub: "list" })).replies[0]).split("\n");
  assert.ok(lines.includes(`\`#${forms[0].id}\` **Draft** (draft)`));
  assert.ok(lines.includes(`\`#${forms[1].id}\` **Live** (published)`));
});

test("appealform delete removes a form and reports unknown ids", async () => {
  const guild = nextGuild("af");
  await exec(appealform, { guild, sub: "create", values: { name: "Gone" } });
  const [form] = listAppealForms(guild.id);
  const ok = await exec(appealform, { guild, sub: "delete", values: { id: form.id } });
  assert.match(description(ok.replies[0]), /Deleted/);
  assert.equal(getAppealForm(form.id), null);
  const missing = await exec(appealform, { guild, sub: "delete", values: { id: form.id } });
  assert.match(description(missing.replies[0]), /Not found/);
});

test("appealform ignores unknown subcommands", async () => {
  const i = await exec(appealform, { guild: nextGuild("af"), sub: "bogus" });
  assert.equal(i.replies.length, 0);
});

// ---------------------------------------------------------------- /customcommand

const cc = (guild: any, sub: string, values: Record<string, unknown> = {}) => exec(customcommand, { guild, sub, values });

test("customcommand create normalizes the name and applies defaults", async () => {
  const guild = nextGuild("cc");
  const i = await cc(guild, "create", { name: "My Cmd" });
  const stored = getCustomCommand(guild.id, "mycmd")!;
  assert.equal(stored.prefixEnabled, true);
  assert.equal(stored.slashEnabled, false);
  assert.equal(stored.cooldownSeconds, 0);
  assert.deepEqual(stored.actions, []);
  assert.match(description(i.replies[0]), /Custom command `mycmd` created\/reset/);
});

test("customcommand create stores the provided flags and resets existing actions", async () => {
  const guild = nextGuild("cc");
  await cc(guild, "create", { name: "hello" });
  await cc(guild, "addaction", { name: "hello", type: "send_channel", content: "hi" });
  await cc(guild, "create", { name: "hello", prefixenabled: false, slashenabled: true, cooldown: 30, autodelete: 5 });
  const stored = getCustomCommand(guild.id, "hello")!;
  assert.equal(stored.prefixEnabled, false);
  assert.equal(stored.slashEnabled, true);
  assert.equal(stored.cooldownSeconds, 30);
  assert.equal(stored.autoDeleteSeconds, 5);
  assert.deepEqual(stored.actions, []);
});

test("customcommand addaction requires an existing command", async () => {
  const guild = nextGuild("cc");
  const i = await cc(guild, "addaction", { name: "nope", type: "send_channel" });
  assert.match(description(i.replies[0]), /No such custom command/);
  assert.equal(i.replies[0].ephemeral, true);
});

test("customcommand addaction appends a plain action with content", async () => {
  const guild = nextGuild("cc");
  await cc(guild, "create", { name: "hello" });
  const i = await cc(guild, "addaction", { name: "hello", type: "send_channel", content: "hi there" });
  assert.match(description(i.replies[0]), /Action added to `hello` \(1 total\)/);
  assert.deepEqual(getCustomCommand(guild.id, "hello")!.actions, [{ type: "send_channel", content: "hi there" }]);
});

test("customcommand addaction accepts a text channel from this guild", async () => {
  const guild = nextGuild("cc");
  await cc(guild, "create", { name: "hello" });
  await cc(guild, "addaction", { name: "hello", type: "send_specific_channel", channel: textChannel(guild, "target") });
  assert.equal(getCustomCommand(guild.id, "hello")!.actions[0].channelId, "target");
});

test("customcommand addaction rejects channels from another guild or non-text channels", async () => {
  const guild = nextGuild("cc");
  await cc(guild, "create", { name: "hello" });
  const foreign = await cc(guild, "addaction", { name: "hello", type: "send_specific_channel", channel: fakeChannel("far", { guildId: "other" }) });
  assert.match(description(foreign.replies[0]), /Pick a text channel in this server/);
  const voice = await cc(guild, "addaction", { name: "hello", type: "send_specific_channel", channel: fakeChannel("vc", { guildId: guild.id, isTextBased: () => false }) });
  assert.match(description(voice.replies[0]), /Pick a text channel in this server/);
  assert.equal(getCustomCommand(guild.id, "hello")!.actions.length, 0);
});

test("customcommand addaction stores role actions for assignable roles", async () => {
  const guild = nextGuild("cc");
  const role = goodRole(guild);
  await cc(guild, "create", { name: "hello" });
  const i = await cc(guild, "addaction", { name: "hello", type: "add_role", role });
  assert.match(description(i.replies[0]), /Action added/);
  assert.equal(getCustomCommand(guild.id, "hello")!.actions[0].roleId, ROLE_ID);
});

test("customcommand addaction rejects role actions for roles the bot cannot assign", async () => {
  const guild = nextGuild("cc");
  await cc(guild, "create", { name: "hello" });
  const i = await cc(guild, "addaction", { name: "hello", type: "toggle_role", role: fakeRole("444444444444444444") });
  assert.match(description(i.replies[0]), /does not exist in this server/);
  assert.equal(getCustomCommand(guild.id, "hello")!.actions.length, 0);
});

test("customcommand addaction does not validate roles for non-role actions", async () => {
  const guild = nextGuild("cc");
  await cc(guild, "create", { name: "hello" });
  await cc(guild, "addaction", { name: "hello", type: "dm_user", role: fakeRole("555555555555555555") });
  assert.equal(getCustomCommand(guild.id, "hello")!.actions.length, 1);
});

test("customcommand list reports when empty and then describes commands", async () => {
  const guild = nextGuild("cc");
  assert.equal(description((await cc(guild, "list")).replies[0]), "No custom commands configured.");
  await cc(guild, "create", { name: "one" });
  await cc(guild, "addaction", { name: "one", type: "send_channel" });
  assert.equal(description((await cc(guild, "list")).replies[0]), "`one` - 1 action(s), prefix: true, slash: false");
  assert.equal(listCustomCommands(guild.id).length, 1);
});

test("customcommand delete removes a command and reports unknown names", async () => {
  const guild = nextGuild("cc");
  await cc(guild, "create", { name: "gone" });
  assert.match(description((await cc(guild, "delete", { name: "gone" })).replies[0]), /Deleted/);
  assert.equal(getCustomCommand(guild.id, "gone"), null);
  assert.match(description((await cc(guild, "delete", { name: "gone" })).replies[0]), /Not found/);
});

test("customcommand ignores unknown subcommands", async () => {
  const i = await cc(nextGuild("cc"), "bogus");
  assert.equal(i.replies.length, 0);
});

// ---------------------------------------------------------------- /template

const tpl = (guild: any, sub: string, values: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => exec(template, { guild, sub, values, ...extra });

test("template create saves the text and keeps buttons when overwriting", async () => {
  const guild = nextGuild("tpl");
  const i = await tpl(guild, "create", { name: "welcome", text: "v1", sticky: true });
  assert.match(description(i.replies[0]), /Template `welcome` saved/);
  await tpl(guild, "addbutton", { name: "welcome", label: "Go", style: "Primary", actiontype: "send_channel" });
  await tpl(guild, "create", { name: "welcome", text: "v2" });
  const stored = getTemplate(guild.id, "welcome")!;
  assert.equal(stored.content.text, "v2");
  assert.equal(stored.content.buttons!.length, 1);
  assert.equal(stored.sticky, false);
});

test("template addbutton requires an existing template", async () => {
  const i = await tpl(nextGuild("tpl"), "addbutton", { name: "missing", label: "x", style: "Primary", actiontype: "send_channel" });
  assert.match(description(i.replies[0]), /Template not found/);
  assert.equal(i.replies[0].ephemeral, true);
});

test("template addbutton appends buttons with their actions", async () => {
  const guild = nextGuild("tpl");
  await tpl(guild, "create", { name: "t", text: "hello" });
  await tpl(guild, "addbutton", { name: "t", label: "One", style: "Success", actiontype: "send_channel", actioncontent: "clicked" });
  const i = await tpl(guild, "addbutton", { name: "t", label: "Two", style: "Danger", actiontype: "dm_user" });
  assert.match(description(i.replies[0]), /Button added to `t` \(2 total\)/);
  const buttons = getTemplate(guild.id, "t")!.content.buttons!;
  assert.deepEqual(buttons.map((b) => [b.label, b.style, b.action.type, b.action.content]), [
    ["One", "Success", "send_channel", "clicked"],
    ["Two", "Danger", "dm_user", undefined],
  ]);
  assert.match(buttons[0].id, /^[0-9a-f]{8}$/);
});

test("template addbutton stores role actions for assignable roles", async () => {
  const guild = nextGuild("tpl");
  const role = goodRole(guild);
  await tpl(guild, "create", { name: "t", text: "hello" });
  await tpl(guild, "addbutton", { name: "t", label: "Role", style: "Primary", actiontype: "toggle_role", actionrole: role });
  assert.equal(getTemplate(guild.id, "t")!.content.buttons![0].action.roleId, ROLE_ID);
});

test("template addbutton rejects role actions for unassignable roles", async () => {
  const guild = nextGuild("tpl");
  await tpl(guild, "create", { name: "t", text: "hello" });
  const i = await tpl(guild, "addbutton", { name: "t", label: "Role", style: "Primary", actiontype: "add_role", actionrole: fakeRole("666666666666666666") });
  assert.match(description(i.replies[0]), /does not exist in this server/);
  assert.equal(getTemplate(guild.id, "t")!.content.buttons, undefined);
});

test("template addbutton does not validate roles for non-role actions", async () => {
  const guild = nextGuild("tpl");
  await tpl(guild, "create", { name: "t", text: "hello" });
  await tpl(guild, "addbutton", { name: "t", label: "DM", style: "Secondary", actiontype: "dm_user", actionrole: fakeRole("666666666666666666") });
  assert.equal(getTemplate(guild.id, "t")!.content.buttons!.length, 1);
});

test("template send requires an existing template", async () => {
  const i = await tpl(nextGuild("tpl"), "send", { name: "missing" });
  assert.match(description(i.replies[0]), /Template not found/);
});

test("template send posts the rendered message to the chosen channel", async () => {
  const guild = nextGuild("tpl");
  await tpl(guild, "create", { name: "t", text: "announcement" });
  const target = fakeChannel("target");
  const i = await tpl(guild, "send", { name: "t", channel: target });
  assert.equal(target.calls.sent[0].content, "announcement");
  assert.match(description(i.replies[0]), /Sent `t` to <#target>/);
  assert.equal(i.replies[0].ephemeral, true);
});

test("template send defaults to the current channel", async () => {
  const guild = nextGuild("tpl");
  await tpl(guild, "create", { name: "t", text: "announcement" });
  const current = fakeChannel("current");
  await tpl(guild, "send", { name: "t" }, { channel: current });
  assert.equal(current.calls.sent.length, 1);
});

test("template list reports when empty and then describes templates", async () => {
  const guild = nextGuild("tpl");
  assert.equal(description((await tpl(guild, "list")).replies[0]), "No templates configured.");
  await tpl(guild, "create", { name: "plain", text: "a" });
  await tpl(guild, "create", { name: "fancy", text: "b", sticky: true });
  await tpl(guild, "addbutton", { name: "fancy", label: "L", style: "Primary", actiontype: "send_channel" });
  const lines = description((await tpl(guild, "list")).replies[0]).split("\n");
  assert.ok(lines.includes("`plain` - 0 button(s)"));
  assert.ok(lines.includes("`fancy` - 1 button(s) (sticky)"));
});

test("template delete removes a template and reports unknown names", async () => {
  const guild = nextGuild("tpl");
  await tpl(guild, "create", { name: "gone", text: "a" });
  assert.match(description((await tpl(guild, "delete", { name: "gone" })).replies[0]), /Deleted/);
  assert.equal(getTemplate(guild.id, "gone"), null);
  assert.match(description((await tpl(guild, "delete", { name: "gone" })).replies[0]), /Not found/);
});

test("template ignores unknown subcommands", async () => {
  const i = await tpl(nextGuild("tpl"), "bogus");
  assert.equal(i.replies.length, 0);
});
