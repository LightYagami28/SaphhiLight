import "./helpers/setup";
import test from "node:test";
import assert from "node:assert/strict";
import { MockAgent, setGlobalDispatcher } from "undici";
import { env } from "../src/shared/env";
import { inSequence } from "../src/shared/async";
import {
  fetchBotUserId,
  fetchChannelGuild,
  fetchGuildChannels,
  fetchGuildOwnerId,
  fetchGuildRoleRecords,
  fetchGuildRoles,
  fetchGuildSummary,
  fetchMemberRoleIds,
} from "../src/dashboard/discordApi";
import { validateModuleCreate } from "../src/dashboard/moduleGuards";
import { DISCORD_PERMISSIONS } from "../src/shared/guildSafety";

env.discordToken = "bot-token";

type Reply = { status: number; body?: unknown };
const seen: { path: string; auth: string }[] = [];
// Maps an exact API path (including query string) to its reply; anything else answers 404.
let routes = new Map<string, Reply>();

const agent = new MockAgent();
agent.disableNetConnect();
setGlobalDispatcher(agent);
agent
  .get("https://discord.com")
  .intercept({ path: () => true, method: "GET" })
  .reply((opts) => {
    const path = opts.path.replace("/api/v10", "");
    seen.push({ path, auth: String((opts.headers as Record<string, string>).Authorization) });
    const r = routes.get(path) ?? { status: 404 };
    return { statusCode: r.status, data: JSON.stringify(r.body ?? {}) };
  })
  .persist();

function serve(table: Record<string, Reply | unknown>): void {
  routes = new Map(
    Object.entries(table).map(([path, value]) => [path, (value as Reply)?.status ? (value as Reply) : { status: 200, body: value }]),
  );
}

test.beforeEach(() => {
  seen.length = 0;
  routes = new Map();
});

// Bot user id is cached for the rest of the process once resolved, so these run first and in order.
test("fetchBotUserId returns null when Discord refuses the request", async () => {
  serve({ "/users/@me": { status: 401 } });
  assert.equal(await fetchBotUserId(), null);
});

test("fetchBotUserId returns null when the response has no id", async () => {
  serve({ "/users/@me": {} });
  assert.equal(await fetchBotUserId(), null);
});

test("fetchBotUserId resolves the id with the bot token and caches it", async () => {
  serve({ "/users/@me": { id: "800000000000000001" } });
  assert.equal(await fetchBotUserId(), "800000000000000001");
  assert.equal(seen[0].auth, "Bot bot-token");
  serve({});
  assert.equal(await fetchBotUserId(), "800000000000000001");
  assert.equal(seen.length, 1);
});

test("fetchGuildChannels keeps only text, announcement and forum channels", async () => {
  serve({
    "/guilds/1/channels": [
      { id: "a", name: "general", type: 0, extra: true },
      { id: "b", name: "voice", type: 2 },
      { id: "c", name: "news", type: 5 },
      { id: "d", name: "forum", type: 15 },
    ],
  });
  assert.deepEqual(await fetchGuildChannels("1"), [
    { id: "a", name: "general", type: 0 },
    { id: "c", name: "news", type: 5 },
    { id: "d", name: "forum", type: 15 },
  ]);
});

test("fetchGuildChannels returns an empty list when Discord fails", async () => {
  assert.deepEqual(await fetchGuildChannels("1"), []);
});

test("fetchGuildRoles drops @everyone and sorts by position descending", async () => {
  serve({
    "/guilds/1/roles": [
      { id: "1", name: "@everyone", color: 0, position: 0 },
      { id: "r1", name: "Low", color: 1, position: 1, hoist: true },
      { id: "r2", name: "High", color: 2, position: 9 },
    ],
  });
  assert.deepEqual(await fetchGuildRoles("1"), [
    { id: "r2", name: "High", color: 2, position: 9 },
    { id: "r1", name: "Low", color: 1, position: 1 },
  ]);
});

test("fetchGuildRoles returns an empty list when Discord fails", async () => {
  assert.deepEqual(await fetchGuildRoles("1"), []);
});

test("fetchGuildRoleRecords converts permissions to bigint and defaults managed to false", async () => {
  serve({
    "/guilds/1/roles": [
      { id: "r1", position: 3, managed: true, permissions: "8" },
      { id: "r2", position: 2, permissions: "268435456" },
    ],
  });
  assert.deepEqual(await fetchGuildRoleRecords("1"), [
    { id: "r1", position: 3, managed: true, permissions: 8n },
    { id: "r2", position: 2, managed: false, permissions: 268435456n },
  ]);
});

test("fetchGuildRoleRecords returns null when Discord fails", async () => {
  assert.equal(await fetchGuildRoleRecords("1"), null);
});

test("fetchGuildRoleRecords returns null when a permission value is not numeric", async () => {
  serve({ "/guilds/1/roles": [{ id: "r1", position: 1, permissions: "not-a-number" }] });
  assert.equal(await fetchGuildRoleRecords("1"), null);
});

test("fetchMemberRoleIds returns the member's role ids", async () => {
  serve({ "/guilds/1/members/2": { roles: ["a", "b"] } });
  assert.deepEqual(await fetchMemberRoleIds("1", "2"), ["a", "b"]);
});

test("fetchMemberRoleIds returns null when the member is unknown or malformed", async () => {
  assert.equal(await fetchMemberRoleIds("1", "2"), null);
  serve({ "/guilds/1/members/2": { roles: "nope" } });
  assert.equal(await fetchMemberRoleIds("1", "2"), null);
});

test("fetchGuildOwnerId returns the owner id", async () => {
  serve({ "/guilds/1": { owner_id: "42" } });
  assert.equal(await fetchGuildOwnerId("1"), "42");
});

test("fetchGuildOwnerId returns null when the guild is unknown or has no owner field", async () => {
  assert.equal(await fetchGuildOwnerId("1"), null);
  serve({ "/guilds/1": {} });
  assert.equal(await fetchGuildOwnerId("1"), null);
});

test("fetchChannelGuild returns the guild and type of the channel", async () => {
  serve({ "/channels/9": { guild_id: "1", type: 0 } });
  assert.deepEqual(await fetchChannelGuild("9"), { guildId: "1", type: 0 });
});

test("fetchChannelGuild reports a null guild for channels outside guilds", async () => {
  serve({ "/channels/9": { type: 1 } });
  assert.deepEqual(await fetchChannelGuild("9"), { guildId: null, type: 1 });
});

test("fetchChannelGuild returns null when the channel is unknown or has no type", async () => {
  assert.equal(await fetchChannelGuild("9"), null);
  serve({ "/channels/9": { guild_id: "1" } });
  assert.equal(await fetchChannelGuild("9"), null);
});

test("fetchGuildSummary builds the icon url and member count", async () => {
  serve({ "/guilds/1?with_counts=true": { id: "1", name: "Guild", icon: "hash", approximate_member_count: 77 } });
  assert.deepEqual(await fetchGuildSummary("1"), {
    id: "1",
    name: "Guild",
    iconUrl: "https://cdn.discordapp.com/icons/1/hash.png",
    memberCount: 77,
  });
});

test("fetchGuildSummary tolerates guilds without icon or member count", async () => {
  serve({ "/guilds/1?with_counts=true": { id: "1", name: "Guild", icon: null } });
  assert.deepEqual(await fetchGuildSummary("1"), { id: "1", name: "Guild", iconUrl: null, memberCount: 0 });
});

test("fetchGuildSummary returns null when Discord fails", async () => {
  assert.equal(await fetchGuildSummary("1"), null);
});

// --- validateModuleCreate -------------------------------------------------------------------------------------

const G = "100000000000000001";
const ACTOR = "700000000000000001";
const BOT = "800000000000000001"; // matches the id cached by fetchBotUserId above
const OWNER = "900000000000000001";
const BOT_ROLE = "300000000000000001";
const ACTOR_ROLE = "500000000000000001";
const TARGET = "400000000000000001";
const ABOVE_BOT = "600000000000000001";
const ADMIN_ROLE = "610000000000000001";
const MANAGED = "620000000000000001";

const role = (id: string, position: number, permissions = "0", managed = false) => ({ id, position, permissions, managed });

function guildData(overrides: Record<string, Reply | unknown> = {}): Record<string, Reply | unknown> {
  return {
    [`/guilds/${G}/roles`]: [
      role(G, 0),
      role(BOT_ROLE, 10, String(DISCORD_PERMISSIONS.ManageRoles)),
      role(ACTOR_ROLE, 8),
      role(TARGET, 5),
      role(ABOVE_BOT, 12),
      role(ADMIN_ROLE, 3, String(DISCORD_PERMISSIONS.Administrator)),
      role(MANAGED, 2, "0", true),
    ],
    [`/guilds/${G}`]: { owner_id: OWNER },
    [`/guilds/${G}/members/${ACTOR}`]: { roles: [ACTOR_ROLE] },
    [`/guilds/${G}/members/${OWNER}`]: { roles: [] },
    [`/guilds/${G}/members/${BOT}`]: { roles: [BOT_ROLE] },
    "/users/@me": { id: BOT },
    ...overrides,
  };
}

test("validateModuleCreate allows modules it has no rules for", async () => {
  assert.deepEqual(await validateModuleCreate("welcome", G, ACTOR, {}), { ok: true, status: 200 });
});

test("validateModuleCreate rejects social subscriptions without a valid channel id", async () => {
  const results = await Promise.all([{}, { channelId: 5 }, { channelId: "abc" }].map((body) => validateModuleCreate("social", G, ACTOR, body)));
  for (const result of results) {
    assert.deepEqual(result, { ok: false, status: 400, error: "Choose a text channel in this server." });
  }
});

test("validateModuleCreate rejects social channels Discord cannot resolve", async () => {
  serve({});
  const result = await validateModuleCreate("social", G, ACTOR, { channelId: "123456789012345678" });
  assert.equal(result.ok, false);
  assert.equal(result.status, 400);
});

test("validateModuleCreate rejects social channels that belong to another guild", async () => {
  serve({ "/channels/123456789012345678": { guild_id: "999999999999999999", type: 0 } });
  const result = await validateModuleCreate("social", G, ACTOR, { channelId: "123456789012345678" });
  assert.equal(result.ok, false);
});

test("validateModuleCreate rejects social channels that cannot receive posts", async () => {
  serve({ "/channels/123456789012345678": { guild_id: G, type: 2 } });
  const result = await validateModuleCreate("social", G, ACTOR, { channelId: "123456789012345678" });
  assert.equal(result.ok, false);
});

test("validateModuleCreate accepts social channels inside the guild", async () => {
  serve({ "/channels/123456789012345678": { guild_id: G, type: 5 } });
  assert.deepEqual(await validateModuleCreate("social", G, ACTOR, { channelId: "123456789012345678" }), { ok: true, status: 200 });
});

test("validateModuleCreate accepts a join role below both the bot and the actor", async () => {
  serve(guildData());
  assert.deepEqual(await validateModuleCreate("joinroles", G, ACTOR, { roleId: TARGET }), { ok: true, status: 200 });
});

test("validateModuleCreate checks the main role of role connections", async () => {
  serve(guildData());
  assert.deepEqual(await validateModuleCreate("roleconnections", G, ACTOR, { mainRoleId: TARGET }), { ok: true, status: 200 });
  const denied = await validateModuleCreate("roleconnections", G, ACTOR, { mainRoleId: ADMIN_ROLE });
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 400);
});

test("validateModuleCreate rejects malformed role or user ids", async () => {
  serve(guildData());
  const cases = [
    [ACTOR, {}],
    [ACTOR, { roleId: 7 }],
    [ACTOR, { roleId: "short" }],
    ["short", { roleId: TARGET }],
  ] as const;
  const results = await Promise.all(cases.map(([user, body]) => validateModuleCreate("joinroles", G, user, body)));
  for (const result of results) {
    assert.deepEqual(result, { ok: false, status: 400, error: "That role does not exist in this server." });
  }
});

test("validateModuleCreate reports 503 when Discord data is unavailable", async () => {
  const unavailable = { status: 500 };
  await inSequence([`/guilds/${G}/roles`, `/guilds/${G}`, `/guilds/${G}/members/${ACTOR}`, `/guilds/${G}/members/${BOT}`], async (missing) => {
    serve(guildData({ [missing]: unavailable }));
    const result = await validateModuleCreate("joinroles", G, ACTOR, { roleId: TARGET });
    assert.deepEqual(result, { ok: false, status: 503, error: "Could not verify this change with Discord. Try again." }, missing);
  });
});

test("validateModuleCreate reports 503 when the bot member roles cannot be read", async () => {
  serve(guildData({ [`/guilds/${G}/members/${BOT}`]: { roles: "broken" } }));
  const result = await validateModuleCreate("joinroles", G, ACTOR, { roleId: TARGET });
  assert.equal(result.status, 503);
});

test("validateModuleCreate rejects roles that do not exist in the guild", async () => {
  serve(guildData());
  const result = await validateModuleCreate("joinroles", G, ACTOR, { roleId: "999999999999999999" });
  assert.deepEqual(result, { ok: false, status: 400, error: "That role does not exist in this server." });
});

test("validateModuleCreate rejects managed, elevated and too-high roles", async () => {
  serve(guildData());
  assert.match((await validateModuleCreate("joinroles", G, ACTOR, { roleId: MANAGED })).error ?? "", /Managed roles/);
  assert.match((await validateModuleCreate("joinroles", G, ACTOR, { roleId: ADMIN_ROLE })).error ?? "", /moderation or management/);
  assert.match((await validateModuleCreate("joinroles", G, ACTOR, { roleId: ABOVE_BOT })).error ?? "", /highest role must be above/);
});

test("validateModuleCreate rejects roles at or above the actor's highest role", async () => {
  serve(guildData({ [`/guilds/${G}/members/${ACTOR}`]: { roles: [TARGET] } }));
  const result = await validateModuleCreate("joinroles", G, ACTOR, { roleId: TARGET });
  assert.deepEqual(result, { ok: false, status: 403, error: "You can only configure roles below your highest role." });
});

test("validateModuleCreate lets the guild owner configure any eligible role", async () => {
  serve(guildData());
  assert.deepEqual(await validateModuleCreate("joinroles", G, OWNER, { roleId: TARGET }), { ok: true, status: 200 });
});

test("validateModuleCreate rejects role connections without a main role id", async () => {
  serve(guildData());
  const result = await validateModuleCreate("roleconnections", G, ACTOR, { mainRoleId: 5 });
  assert.deepEqual(result, { ok: false, status: 400, error: "That role does not exist in this server." });
});
