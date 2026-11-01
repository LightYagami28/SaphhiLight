import "./helpers/setup";
import test from "node:test";
import assert from "node:assert/strict";
import { MockAgent, setGlobalDispatcher } from "undici";
import { env } from "../src/shared/env";
import { decryptSecret, encryptSecret } from "../src/shared/crypto";
import { getDashboardUser, upsertDashboardUser } from "../src/database/repositories/dashboardUsers";
import { buildAuthorizeUrl, completeLogin, fetchManagedGuilds, generateState, userCanManageGuild } from "../src/dashboard/auth";

process.env.ENCRYPTION_KEY = "dashboard-infra-auth-key";
env.clientId = "client-1";
env.clientSecret = "client-secret";
env.oauthRedirectUri = "http://localhost:3000/auth/discord/callback";

interface Seen {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: string;
}
type Reply = { status: number; body?: unknown };

const seen: Seen[] = [];
let respond: (req: Seen) => Reply = (req) => ({ status: req.method === "UNSET" ? 200 : 500 });

const agent = new MockAgent();
agent.disableNetConnect();
setGlobalDispatcher(agent);
agent
  .get("https://discord.com")
  .intercept({ path: () => true, method: () => true })
  .reply((opts) => {
    const req: Seen = {
      method: String(opts.method),
      path: opts.path,
      headers: opts.headers as Record<string, string>,
      body: String(opts.body ?? ""),
    };
    seen.push(req);
    const r = respond(req);
    return { statusCode: r.status, data: JSON.stringify(r.body ?? {}) };
  })
  .persist();

const TOKENS = { access_token: "at-1", refresh_token: "rt-1", expires_in: 3600, token_type: "Bearer" };

function seedUser(id: string, expiresInMs: number, access = "live-token", refresh = "live-refresh"): void {
  upsertDashboardUser({
    discordId: id,
    username: "seeded",
    avatarUrl: null,
    accessToken: encryptSecret(access),
    refreshToken: encryptSecret(refresh),
    tokenExpiresAt: new Date(Date.now() + expiresInMs).toISOString(),
  });
}

test.beforeEach(() => {
  seen.length = 0;
  respond = () => ({ status: 500 });
});

test("buildAuthorizeUrl carries the OAuth parameters", () => {
  const url = new URL(buildAuthorizeUrl("state-xyz"));
  assert.equal(url.origin + url.pathname, "https://discord.com/oauth2/authorize");
  assert.equal(url.searchParams.get("client_id"), "client-1");
  assert.equal(url.searchParams.get("redirect_uri"), env.oauthRedirectUri);
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("scope"), "identify guilds");
  assert.equal(url.searchParams.get("state"), "state-xyz");
  assert.equal(url.searchParams.get("prompt"), "consent");
});

test("generateState returns unique 48-character hex strings", () => {
  const a = generateState();
  assert.match(a, /^[0-9a-f]{48}$/);
  assert.notEqual(a, generateState());
});

test("completeLogin stores encrypted tokens and returns the user id", async () => {
  respond = (req) => {
    if (req.path.endsWith("/oauth2/token")) return { status: 200, body: TOKENS };
    return { status: 200, body: { id: "u-100", username: "alice", avatar: "av123" } };
  };
  const id = await completeLogin("the-code");
  assert.equal(id, "u-100");

  const exchange = seen[0];
  assert.equal(exchange.method, "POST");
  const form = new URLSearchParams(exchange.body);
  assert.equal(form.get("grant_type"), "authorization_code");
  assert.equal(form.get("code"), "the-code");
  assert.equal(form.get("client_secret"), "client-secret");
  assert.equal(seen[1].headers.Authorization, "Bearer at-1");

  const stored = getDashboardUser("u-100")!;
  assert.equal(stored.username, "alice");
  assert.equal(stored.avatarUrl, "https://cdn.discordapp.com/avatars/u-100/av123.png");
  assert.notEqual(stored.accessToken, "at-1");
  assert.equal(decryptSecret(stored.accessToken), "at-1");
  assert.equal(decryptSecret(stored.refreshToken), "rt-1");
  assert.ok(new Date(stored.tokenExpiresAt).getTime() > Date.now() + 3_000_000);
});

test("completeLogin stores a null avatar when the user has none", async () => {
  respond = (req) =>
    req.path.endsWith("/oauth2/token")
      ? { status: 200, body: TOKENS }
      : { status: 200, body: { id: "u-101", username: "bob", avatar: null } };
  await completeLogin("code");
  assert.equal(getDashboardUser("u-101")!.avatarUrl, null);
});

test("completeLogin rejects when the code exchange fails", async () => {
  respond = () => ({ status: 500 });
  await assert.rejects(completeLogin("bad"), /token exchange failed \(500\)/);
});

test("completeLogin rejects when the profile cannot be fetched", async () => {
  respond = (req) => (req.path.endsWith("/oauth2/token") ? { status: 200, body: TOKENS } : { status: 401 });
  await assert.rejects(completeLogin("code"), /Failed to fetch Discord profile/);
});

test("fetchManagedGuilds rejects for a user who never logged in", async () => {
  await assert.rejects(fetchManagedGuilds("nobody"), /Not logged in/);
});

test("fetchManagedGuilds returns only guilds the user owns or can manage", async () => {
  seedUser("u-1", 3_600_000);
  respond = () => ({
    status: 200,
    body: [
      { id: "g-owner", name: "Owner", icon: null, owner: true, permissions: "0" },
      { id: "g-manage", name: "Manage", icon: null, owner: false, permissions: "32" },
      { id: "g-admin", name: "Admin", icon: null, owner: false, permissions: "8" },
      { id: "g-ban", name: "BanOnly", icon: null, owner: false, permissions: "4" },
      { id: "g-none", name: "None", icon: null, owner: false, permissions: "0" },
    ],
  });
  const guilds = await fetchManagedGuilds("u-1");
  assert.deepEqual(guilds.map((g) => g.id), ["g-owner", "g-manage", "g-admin"]);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].headers.Authorization, "Bearer live-token");
});

test("fetchManagedGuilds refreshes an expired access token and stores the new one", async () => {
  seedUser("u-2", -1000, "old-token", "old-refresh");
  respond = (req) =>
    req.path.endsWith("/oauth2/token")
      ? { status: 200, body: { access_token: "new-token", refresh_token: "new-refresh", expires_in: 7200, token_type: "Bearer" } }
      : { status: 200, body: [] };
  assert.deepEqual(await fetchManagedGuilds("u-2"), []);

  const form = new URLSearchParams(seen[0].body);
  assert.equal(form.get("grant_type"), "refresh_token");
  assert.equal(form.get("refresh_token"), "old-refresh");
  assert.equal(seen[1].headers.Authorization, "Bearer new-token");

  const stored = getDashboardUser("u-2")!;
  assert.equal(decryptSecret(stored.accessToken), "new-token");
  assert.equal(decryptSecret(stored.refreshToken), "new-refresh");
  assert.ok(new Date(stored.tokenExpiresAt).getTime() > Date.now() + 7_000_000);
});

test("fetchManagedGuilds refreshes a token that is about to expire", async () => {
  seedUser("u-3", 10_000);
  respond = (req) => (req.path.endsWith("/oauth2/token") ? { status: 200, body: TOKENS } : { status: 200, body: [] });
  await fetchManagedGuilds("u-3");
  assert.equal(new URLSearchParams(seen[0].body).get("grant_type"), "refresh_token");
});

test("fetchManagedGuilds rejects when the token refresh fails", async () => {
  seedUser("u-4", -1000);
  respond = () => ({ status: 400 });
  await assert.rejects(fetchManagedGuilds("u-4"), /token refresh failed \(400\)/);
});

test("fetchManagedGuilds rejects when Discord refuses the guild list", async () => {
  seedUser("u-5", 3_600_000);
  respond = () => ({ status: 500 });
  await assert.rejects(fetchManagedGuilds("u-5"), /Failed to fetch guilds/);
});

test("userCanManageGuild is true only for guilds in the managed list", async () => {
  seedUser("u-6", 3_600_000);
  respond = () => ({
    status: 200,
    body: [{ id: "g-1", name: "One", icon: null, owner: true, permissions: "0" }],
  });
  assert.equal(await userCanManageGuild("u-6", "g-1"), true);
  assert.equal(await userCanManageGuild("u-6", "g-2"), false);
});
