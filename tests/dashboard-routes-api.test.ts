import "./helpers/setup";
import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import session from "express-session";
import { MockAgent, getGlobalDispatcher, setGlobalDispatcher } from "undici";
import { inSequence } from "../src/shared/async";

process.env.ENCRYPTION_KEY = "test-encryption-key-for-dashboard-routes";
process.env.DISCORD_TOKEN = "bot-token";
process.env.DISCORD_CLIENT_ID = "client-id";
process.env.DISCORD_CLIENT_SECRET = "client-secret";
delete process.env.STRIPE_SECRET_KEY;
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SECRET_KEY;

// Source modules read process.env at import time, so they are loaded only after the variables above are set.
const { encryptSecret } = require("../src/shared/crypto");
const { env } = require("../src/shared/env");
const { upsertDashboardUser } = require("../src/database/repositories/dashboardUsers");
const { requireAuth } = require("../src/dashboard/middleware/requireAuth");
const { requireGuildAccess } = require("../src/dashboard/middleware/requireGuildAccess");
const { doubleCsrfProtection, generateCsrfToken } = require("../src/dashboard/middleware/csrf");
const generalApi = require("../src/dashboard/routes/api/general").default;
const moderationApi = require("../src/dashboard/routes/api/moderation").default;
const loggingApi = require("../src/dashboard/routes/api/logging").default;
const brandingApi = require("../src/dashboard/routes/api/branding").default;
const appealsApi = require("../src/dashboard/routes/api/appeals").default;
const modulesApi = require("../src/dashboard/routes/api/modules").default;
const externalApi = require("../src/dashboard/routes/api/external").default;
const { MODULES, getLoggingCategories } = require("../src/dashboard/modules");
const { LOG_CATEGORIES } = require("../src/shared/constants");
const appeals = require("../src/database/repositories/appeals");
const moderation = require("../src/database/repositories/moderation");
const guildConfig = require("../src/database/repositories/guildConfig");
const logging = require("../src/database/repositories/logging");
const welcomeRepo = require("../src/database/repositories/welcome");
const joinRolesRepo = require("../src/database/repositories/joinRoles");
const socialRepo = require("../src/database/repositories/social");
const commandsRepo = require("../src/database/repositories/commands");
const automodRepo = require("../src/database/repositories/automod");
const roleConnRepo = require("../src/database/repositories/roleConnections");

const GUILD = "100000000000000001";
const OTHER_GUILD = "100000000000000002";
const USER = "200000000000000001";
const OWNER = "200000000000000002";
const BOT = "200000000000000003";
const ROLE_EVERYONE = GUILD;
const ROLE_ACTOR = "500000000000000001"; // position 5
const ROLE_BOT = "500000000000000002"; // position 8, may manage roles
const ROLE_LOW = "500000000000000003"; // position 1, assignable
const ROLE_HIGH = "500000000000000004"; // position 7, above the actor, below the bot
const MANAGE_ROLES = String(1 << 28);

// --- fake Discord (undici MockAgent: no real network) -------------------------------------------------------
const discordReplies = new Map<string, { status: number; body: unknown }>();
const previousDispatcher = getGlobalDispatcher();
const agent = new MockAgent();
agent.disableNetConnect();
agent.enableNetConnect(/^127\.0\.0\.1:/); // only the ephemeral test server is reachable
agent
  .get("https://discord.com")
  .intercept({ path: () => true, method: () => true })
  .reply((opts) => {
    const hit = discordReplies.get(`${opts.method} ${opts.path}`);
    return {
      statusCode: hit?.status ?? 404,
      data: JSON.stringify(hit?.body ?? {}),
      responseOptions: { headers: { "content-type": "application/json" } },
    };
  })
  .persist();

function discord(method: string, apiPath: string, status: number, body: unknown) {
  discordReplies.set(`${method} /api/v10${apiPath}`, { status, body });
}

function seedDiscordHappyPath() {
  discord("GET", "/users/@me/guilds", 200, [{ id: GUILD, name: "Managed", icon: null, owner: true, permissions: "0" }]);
  discord("GET", "/users/@me", 200, { id: BOT });
  discord("GET", `/guilds/${GUILD}`, 200, { owner_id: OWNER });
  discord("GET", `/guilds/${GUILD}/roles`, 200, [
    { id: ROLE_EVERYONE, name: "@everyone", position: 0, permissions: "0", managed: false },
    { id: ROLE_LOW, name: "low", position: 1, permissions: "0", managed: false },
    { id: ROLE_ACTOR, name: "actor", position: 5, permissions: "0", managed: false },
    { id: ROLE_HIGH, name: "high", position: 7, permissions: "0", managed: false },
    { id: ROLE_BOT, name: "bot", position: 8, permissions: MANAGE_ROLES, managed: false },
  ]);
  discord("GET", `/guilds/${GUILD}/members/${USER}`, 200, { roles: [ROLE_ACTOR] });
  discord("GET", `/guilds/${GUILD}/members/${BOT}`, 200, { roles: [ROLE_BOT] });
  discord("GET", "/channels/400000000000000001", 200, { guild_id: GUILD, type: 0 });
}

// --- app under test: same mounts and CSRF policy as src/dashboard/index.ts -----------------------------------
function buildApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  // csrf-csrf reads req.cookies; the test app parses them with the already-installed `cookie` package.
  app.use((req, _res, next) => {
    req.cookies = require("cookie").parse(req.headers.cookie ?? "");
    next();
  });
  app.use(session({ secret: "test", resave: false, saveUninitialized: false }));
  app.post("/__login", (req, res) => {
    req.session.userId = req.body.userId;
    res.json({ ok: true });
  });
  app.get("/__csrf", (req, res) => {
    (req.session as any).touched = true; // persist the session so the CSRF token stays bound to it
    res.json({ token: generateCsrfToken(req, res) });
  });
  app.use("/api", (req, res, next) => {
    if (req.method === "GET" || req.method === "HEAD") return next();
    return doubleCsrfProtection(req, res, next);
  });
  app.use("/api/guilds/:guildId/general", requireAuth, requireGuildAccess, generalApi);
  app.use("/api/guilds/:guildId/moderation", requireAuth, requireGuildAccess, moderationApi);
  app.use("/api/guilds/:guildId/logging", requireAuth, requireGuildAccess, loggingApi);
  app.use("/api/guilds/:guildId/branding", requireAuth, requireGuildAccess, brandingApi);
  app.use("/api/guilds/:guildId/appeals", requireAuth, requireGuildAccess, appealsApi);
  app.use("/api/guilds/:guildId", requireAuth, requireGuildAccess, modulesApi);
  app.use("/api/external", externalApi);
  return app;
}

let server: Server;
let base = "";
before(async () => {
  setGlobalDispatcher(agent);
  server = buildApp().listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  upsertDashboardUser({
    discordId: USER,
    username: "tester",
    avatarUrl: null,
    accessToken: encryptSecret("access"),
    refreshToken: encryptSecret("refresh"),
    tokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  });
});
after(async () => {
  server.close();
  await agent.close();
  setGlobalDispatcher(previousDispatcher);
});
beforeEach(() => {
  discordReplies.clear();
  seedDiscordHappyPath();
});

// --- cookie-jar JSON client ----------------------------------------------------------------------------------
let ipCounter = 0;
interface Reply {
  status: number;
  json: any;
  text: string;
  location: string | null;
}
class Client {
  private jar = new Map<string, string>();
  private token = "";
  async send(method: string, url: string, body?: unknown, extra: Record<string, string> = {}): Promise<Reply> {
    const headers: Record<string, string> = { "x-forwarded-for": `10.2.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`, ...extra };
    if (this.jar.size) headers.cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    let payload: string | undefined;
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const res = await fetch(base + url, { method, headers, body: payload, redirect: "manual" });
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(";");
      const eq = pair.indexOf("=");
      this.jar.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* non-JSON body */
    }
    return { status: res.status, json, text, location: res.headers.get("location") };
  }
  async login(userId = USER): Promise<this> {
    await this.send("POST", "/__login", { userId });
    this.token = (await this.send("GET", "/__csrf")).json.token;
    return this;
  }
  get(url: string) {
    return this.send("GET", url);
  }
  mutate(method: string, url: string, body?: unknown) {
    return this.send(method, url, body, { "x-csrf-token": this.token });
  }
}

async function client(): Promise<Client> {
  return new Client().login();
}

const api = (area: string, rest = "") => `/api/guilds/${GUILD}/${area}${rest}`;

// --- access control ------------------------------------------------------------------------------------------
test("API redirects anonymous callers to the login flow", async () => {
  const res = await new Client().get(api("general"));
  assert.equal(res.status, 302);
  assert.equal(res.location, "/auth/discord");
});

test("API refuses mutating requests that carry no CSRF token", async () => {
  const c = await client();
  const res = await c.send("PATCH", api("general"), { dateFormat: "x" });
  assert.equal(res.status, 403);
  assert.notEqual(guildConfig.getGuildConfig(GUILD).dateFormat, "x");
});

test("API refuses guilds the user cannot manage", async () => {
  const res = await (await client()).get(`/api/guilds/${OTHER_GUILD}/general`);
  assert.equal(res.status, 403);
});

// --- general -------------------------------------------------------------------------------------------------
test("GET general returns the guild configuration", async () => {
  const res = await (await client()).get(api("general"));
  assert.equal(res.status, 200);
  assert.deepEqual(res.json, guildConfig.getGuildConfig(GUILD));
});

test("PATCH general updates the supplied fields", async () => {
  const c = await client();
  const res = await c.mutate("PATCH", api("general"), { dateFormat: "YYYY-MM-DD", durationLanguage: "it", deleteDataOnKick: true });
  assert.equal(res.status, 200);
  assert.equal(res.json.dateFormat, "YYYY-MM-DD");
  assert.equal(res.json.durationLanguage, "it");
  assert.equal(res.json.deleteDataOnKick, true);
});

test("PATCH general coerces a falsy deleteDataOnKick to false", async () => {
  const c = await client();
  await c.mutate("PATCH", api("general"), { deleteDataOnKick: true });
  const res = await c.mutate("PATCH", api("general"), { deleteDataOnKick: 0 });
  assert.equal(res.json.deleteDataOnKick, false);
});

test("PATCH general with an empty body changes nothing", async () => {
  const c = await client();
  const before = guildConfig.getGuildConfig(GUILD);
  const res = await c.mutate("PATCH", api("general"), {});
  assert.deepEqual(res.json, before);
});

// --- logging -------------------------------------------------------------------------------------------------
test("GET logging returns the configuration of every category", async () => {
  const res = await (await client()).get(api("logging"));
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(res.json).sort(), [...LOG_CATEGORIES].sort());
});

test("PATCH logging rejects an unknown category", async () => {
  const res = await (await client()).mutate("PATCH", api("logging", "/not_a_category"), { channelId: "1", enabled: true });
  assert.equal(res.status, 400);
  assert.deepEqual(res.json, { error: "Unknown category" });
});

test("PATCH logging stores the channel and enabled flag of a category", async () => {
  const category = LOG_CATEGORIES[0];
  const res = await (await client()).mutate("PATCH", api("logging", `/${category}`), { channelId: "400000000000000001", enabled: true });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json, { channelId: "400000000000000001", enabled: true });
});

test("PATCH logging clears the channel when none is supplied", async () => {
  const category = LOG_CATEGORIES[1];
  const c = await client();
  await c.mutate("PATCH", api("logging", `/${category}`), { channelId: "400000000000000001", enabled: true });
  const res = await c.mutate("PATCH", api("logging", `/${category}`), {});
  assert.deepEqual(res.json, { channelId: null, enabled: false });
  assert.deepEqual(logging.getLoggingConfig(GUILD)[category], { channelId: null, enabled: false });
});

// --- moderation ----------------------------------------------------------------------------------------------
test("GET moderation settings returns the stored settings", async () => {
  const res = await (await client()).get(api("moderation", "/settings"));
  assert.equal(res.status, 200);
  assert.deepEqual(res.json, moderation.getModSettings(GUILD));
});

test("PATCH moderation settings applies every supplied flag as a boolean", async () => {
  const res = await (await client()).mutate("PATCH", api("moderation", "/settings"), {
    dmOnPunish: true, dmOnUnpunish: true, mandatoryReason: true, useDiscordTimeout: true,
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.dmOnPunish, true);
  assert.equal(res.json.dmOnUnpunish, true);
  assert.equal(res.json.mandatoryReason, true);
  assert.equal(res.json.useDiscordTimeout, true);
});

test("PATCH moderation settings with an empty body changes nothing", async () => {
  const c = await client();
  const before = moderation.getModSettings(GUILD);
  const res = await c.mutate("PATCH", api("moderation", "/settings"), {});
  assert.deepEqual(res.json, before);
});

test("PATCH moderation settings can switch flags off and leaves omitted flags untouched", async () => {
  const c = await client();
  await c.mutate("PATCH", api("moderation", "/settings"), { dmOnPunish: true, mandatoryReason: true });
  const res = await c.mutate("PATCH", api("moderation", "/settings"), { dmOnPunish: false });
  assert.equal(res.json.dmOnPunish, false);
  assert.equal(res.json.mandatoryReason, true);
});

test("GET moderation cases pages through the cases 25 at a time", async () => {
  for (let i = 0; i < 27; i++) moderation.createCase({ guildId: GUILD, type: "warn", userId: "200000000000000050", moderatorId: OWNER });
  const c = await client();
  const first = await c.get(api("moderation", "/cases"));
  const second = await c.get(api("moderation", "/cases?page=1"));
  assert.equal(first.json.length, 25);
  assert.equal(second.json.length, 2);
});

test("GET moderation cases treats a negative page as the first page", async () => {
  moderation.createCase({ guildId: GUILD, type: "warn", userId: "200000000000000051", moderatorId: OWNER });
  const res = await (await client()).get(api("moderation", "/cases?page=-3"));
  assert.equal(res.status, 200);
  assert.ok(res.json.length >= 1);
});

// --- branding (Stripe not configured) ------------------------------------------------------------------------
test("GET branding reports that Stripe is not configured", async () => {
  const res = await (await client()).get(api("branding"));
  assert.equal(res.status, 200);
  assert.equal(res.json.stripeConfigured, false);
  assert.equal(res.json.config.guildId, GUILD);
  assert.equal(res.json.tiers.length, 4);
});

test("POST branding checkout answers 503 while billing is not configured", async () => {
  const res = await (await client()).mutate("POST", api("branding", "/checkout"), { tier: "small", period: "monthly" });
  assert.equal(res.status, 503);
});

// --- appeals -------------------------------------------------------------------------------------------------
function form(over: Record<string, unknown> = {}) {
  return appeals.createAppealForm({
    guildId: GUILD, name: "F", description: null, iconUrl: null, requiresPunishment: false,
    blockAfterRejectCount: 0, channelId: null, createThread: false, sections: [], published: true, ...over,
  });
}

test("GET appeals forms lists the forms of the guild", async () => {
  const f = form({ name: "Listed Form" });
  const res = await (await client()).get(api("appeals", "/forms"));
  assert.ok(res.json.some((x: any) => x.id === f.id && x.name === "Listed Form"));
});

test("GET appeals submissions filters by status when asked", async () => {
  const f = form();
  const pending = appeals.createSubmission({ formId: f.id, guildId: GUILD, userId: "200000000000000060", answers: {} });
  const done = appeals.createSubmission({ formId: f.id, guildId: GUILD, userId: "200000000000000061", answers: {} });
  appeals.resolveSubmission(done.id, "accepted", OWNER);
  const c = await client();
  const onlyPending = await c.get(api("appeals", "/submissions?status=pending"));
  const all = await c.get(api("appeals", "/submissions"));
  assert.ok(onlyPending.json.some((s: any) => s.id === pending.id));
  assert.ok(!onlyPending.json.some((s: any) => s.id === done.id));
  assert.ok(all.json.some((s: any) => s.id === done.id));
});

test("POST appeals resolve answers 404 for an unknown submission", async () => {
  const res = await (await client()).mutate("POST", api("appeals", "/submissions/999999/resolve"), { status: "accepted" });
  assert.equal(res.status, 404);
});

test("POST appeals resolve answers 404 for a submission of another guild", async () => {
  const f = form({ guildId: OTHER_GUILD });
  const s = appeals.createSubmission({ formId: f.id, guildId: OTHER_GUILD, userId: "200000000000000062", answers: {} });
  const res = await (await client()).mutate("POST", api("appeals", `/submissions/${s.id}/resolve`), { status: "accepted" });
  assert.equal(res.status, 404);
  assert.equal(appeals.getSubmission(s.id).status, "pending");
});

test("POST appeals resolve accepts a submission and records the reviewer", async () => {
  const f = form();
  const s = appeals.createSubmission({ formId: f.id, guildId: GUILD, userId: "200000000000000063", answers: {} });
  const res = await (await client()).mutate("POST", api("appeals", `/submissions/${s.id}/resolve`), { status: "accepted", reason: "fine" });
  assert.equal(res.status, 200);
  assert.equal(res.json.status, "accepted");
  assert.equal(res.json.resolvedBy, USER);
  assert.equal(res.json.resolvedReason, "fine");
});

test("POST appeals resolve treats any other status as a rejection and does not block below the limit", async () => {
  const f = form({ blockAfterRejectCount: 2 });
  const user = "200000000000000064";
  const s = appeals.createSubmission({ formId: f.id, guildId: GUILD, userId: user, answers: {} });
  const res = await (await client()).mutate("POST", api("appeals", `/submissions/${s.id}/resolve`), { status: "whatever" });
  assert.equal(res.json.status, "rejected");
  assert.equal(appeals.isUserBlocked(GUILD, user), false);
});

test("POST appeals resolve blocks the user once the rejection limit is reached", async () => {
  const f = form({ blockAfterRejectCount: 2 });
  const user = "200000000000000065";
  const first = appeals.createSubmission({ formId: f.id, guildId: GUILD, userId: user, answers: {} });
  const second = appeals.createSubmission({ formId: f.id, guildId: GUILD, userId: user, answers: {} });
  const c = await client();
  await c.mutate("POST", api("appeals", `/submissions/${first.id}/resolve`), { status: "rejected" });
  assert.equal(appeals.isUserBlocked(GUILD, user), false);
  await c.mutate("POST", api("appeals", `/submissions/${second.id}/resolve`), { status: "rejected" });
  assert.equal(appeals.isUserBlocked(GUILD, user), true);
});

test("POST appeals resolve never blocks when the form has no rejection limit", async () => {
  const f = form({ blockAfterRejectCount: 0 });
  const user = "200000000000000066";
  const s = appeals.createSubmission({ formId: f.id, guildId: GUILD, userId: user, answers: {} });
  await (await client()).mutate("POST", api("appeals", `/submissions/${s.id}/resolve`), { status: "rejected" });
  assert.equal(appeals.isUserBlocked(GUILD, user), false);
});

// --- modules: list / delete / toggle -------------------------------------------------------------------------
test("GET module answers 404 for an unknown module", async () => {
  const res = await (await client()).get(api("nonsense"));
  assert.equal(res.status, 404);
});

test("GET module returns the rows of every stored item", async () => {
  welcomeRepo.createWelcomeMessage({
    guildId: GUILD, type: "join", channelId: "400000000000000001", isDm: false, content: { text: "hi" },
    groupId: null, weight: 1, settings: {}, enabled: true,
  });
  const res = await (await client()).get(api("welcome"));
  assert.equal(res.status, 200);
  assert.ok(res.json.some((r: any) => r.type === "join" && r.channelId === "400000000000000001" && r.enabled === "Yes"));
});

test("PATCH module answers 404 for an unknown module", async () => {
  const res = await (await client()).mutate("PATCH", api("nonsense", "/1"), { enabled: true });
  assert.equal(res.status, 404);
});

test("PATCH module answers 404 for a module without toggle support", async () => {
  const res = await (await client()).mutate("PATCH", api("social", "/1"), { enabled: true });
  assert.equal(res.status, 404);
  assert.match(res.json.error, /unsupported/);
});

test("PATCH module answers 404 when the item does not exist", async () => {
  const res = await (await client()).mutate("PATCH", api("welcome", "/999999"), { enabled: true });
  assert.equal(res.status, 404);
  assert.deepEqual(res.json, { error: "Not found" });
});

test("PATCH module toggles an item on and off", async () => {
  const msg = welcomeRepo.createWelcomeMessage({
    guildId: GUILD, type: "leave", channelId: null, isDm: true, content: { text: "bye" },
    groupId: null, weight: 1, settings: {}, enabled: true,
  });
  const c = await client();
  const off = await c.mutate("PATCH", api("welcome", `/${msg.id}`), { enabled: false });
  assert.equal(off.json.enabled, "No");
  const on = await c.mutate("PATCH", api("welcome", `/${msg.id}`), { enabled: "true" });
  assert.equal(on.json.enabled, "Yes");
});

test("DELETE module answers 404 for an unknown module", async () => {
  const res = await (await client()).mutate("DELETE", api("nonsense", "/1"));
  assert.equal(res.status, 404);
});

test("DELETE module removes an existing item and reports ok", async () => {
  const rule = automodRepo.createAutomodRule({
    guildId: GUILD, name: "to-delete", type: "link", enabled: true, config: {}, actions: [],
    includeRoles: [], excludeRoles: [], includeChannels: [], excludeChannels: [],
  });
  const res = await (await client()).mutate("DELETE", api("automod", `/${rule.id}`));
  assert.deepEqual(res.json, { ok: true });
  assert.equal(automodRepo.getAutomodRule(GUILD, rule.id), null);
});

test("DELETE module reports ok=false when nothing was removed", async () => {
  const res = await (await client()).mutate("DELETE", api("automod", "/999999"));
  assert.deepEqual(res.json, { ok: false });
});

test("every module can be listed and answers cleanly for ids that do not exist", async () => {
  const c = await client();
  await inSequence(Object.entries<any>(MODULES), async ([key, def]) => {
    const list = await c.get(api(key));
    assert.equal(list.status, 200, key);
    assert.ok(Array.isArray(list.json), key);
    assert.deepEqual((await c.mutate("DELETE", api(key, "/999999"))).json, { ok: false }, key);
    const toggled = await c.mutate("PATCH", api(key, "/999999"), { enabled: true });
    assert.equal(toggled.status, 404, key);
    assert.equal(def.supportsToggle ? toggled.json.error : "Unknown module or unsupported action", def.supportsToggle ? "Not found" : "Unknown module or unsupported action", key);
  });
});

// --- modules: create -----------------------------------------------------------------------------------------
test("POST module answers 404 for an unknown module", async () => {
  const res = await (await client()).mutate("POST", api("nonsense"), {});
  assert.equal(res.status, 404);
});

test("POST automod keyword rule stores the trimmed word list and actions", async () => {
  const res = await (await client()).mutate("POST", api("automod"), { name: "kw", type: "keyword", words: " foo , bar ,, ", actions: "delete, warn" });
  assert.equal(res.status, 201);
  assert.deepEqual(res.json, { id: res.json.id, name: "kw", type: "keyword", actions: "delete, warn", enabled: "Yes" });
  const stored = automodRepo.getAutomodRule(GUILD, Number(res.json.id));
  assert.deepEqual(stored.config, { words: ["foo", "bar"] });
});

test("POST automod keyword rule without words stores an empty word list", async () => {
  const res = await (await client()).mutate("POST", api("automod"), { name: "kw-empty", type: "keyword" });
  assert.equal(res.status, 201);
  assert.deepEqual(automodRepo.getAutomodRule(GUILD, Number(res.json.id)).config, { words: [] });
});

test("POST automod ai rule defaults the sensitivity to medium", async () => {
  const res = await (await client()).mutate("POST", api("automod"), { name: "ai-default", type: "ai" });
  assert.deepEqual(automodRepo.getAutomodRule(GUILD, Number(res.json.id)).config, { sensitivity: "medium" });
});

test("POST automod ai rule keeps an explicit sensitivity", async () => {
  const res = await (await client()).mutate("POST", api("automod"), { name: "ai-high", type: "ai", sensitivity: "high" });
  assert.deepEqual(automodRepo.getAutomodRule(GUILD, Number(res.json.id)).config, { sensitivity: "high" });
});

test("POST automod spam rule uses the supplied threshold for both limits", async () => {
  const res = await (await client()).mutate("POST", api("automod"), { name: "spam", type: "spam", threshold: "9" });
  assert.deepEqual(automodRepo.getAutomodRule(GUILD, Number(res.json.id)).config, { messageThreshold: 9, mentionThreshold: 9 });
});

test("POST automod spam rule falls back to a threshold of 5", async () => {
  const res = await (await client()).mutate("POST", api("automod"), { name: "spam-default", type: "spam" });
  assert.deepEqual(automodRepo.getAutomodRule(GUILD, Number(res.json.id)).config, { messageThreshold: 5, mentionThreshold: 5 });
});

test("POST module answers 400 when the entry cannot be created", async () => {
  const res = await (await client()).mutate("POST", api("automod"), { type: "link" });
  assert.equal(res.status, 400);
  assert.match(res.json.error, /Could not create entry/);
});

test("POST module tolerates a request without a body", async () => {
  const res = await (await client()).mutate("POST", api("customcommands"));
  assert.equal(res.status, 400);
});

test("POST welcome message with a channel posts to that channel", async () => {
  const res = await (await client()).mutate("POST", api("welcome"), { type: "join", channelId: "400000000000000001", text: "hello" });
  assert.equal(res.status, 201);
  assert.equal(res.json.channelId, "400000000000000001");
});

test("POST welcome message without a channel is delivered by DM", async () => {
  const res = await (await client()).mutate("POST", api("welcome"), { type: "leave", text: "bye" });
  assert.equal(res.status, 201);
  assert.equal(res.json.channelId, "DM");
});

test("POST customcommands creates a command that can then be deleted by id", async () => {
  const c = await client();
  const created = await c.mutate("POST", api("customcommands"), { name: "ping" });
  assert.equal(created.status, 201);
  assert.equal(created.json.name, "ping");
  assert.equal(created.json.actions, "0");
  const removed = await c.mutate("DELETE", api("customcommands", `/${created.json.id}`));
  assert.deepEqual(removed.json, { ok: true });
  assert.equal(commandsRepo.getCustomCommand(GUILD, "ping"), null);
});

test("DELETE customcommands reports ok=false for an unknown id", async () => {
  const res = await (await client()).mutate("DELETE", api("customcommands", "/999999"));
  assert.deepEqual(res.json, { ok: false });
});

test("POST social subscription is accepted for a text channel of this guild", async () => {
  const res = await (await client()).mutate("POST", api("social"), {
    platform: "youtube", externalId: "UC123", channelId: "400000000000000001", displayName: "Chan",
  });
  assert.equal(res.status, 201);
  assert.equal(res.json.externalId, "UC123");
  assert.equal(socialRepo.listSubscriptions(GUILD).find((s: any) => s.externalId === "UC123").displayName, "Chan");
});

test("POST social subscription without display name stores none", async () => {
  const res = await (await client()).mutate("POST", api("social"), { platform: "twitch", externalId: "someone", channelId: "400000000000000001" });
  assert.equal(res.status, 201);
  assert.equal(socialRepo.listSubscriptions(GUILD).find((s: any) => s.externalId === "someone").displayName, null);
});

test("POST social subscription is refused when the channel belongs to another guild", async () => {
  discord("GET", "/channels/400000000000000009", 200, { guild_id: OTHER_GUILD, type: 0 });
  const res = await (await client()).mutate("POST", api("social"), { platform: "youtube", externalId: "x", channelId: "400000000000000009" });
  assert.equal(res.status, 400);
});

test("POST joinroles stores the role with its delay and flags", async () => {
  const res = await (await client()).mutate("POST", api("joinroles"), {
    roleId: ROLE_LOW, delaySeconds: "30", isBotRole: "on", requiresRulesScreening: "true",
  });
  assert.equal(res.status, 201);
  assert.deepEqual(res.json, { id: res.json.id, roleId: ROLE_LOW, delaySeconds: "30", isBotRole: "Yes" });
  const stored = joinRolesRepo.listJoinRoles(GUILD).find((r: any) => r.id === Number(res.json.id));
  assert.equal(stored.requiresRulesScreening, true);
});

test("POST joinroles defaults to no delay and no flags", async () => {
  const res = await (await client()).mutate("POST", api("joinroles"), { roleId: ROLE_LOW });
  assert.equal(res.status, 201);
  assert.equal(res.json.delaySeconds, "0");
  assert.equal(res.json.isBotRole, "No");
  const stored = joinRolesRepo.listJoinRoles(GUILD).find((r: any) => r.id === Number(res.json.id));
  assert.equal(stored.requiresRulesScreening, false);
});

test("POST joinroles treats an isBotRole checkbox value other than on/true as off", async () => {
  const res = await (await client()).mutate("POST", api("joinroles"), { roleId: ROLE_LOW, isBotRole: "off", requiresRulesScreening: "off" });
  assert.equal(res.json.isBotRole, "No");
});

test("POST joinroles is refused for a role above the actor", async () => {
  const res = await (await client()).mutate("POST", api("joinroles"), { roleId: ROLE_HIGH });
  assert.equal(res.status, 403);
});

test("POST roleconnections stores the main role and signed conditions", async () => {
  const res = await (await client()).mutate("POST", api("roleconnections"), {
    mainRoleId: ROLE_LOW, logic: "AND", conditions: `+${ROLE_ACTOR}, -${ROLE_HIGH}`,
  });
  assert.equal(res.status, 201);
  assert.deepEqual(res.json, {
    id: res.json.id, mainRoleId: ROLE_LOW, logic: "AND", conditions: `+${ROLE_ACTOR} -${ROLE_HIGH}`, enabled: "Yes",
  });
});

test("POST roleconnections without conditions stores an empty condition list", async () => {
  const res = await (await client()).mutate("POST", api("roleconnections"), { mainRoleId: ROLE_LOW, logic: "OR" });
  assert.equal(res.status, 201);
  assert.equal(res.json.conditions, "");
  assert.deepEqual(roleConnRepo.listRoleConnections(GUILD).find((r: any) => r.id === Number(res.json.id)).conditions, []);
});

// --- external health endpoint --------------------------------------------------------------------------------
// The route reads the instance config from `env`; @supabase/server verifies the key against process.env.
function configureSupabase(on: boolean) {
  env.supabaseUrl = on ? "https://project.supabase.test" : "";
  env.supabaseSecretKey = on ? "sb_secret_correct" : "";
  if (on) {
    process.env.SUPABASE_URL = env.supabaseUrl;
    process.env.SUPABASE_SECRET_KEY = env.supabaseSecretKey;
  } else {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SECRET_KEY;
  }
}

test("GET external health answers 503 while Supabase is not configured", async () => {
  const res = await new Client().get("/api/external/health");
  assert.equal(res.status, 503);
});

test("GET external health refuses a missing or wrong API key", async () => {
  configureSupabase(true);
  try {
    const none = await new Client().get("/api/external/health");
    const wrong = await new Client().send("GET", "/api/external/health", undefined, { apikey: "sb_secret_wrong" });
    assert.equal(none.status, 401);
    assert.equal(wrong.status, 401);
    assert.ok(none.json.message);
  } finally {
    configureSupabase(false);
  }
});

test("GET external health reports ok for the correct secret API key", async () => {
  configureSupabase(true);
  try {
    const res = await new Client().send("GET", "/api/external/health", undefined, { apikey: "sb_secret_correct" });
    assert.equal(res.status, 200);
    assert.equal(res.json.status, "ok");
    assert.equal(res.json.authMode, "secret");
  } finally {
    configureSupabase(false);
  }
});

// --- modules.ts definitions ----------------------------------------------------------------------------------
test("getLoggingCategories returns the shared log categories", () => {
  assert.equal(getLoggingCategories(), LOG_CATEGORIES);
});

test("every module key matches its definition key and exposes a column per row field", () => {
  for (const [key, def] of Object.entries<any>(MODULES)) {
    assert.equal(def.key, key);
    assert.ok(def.columns.length > 0, key);
    assert.ok(def.createFields.length > 0, key);
  }
});

test("only automod, welcome and roleconnections support toggling", () => {
  const toggleable = Object.values<any>(MODULES).filter((d) => d.supportsToggle).map((d) => d.key).sort();
  assert.deepEqual(toggleable, ["automod", "roleconnections", "welcome"]);
  for (const def of Object.values<any>(MODULES)) assert.equal(typeof def.toggle === "function", def.supportsToggle, def.key);
});

test("welcome toRow shows an empty channel for a non-DM message that has none", () => {
  const row = MODULES.welcome.toRow({ id: 1, type: "join", isDm: false, channelId: null, enabled: false });
  assert.deepEqual(row, { id: "1", type: "join", channelId: "", enabled: "No" });
});

test("automod toRow joins the actions and renders disabled rules as No", () => {
  const row = MODULES.automod.toRow({ id: 3, name: "n", type: "link", actions: ["delete", "warn"], enabled: false });
  assert.deepEqual(row, { id: "3", name: "n", type: "link", actions: "delete, warn", enabled: "No" });
});

test("joinroles toRow renders a non-bot role as No", () => {
  const row = MODULES.joinroles.toRow({ id: 4, roleId: "r", delaySeconds: 0, isBotRole: false });
  assert.equal(row.isBotRole, "No");
});

test("roleconnections toRow renders disabled connections as No", () => {
  const row = MODULES.roleconnections.toRow({ id: 5, mainRoleId: "m", logic: "OR", conditions: [{ has: true, roleId: "a" }, { has: false, roleId: "b" }], enabled: false });
  assert.deepEqual(row, { id: "5", mainRoleId: "m", logic: "OR", conditions: "+a -b", enabled: "No" });
});

test("customcommands toRow shows a prefix flag", () => {
  assert.equal(MODULES.customcommands.toRow({ id: 6, name: "x", actions: [], prefixEnabled: false }).prefixEnabled, "No");
  assert.equal(MODULES.customcommands.toRow({ id: 6, name: "x", actions: [], prefixEnabled: true }).prefixEnabled, "Yes");
});
