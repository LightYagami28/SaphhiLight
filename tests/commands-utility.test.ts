import "./helpers/setup";
import assert from "node:assert/strict";
import test from "node:test";
import help from "../src/bot/commands/utility/help";
import ping from "../src/bot/commands/utility/ping";
import prefix from "../src/bot/commands/utility/prefix";
import roleinfo from "../src/bot/commands/moderation/roleinfo";
import userinfo from "../src/bot/commands/moderation/userinfo";
import { getPrefixes } from "../src/database/repositories/guildConfig";
import { createCase } from "../src/database/repositories/moderation";
import { description, fakeClient, fakeCtx, fakeGuild, fakeInteraction, fakeMember, fakeRole, fakeUser } from "./helpers/discordFakes";

test("ping reports the websocket latency", async () => {
  const ctx = fakeCtx({ client: fakeClient({ ws: { ping: 123 } }) });
  await (ping as any).execute(ctx);
  assert.match(description(ctx.replies[0]), /Pong.*123ms/);
});

test("help lists slash and simple commands grouped by capitalized category with the guild prefix", async () => {
  const client = fakeClient();
  client.commands.set("a", { kind: "simple", name: "alpha", category: "utility" });
  client.commands.set("b", { kind: "slash", data: { name: "beta" }, category: "utility" });
  client.commands.set("c", { kind: "simple", name: "gamma", category: "moderation" });
  const ctx = fakeCtx({ client, guild: fakeGuild("help-guild") });
  await (help as any).execute(ctx);
  const text = description(ctx.replies[0]);
  assert.ok(text.includes(`Prefix: \`${getPrefixes("help-guild")[0]}\``));
  assert.ok(text.includes("**Utility**\n`alpha`, `beta`"));
  assert.ok(text.includes("**Moderation**\n`gamma`"));
});

test("prefix add, list and remove change the stored prefixes", async () => {
  const guild = fakeGuild("prefix-guild");
  const run = async (sub: string, values: Record<string, unknown> = {}) => {
    const i = fakeInteraction({ guild, sub, values });
    await (prefix as any).execute(i);
    return i;
  };
  const added = await run("add", { prefix: "??" });
  assert.match(description(added.replies[0]), /Prefix added/);
  assert.ok(getPrefixes("prefix-guild").includes("??"));

  const listed = await run("list");
  assert.ok(description(listed.replies[0]).includes("`??`"));

  const removed = await run("remove", { prefix: "??" });
  assert.match(description(removed.replies[0]), /Prefix removed/);
  assert.ok(!getPrefixes("prefix-guild").includes("??"));
});

test("roleinfo replies with an error when the role is missing", async () => {
  const ctx = fakeCtx({ values: {} });
  await (roleinfo as any).execute(ctx);
  assert.match(description(ctx.replies[0]), /Role not found/);
});

test("roleinfo shows role details using the role color and Yes flags", async () => {
  const role = fakeRole("r1", { color: 0xff0000, hexColor: "#ff0000", position: 7, mentionable: true, hoist: true });
  role.members.set("m1", {});
  const ctx = fakeCtx({ values: { role } });
  await (roleinfo as any).execute(ctx);
  const embed = ctx.replies[0].embeds[0].data;
  assert.equal(embed.color, 0xff0000);
  assert.equal(embed.title, "role-r1");
  const byName = Object.fromEntries(embed.fields.map((f: any) => [f.name, f.value]));
  assert.deepEqual(byName, { ID: "r1", Color: "#ff0000", Members: "1", Position: "7", Mentionable: "Yes", Hoisted: "Yes" });
});

test("roleinfo falls back to the info color and No flags for a plain role", async () => {
  const ctx = fakeCtx({ values: { role: fakeRole("r2") } });
  await (roleinfo as any).execute(ctx);
  const embed = ctx.replies[0].embeds[0].data;
  assert.equal(embed.color, 0x5865f2);
  const byName = Object.fromEntries(embed.fields.map((f: any) => [f.name, f.value]));
  assert.equal(byName.Mentionable, "No");
  assert.equal(byName.Hoisted, "No");
});

test("userinfo for a non-member shows N/A roles, Unknown join date and the case count", async () => {
  const guild = fakeGuild("ui-guild");
  const target = fakeUser("500");
  createCase({ guildId: "ui-guild", type: "warn", userId: "500", moderatorId: "mod" });
  createCase({ guildId: "ui-guild", type: "ban", userId: "500", moderatorId: "mod" });
  const ctx = fakeCtx({ guild, values: { user: target } });
  await (userinfo as any).execute(ctx);
  const embed = ctx.replies[0].embeds[0].data;
  const byName = Object.fromEntries(embed.fields.map((f: any) => [f.name, f.value]));
  assert.equal(embed.title, target.tag);
  assert.equal(byName.Roles, "N/A");
  assert.equal(byName["Joined Server"], "Unknown");
  assert.equal(byName["Moderation Cases"], "2");
  assert.equal(byName["Account Created"], `<t:${Math.floor(target.createdTimestamp / 1000)}:R>`);
});

test("userinfo defaults to the invoking user and shows the member's roles and join date", async () => {
  const guild = fakeGuild("ui-guild-2");
  const caller = fakeUser("mod");
  const role = fakeRole("rr", { guildId: "ui-guild-2" });
  guild.addMember(fakeMember(caller, { roles: [guild.roles.everyone, role], joinedTimestamp: 1_700_000_000_000 }));
  const ctx = fakeCtx({ guild, user: caller });
  await (userinfo as any).execute(ctx);
  const byName = Object.fromEntries(ctx.replies[0].embeds[0].data.fields.map((f: any) => [f.name, f.value]));
  assert.equal(byName.Roles, "<@&rr>");
  assert.equal(byName["Joined Server"], "<t:1700000000:R>");
  assert.equal(byName["Moderation Cases"], "0");
});

test("userinfo shows None when the member only has the everyone role", async () => {
  const guild = fakeGuild("ui-guild-3");
  const u = fakeUser("77");
  guild.addMember(fakeMember(u, { roles: [guild.roles.everyone] }));
  const ctx = fakeCtx({ guild, values: { user: u } });
  await (userinfo as any).execute(ctx);
  const byName = Object.fromEntries(ctx.replies[0].embeds[0].data.fields.map((f: any) => [f.name, f.value]));
  assert.equal(byName.Roles, "None");
});
