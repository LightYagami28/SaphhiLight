import "./helpers/setup";
import assert from "node:assert/strict";
import path from "node:path";
import test, { after, before, beforeEach } from "node:test";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import session from "express-session";
import { MockAgent, getGlobalDispatcher, setGlobalDispatcher } from "undici";

process.env.ENCRYPTION_KEY = "test-encryption-key-for-dashboard-routes";
process.env.DISCORD_TOKEN = "bot-token";
process.env.DISCORD_CLIENT_ID = "client-id";
process.env.DISCORD_CLIENT_SECRET = "client-secret";
process.env.DISCORD_OAUTH_REDIRECT_URI = "http://localhost:3000/auth/discord/callback";

// Source modules read process.env at import time, so they are loaded only after the variables above are set.
const root = path.resolve(__dirname, "..");
const { encryptSecret } = require("../src/shared/crypto");
const { upsertDashboardUser, getDashboardUser } = require("../src/database/repositories/dashboardUsers");
const { generateCsrfToken } = require("../src/dashboard/middleware/csrf");
const authRouter = require("../src/dashboard/routes/auth").default;
const guildsRouter = require("../src/dashboard/routes/guilds").default;
const appealRouter = require("../src/dashboard/routes/appeal").default;
const appeals = require("../src/database/repositories/appeals");
const moderation = require("../src/database/repositories/moderation");
const { MODULES } = require("../src/dashboard/modules");

const GUILD = "100000000000000001";
const OTHER_GUILD = "100000000000000002";
const USER = "200000000000000001";

// --- fake Discord (undici MockAgent: no real network) -------------------------------------------------------
const discordReplies = new Map<string, { status: number; body: unknown }>();
const previousDispatcher = getGlobalDispatcher();
const agent = new MockAgent();
agent.disableNetConnect();
agent.enableNetConnect(/^127.0.0.1:/); // only the ephemeral test server is reachable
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

function managedGuildList() {
  discord("GET", "/users/@me/guilds", 200, [{ id: GUILD, name: "Managed", icon: null, owner: true, permissions: "0" }]);
}

// --- app under test ------------------------------------------------------------------------------------------
let failStore: "none" | "set" | "destroy" = "none";
class FlakyStore extends session.MemoryStore {
  override set(sid: string, data: session.SessionData, cb?: (err?: any) => void) {
    if (failStore === "set") return cb?.(new Error("set failed"));
    super.set(sid, data, cb);
  }
  override destroy(sid: string, cb?: (err?: any) => void) {
    if (failStore === "destroy") return cb?.(new Error("destroy failed"));
    super.destroy(sid, cb);
  }
}

function buildApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.set("view engine", "ejs");
  app.set("views", path.join(root, "src/dashboard/views"));
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  // csrf-csrf reads req.cookies; the test app parses them with the already-installed `cookie` package.
  app.use((req, _res, next) => {
    req.cookies = require("cookie").parse(req.headers.cookie ?? "");
    next();
  });
  app.use(session({ store: new FlakyStore(), secret: "test", resave: false, saveUninitialized: false }));
  app.post("/__login", (req, res) => {
    req.session.userId = req.body.userId;
    req.session.username = "tester";
    res.json({ ok: true });
  });
  app.get("/__whoami", (req, res) => void res.json({ userId: req.session.userId ?? null, username: req.session.username ?? null }));
  app.get("/__csrf", (req, res) => {
    (req.session as any).touched = true; // persist the session so the CSRF token stays bound to it
    res.json({ token: generateCsrfToken(req, res) });
  });
  app.use("/auth", authRouter);
  app.use("/guilds", guildsRouter);
  app.use("/appeal", appealRouter);
  return app;
}

let server: Server;
let base = "";
before(async () => {
  setGlobalDispatcher(agent);
  server = buildApp().listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  server.close();
  await agent.close();
  setGlobalDispatcher(previousDispatcher);
});
beforeEach(() => {
  discordReplies.clear();
  failStore = "none";
});

// --- cookie-jar client; each request gets its own client IP so per-IP rate limiters never interfere ---------
let ipCounter = 0;
class Client {
  private jar = new Map<string, string>();
  async send(method: string, url: string, body?: Record<string, string>, extra: Record<string, string> = {}) {
    const headers: Record<string, string> = { "x-forwarded-for": `10.1.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`, ...extra };
    if (this.jar.size) headers.cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    let payload: string | undefined;
    if (body) {
      headers["content-type"] = "application/x-www-form-urlencoded";
      payload = new URLSearchParams(body).toString();
    }
    const res = await fetch(base + url, { method, headers, body: payload, redirect: "manual" });
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(";");
      const eq = pair.indexOf("=");
      this.jar.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
    return { status: res.status, location: res.headers.get("location"), text: await res.text() };
  }
  get(url: string) {
    return this.send("GET", url);
  }
  async login(userId = USER) {
    await this.send("POST", "/__login", { userId });
  }
  async csrf(): Promise<string> {
    return JSON.parse((await this.get("/__csrf")).text).token;
  }
  async post(url: string, body: Record<string, string> = {}) {
    const token = await this.csrf();
    return this.send("POST", url, body, { "x-csrf-token": token });
  }
}

function seedUser() {
  upsertDashboardUser({
    discordId: USER,
    username: "tester",
    avatarUrl: null,
    accessToken: encryptSecret("access"),
    refreshToken: encryptSecret("refresh"),
    tokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  });
}

// --- /auth -------------------------------------------------------------------------------------------------
test("GET /auth/discord redirects to Discord authorize URL carrying a fresh state", async () => {
  const c = new Client();
  const res = await c.get("/auth/discord");
  assert.equal(res.status, 302);
  const url = new URL(res.location!);
  assert.equal(url.origin + url.pathname, "https://discord.com/oauth2/authorize");
  assert.equal(url.searchParams.get("client_id"), "client-id");
  assert.match(url.searchParams.get("state")!, /^[0-9a-f]{48}$/);
});

async function startOAuth(c: Client): Promise<string> {
  const res = await c.get("/auth/discord");
  return new URL(res.location!).searchParams.get("state")!;
}

test("OAuth callback rejects a request without code", async () => {
  const c = new Client();
  const state = await startOAuth(c);
  const res = await c.get(`/auth/discord/callback?state=${state}`);
  assert.equal(res.status, 400);
  assert.match(res.text, /Invalid OAuth state/);
});

test("OAuth callback rejects a request without state", async () => {
  const c = new Client();
  await startOAuth(c);
  const res = await c.get("/auth/discord/callback?code=abc");
  assert.equal(res.status, 400);
});

test("OAuth callback rejects a state that does not match the session", async () => {
  const c = new Client();
  await startOAuth(c);
  const res = await c.get("/auth/discord/callback?code=abc&state=forged");
  assert.equal(res.status, 400);
});

test("OAuth callback rejects a non-string code", async () => {
  const c = new Client();
  const state = await startOAuth(c);
  const res = await c.get(`/auth/discord/callback?code=a&code=b&state=${state}`);
  assert.equal(res.status, 400);
});

test("OAuth callback logs the user in, stores the profile and redirects to /guilds", async () => {
  discord("POST", "/oauth2/token", 200, { access_token: "at", refresh_token: "rt", expires_in: 3600, token_type: "Bearer" });
  discord("GET", "/users/@me", 200, { id: USER, username: "alice", avatar: "abc" });
  const c = new Client();
  const state = await startOAuth(c);
  const res = await c.get(`/auth/discord/callback?code=good&state=${state}`);
  assert.equal(res.status, 302);
  assert.equal(res.location, "/guilds");
  assert.deepEqual(JSON.parse((await c.get("/__whoami")).text), { userId: USER, username: "alice" });
  assert.equal(getDashboardUser(USER).avatarUrl, `https://cdn.discordapp.com/avatars/${USER}/abc.png`);
});

test("OAuth callback consumes the state so it cannot be replayed", async () => {
  discord("POST", "/oauth2/token", 200, { access_token: "at", refresh_token: "rt", expires_in: 3600, token_type: "Bearer" });
  discord("GET", "/users/@me", 200, { id: USER, username: "alice", avatar: null });
  const c = new Client();
  const state = await startOAuth(c);
  await c.get(`/auth/discord/callback?code=good&state=${state}`);
  const replay = await c.get(`/auth/discord/callback?code=good&state=${state}`);
  assert.equal(replay.status, 400);
});

test("OAuth callback answers 500 and does not log in when the token exchange fails", async () => {
  discord("POST", "/oauth2/token", 400, {});
  const c = new Client();
  const state = await startOAuth(c);
  const res = await c.get(`/auth/discord/callback?code=bad&state=${state}`);
  assert.equal(res.status, 500);
  assert.match(res.text, /Login failed/);
  assert.equal(JSON.parse((await c.get("/__whoami")).text).userId, null);
});

test("OAuth callback answers 500 when regenerating the session fails", async () => {
  discord("POST", "/oauth2/token", 200, { access_token: "at", refresh_token: "rt", expires_in: 3600, token_type: "Bearer" });
  discord("GET", "/users/@me", 200, { id: USER, username: "alice", avatar: null });
  const c = new Client();
  const state = await startOAuth(c);
  failStore = "destroy";
  const res = await c.get(`/auth/discord/callback?code=good&state=${state}`);
  assert.equal(res.status, 500);
  assert.match(res.text, /Login failed/);
});

test("OAuth callback answers 500 when saving the new session fails", async () => {
  discord("POST", "/oauth2/token", 200, { access_token: "at", refresh_token: "rt", expires_in: 3600, token_type: "Bearer" });
  discord("GET", "/users/@me", 200, { id: USER, username: "alice", avatar: null });
  const c = new Client();
  const state = await startOAuth(c);
  failStore = "set";
  const res = await c.get(`/auth/discord/callback?code=good&state=${state}`);
  assert.equal(res.status, 500);
  assert.match(res.text, /Login failed/);
});

test("POST /auth/logout destroys the session and redirects home", async () => {
  const c = new Client();
  await c.login();
  const res = await c.post("/auth/logout");
  assert.equal(res.status, 302);
  assert.equal(res.location, "/");
  assert.equal(JSON.parse((await c.get("/__whoami")).text).userId, null);
});

test("POST /auth/logout without a CSRF token is refused and keeps the session", async () => {
  const c = new Client();
  await c.login();
  const res = await c.send("POST", "/auth/logout", {});
  assert.equal(res.status, 403);
  assert.equal(JSON.parse((await c.get("/__whoami")).text).userId, USER);
});

// --- /guilds -----------------------------------------------------------------------------------------------
test("GET /guilds redirects anonymous visitors to the login flow", async () => {
  const res = await new Client().get("/guilds");
  assert.equal(res.status, 302);
  assert.equal(res.location, "/auth/discord");
});

test("GET /guilds lists only the guilds the user can manage", async () => {
  seedUser();
  discord("GET", "/users/@me/guilds", 200, [
    { id: GUILD, name: "Managed Guild Name", icon: null, owner: false, permissions: "32" },
    { id: OTHER_GUILD, name: "Foreign Guild Name", icon: null, owner: false, permissions: "0" },
  ]);
  const c = new Client();
  await c.login();
  const res = await c.get("/guilds");
  assert.equal(res.status, 200);
  assert.match(res.text, /Managed Guild Name/);
  assert.doesNotMatch(res.text, /Foreign Guild Name/);
});

test("GET /guilds answers 500 when Discord cannot be reached for the guild list", async () => {
  seedUser();
  discord("GET", "/users/@me/guilds", 500, {});
  const c = new Client();
  await c.login();
  const res = await c.get("/guilds");
  assert.equal(res.status, 500);
  assert.match(res.text, /Could not load your servers/);
});

async function guildClient(): Promise<Client> {
  seedUser();
  managedGuildList();
  const c = new Client();
  await c.login();
  return c;
}

test("GET /guilds/:id renders the overview with the live guild summary and all modules", async () => {
  discord("GET", `/guilds/${GUILD}?with_counts=true`, 200, { id: GUILD, name: "Summary Name", icon: null, approximate_member_count: 42 });
  const res = await (await guildClient()).get(`/guilds/${GUILD}`);
  assert.equal(res.status, 200);
  assert.match(res.text, /Summary Name/);
  for (const def of Object.values<any>(MODULES)) assert.ok(res.text.includes(def.title), def.title);
});

test("GET /guilds/:id is forbidden for a guild the user cannot manage", async () => {
  const res = await (await guildClient()).get(`/guilds/${OTHER_GUILD}`);
  assert.equal(res.status, 403);
});

test("GET /guilds/:id/general renders the guild configuration page", async () => {
  const res = await (await guildClient()).get(`/guilds/${GUILD}/general`);
  assert.equal(res.status, 200);
  assert.ok(res.text.includes(GUILD));
});

test("GET /guilds/:id/moderation renders the moderation settings page", async () => {
  moderation.addImmuneRole(GUILD, "300000000000000009", "automod");
  const res = await (await guildClient()).get(`/guilds/${GUILD}/moderation`);
  assert.equal(res.status, 200);
  assert.ok(res.text.includes("300000000000000009"));
});

test("GET /guilds/:id/logging renders the logging page with channels fetched from Discord", async () => {
  discord("GET", `/guilds/${GUILD}/channels`, 200, [
    { id: "400000000000000001", name: "audit-room", type: 0 },
    { id: "400000000000000002", name: "voice-room", type: 2 },
  ]);
  const res = await (await guildClient()).get(`/guilds/${GUILD}/logging`);
  assert.equal(res.status, 200);
  assert.match(res.text, /audit-room/);
  assert.doesNotMatch(res.text, /voice-room/);
});

test("GET /guilds/:id/branding renders the branding page", async () => {
  const res = await (await guildClient()).get(`/guilds/${GUILD}/branding`);
  assert.equal(res.status, 200);
  assert.ok(res.text.includes(GUILD));
});

test("GET /guilds/:id/reactionroles renders the reaction roles page", async () => {
  const res = await (await guildClient()).get(`/guilds/${GUILD}/reactionroles`);
  assert.equal(res.status, 200);
  assert.ok(res.text.includes(GUILD));
});

test("GET /guilds/:id/appeals renders the appeal forms of the guild", async () => {
  appeals.createAppealForm({
    guildId: GUILD, name: "Ban Appeal Listed", description: null, iconUrl: null, requiresPunishment: false,
    blockAfterRejectCount: 0, channelId: null, createThread: false, sections: [], published: true,
  });
  const res = await (await guildClient()).get(`/guilds/${GUILD}/appeals`);
  assert.equal(res.status, 200);
  assert.match(res.text, /Ban Appeal Listed/);
});

test("GET /guilds/:id/:moduleKey renders a known module with channels and roles", async () => {
  discord("GET", `/guilds/${GUILD}/channels`, 200, [{ id: "400000000000000001", name: "welcome-chan", type: 0 }]);
  discord("GET", `/guilds/${GUILD}/roles`, 200, [
    { id: GUILD, name: "@everyone", color: 0, position: 0 },
    { id: "500000000000000001", name: "Moderators", color: 1, position: 3 },
  ]);
  const res = await (await guildClient()).get(`/guilds/${GUILD}/welcome`);
  assert.equal(res.status, 200);
  assert.match(res.text, /Welcome Messages/);
});

test("GET /guilds/:id/:moduleKey answers 404 for an unknown module", async () => {
  const res = await (await guildClient()).get(`/guilds/${GUILD}/nonsense`);
  assert.equal(res.status, 404);
});

// --- /appeal -----------------------------------------------------------------------------------------------
function makeForm(over: Record<string, unknown> = {}) {
  return appeals.createAppealForm({
    guildId: GUILD, name: "Appeal Form X", description: null, iconUrl: null, requiresPunishment: false,
    blockAfterRejectCount: 0, channelId: null, createThread: false, published: true,
    sections: [
      { id: "intro", type: "text", label: "Read this", required: false },
      { id: "why", type: "long_paragraph", label: "Why", required: true },
    ],
    ...over,
  });
}

test("GET /appeal answers 404 for a form that does not exist", async () => {
  const res = await new Client().get(`/appeal/${GUILD}/999999`);
  assert.equal(res.status, 404);
  assert.match(res.text, /Form not found/);
});

test("GET /appeal answers 404 when the form belongs to another guild", async () => {
  const form = makeForm();
  const res = await new Client().get(`/appeal/${OTHER_GUILD}/${form.id}`);
  assert.equal(res.status, 404);
});

test("GET /appeal answers 404 for an unpublished form", async () => {
  const form = makeForm({ published: false });
  const res = await new Client().get(`/appeal/${GUILD}/${form.id}`);
  assert.equal(res.status, 404);
});

test("GET /appeal asks anonymous visitors to log in", async () => {
  const form = makeForm();
  const res = await new Client().get(`/appeal/${GUILD}/${form.id}`);
  assert.equal(res.status, 200);
  assert.match(res.text, /must log in with Discord/);
});

test("GET /appeal shows the form to a logged-in user who is not blocked", async () => {
  const form = makeForm();
  const c = new Client();
  await c.login("200000000000000010");
  const res = await c.get(`/appeal/${GUILD}/${form.id}`);
  assert.equal(res.status, 200);
  assert.match(res.text, /Submit appeal/);
  assert.match(res.text, /name="_csrf"/);
});

test("GET /appeal tells a blocked user they cannot appeal", async () => {
  const form = makeForm();
  appeals.blockUser(GUILD, "200000000000000011", "spam");
  const c = new Client();
  await c.login("200000000000000011");
  const res = await c.get(`/appeal/${GUILD}/${form.id}`);
  assert.match(res.text, /currently blocked/);
  assert.doesNotMatch(res.text, /Submit appeal/);
});

test("POST /appeal answers 404 for an unknown form", async () => {
  const c = new Client();
  await c.login();
  const res = await c.post(`/appeal/${GUILD}/999999`);
  assert.equal(res.status, 404);
  assert.equal(res.text, "Form not found");
});

test("POST /appeal answers 401 when the visitor is not logged in", async () => {
  const form = makeForm();
  const res = await new Client().post(`/appeal/${GUILD}/${form.id}`);
  assert.equal(res.status, 401);
});

test("POST /appeal without a CSRF token is refused", async () => {
  const form = makeForm();
  const c = new Client();
  await c.login();
  const res = await c.send("POST", `/appeal/${GUILD}/${form.id}`, { why: "x" });
  assert.equal(res.status, 403);
  assert.equal(appeals.listSubmissions(GUILD).length, 0);
});

test("POST /appeal answers 403 for a blocked user", async () => {
  const form = makeForm();
  appeals.blockUser(GUILD, "200000000000000012");
  const c = new Client();
  await c.login("200000000000000012");
  const res = await c.post(`/appeal/${GUILD}/${form.id}`, { why: "x" });
  assert.equal(res.status, 403);
});

test("POST /appeal answers 400 when a punishment is required and the user has none active", async () => {
  const form = makeForm({ requiresPunishment: true });
  const c = new Client();
  await c.login("200000000000000013");
  const res = await c.post(`/appeal/${GUILD}/${form.id}`, { why: "x" });
  assert.equal(res.status, 400);
  assert.match(res.text, /no active punishment/);
});

test("POST /appeal stores the answers for non-text sections and renders the confirmation", async () => {
  const form = makeForm();
  const c = new Client();
  await c.login("200000000000000014");
  const res = await c.post(`/appeal/${GUILD}/${form.id}`, { why: "I was wrongly banned", intro: "ignored" });
  assert.equal(res.status, 200);
  const [submission] = appeals.listSubmissions(GUILD).filter((s: any) => s.userId === "200000000000000014");
  assert.deepEqual(submission.answers, { why: "I was wrongly banned" });
  assert.equal(submission.caseId, null);
});

test("POST /appeal stores an empty answer when a field is missing from the body", async () => {
  const form = makeForm();
  const c = new Client();
  await c.login("200000000000000015");
  await c.post(`/appeal/${GUILD}/${form.id}`, {});
  const [submission] = appeals.listSubmissions(GUILD).filter((s: any) => s.userId === "200000000000000015");
  assert.deepEqual(submission.answers, { why: "" });
});

test("POST /appeal links the active punishment case when the form requires one", async () => {
  const form = makeForm({ requiresPunishment: true });
  const user = "200000000000000016";
  const created = moderation.createCase({ guildId: GUILD, type: "ban", userId: user, moderatorId: "200000000000000099", reason: "r" });
  const c = new Client();
  await c.login(user);
  const res = await c.post(`/appeal/${GUILD}/${form.id}`, { why: "please" });
  assert.equal(res.status, 200);
  const [submission] = appeals.listSubmissions(GUILD).filter((s: any) => s.userId === user);
  assert.equal(submission.caseId, created.id);
});
