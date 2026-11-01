import "./helpers/setup";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import express from "express";
import { env } from "../src/shared/env";

process.env.ENCRYPTION_KEY ??= "test-encryption-key";

function freshRequire<T>(id: string): T {
  delete require.cache[require.resolve(id)];
  return require(id) as T;
}

function fakeRes() {
  const out: { status?: number; json?: unknown; redirect?: string; cookies: [string, string][] } = { cookies: [] };
  const res: any = {
    status(code: number) { out.status = code; return res; },
    json(body: unknown) { out.json = body; return res; },
    redirect(url: string) { out.redirect = url; },
    cookie(name: string, value: string) { out.cookies.push([name, value]); return res; },
  };
  return { res, out };
}

// ---- requireAuth ----

test("requireAuth redirects anonymous callers to the Discord login", () => {
  const { requireAuth } = require("../src/dashboard/middleware/requireAuth") as typeof import("../src/dashboard/middleware/requireAuth");
  const { res, out } = fakeRes();
  let called = false;
  requireAuth({ session: {} } as any, res, () => { called = true; });
  assert.equal(out.redirect, "/auth/discord");
  assert.equal(called, false);
});

test("requireAuth lets logged-in users through", () => {
  const { requireAuth } = require("../src/dashboard/middleware/requireAuth") as typeof import("../src/dashboard/middleware/requireAuth");
  const { res, out } = fakeRes();
  let called = false;
  requireAuth({ session: { userId: "u1" } } as any, res, () => { called = true; });
  assert.equal(called, true);
  assert.equal(out.redirect, undefined);
});

// ---- requireGuildAccess (userCanManageGuild replaced through require.cache) ----

const authPath = require.resolve("../src/dashboard/auth");
require("../src/dashboard/auth");
const realAuth = require.cache[authPath]!.exports;
let canManageResult: boolean | Error = true;
const asked: [string, string][] = [];
require.cache[authPath]!.exports = {
  ...realAuth,
  userCanManageGuild: (u: string, g: string) => {
    asked.push([u, g]);
    if (canManageResult instanceof Error) throw canManageResult;
    return Promise.resolve(canManageResult);
  },
};
const { requireGuildAccess } = require("../src/dashboard/middleware/requireGuildAccess") as typeof import("../src/dashboard/middleware/requireGuildAccess");

async function runGuardAccess(guildId: string | undefined) {
  const { res, out } = fakeRes();
  let called = false;
  await requireGuildAccess({ params: { guildId }, session: { userId: "u1" } } as any, res, () => { called = true; });
  return { out, called };
}

test("requireGuildAccess rejects a missing guild id with 400", async () => {
  const { out, called } = await runGuardAccess(undefined);
  assert.equal(out.status, 400);
  assert.deepEqual(out.json, { error: "Invalid guild ID" });
  assert.equal(called, false);
});

test("requireGuildAccess rejects a non-snowflake guild id with 400", async () => {
  const { out } = await runGuardAccess("abc");
  assert.equal(out.status, 400);
});

test("requireGuildAccess answers 403 when the user cannot manage the guild", async () => {
  canManageResult = false;
  const { out, called } = await runGuardAccess("123456789012345678");
  assert.equal(out.status, 403);
  assert.equal(called, false);
});

test("requireGuildAccess calls next and checks the right user and guild when allowed", async () => {
  canManageResult = true;
  asked.length = 0;
  const { out, called } = await runGuardAccess("123456789012345678");
  assert.equal(called, true);
  assert.equal(out.status, undefined);
  assert.deepEqual(asked, [["u1", "123456789012345678"]]);
});

test("requireGuildAccess answers 500 and logs when Discord verification throws", async () => {
  canManageResult = new Error("discord down");
  const logged: unknown[][] = [];
  const orig = console.error;
  console.error = (...a: unknown[]) => { logged.push(a); };
  try {
    const { out, called } = await runGuardAccess("123456789012345678");
    assert.equal(out.status, 500);
    assert.equal(called, false);
  } finally {
    console.error = orig;
  }
  assert.equal(logged[0][0], "[requireGuildAccess]");
});

// ---- csrf ----

type CsrfModule = typeof import("../src/dashboard/middleware/csrf");

function csrfRoundTrip(csrf: CsrfModule, send: (token: string) => { headers: any; body?: any }) {
  const req: any = { session: { id: "sess-1" }, cookies: {}, headers: {}, method: "GET" };
  const { res, out } = fakeRes();
  const token = csrf.generateCsrfToken(req, res);
  const [cookieName, cookieValue] = out.cookies[0];
  const sent = send(token);
  const post: any = {
    session: { id: "sess-1" },
    cookies: { [cookieName]: cookieValue },
    headers: sent.headers,
    body: sent.body,
    method: "POST",
  };
  let nextArg: unknown = "not called";
  csrf.doubleCsrfProtection(post, fakeRes().res, (err?: unknown) => { nextArg = err; });
  return { cookieName, nextArg };
}

test("csrf accepts a token sent in the x-csrf-token header", () => {
  delete process.env.NODE_ENV;
  const csrf = freshRequire<CsrfModule>("../src/dashboard/middleware/csrf");
  const { cookieName, nextArg } = csrfRoundTrip(csrf, (t) => ({ headers: { "x-csrf-token": t } }));
  assert.equal(cookieName, "saphhilight.csrf");
  assert.equal(nextArg, undefined);
});

test("csrf accepts a token sent in the _csrf body field when no header is present", () => {
  const csrf = freshRequire<CsrfModule>("../src/dashboard/middleware/csrf");
  const { nextArg } = csrfRoundTrip(csrf, (t) => ({ headers: {}, body: { _csrf: t } }));
  assert.equal(nextArg, undefined);
});

test("csrf rejects a request carrying no token at all", () => {
  const csrf = freshRequire<CsrfModule>("../src/dashboard/middleware/csrf");
  const { nextArg } = csrfRoundTrip(csrf, () => ({ headers: {} }));
  assert.ok(nextArg instanceof Error);
});

test("csrf rejects a wrong token", () => {
  const csrf = freshRequire<CsrfModule>("../src/dashboard/middleware/csrf");
  const { nextArg } = csrfRoundTrip(csrf, () => ({ headers: { "x-csrf-token": "nope" } }));
  assert.ok(nextArg instanceof Error);
});

test("csrf uses the __Host- cookie name in production", () => {
  const prev = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    const csrf = freshRequire<CsrfModule>("../src/dashboard/middleware/csrf");
    const { cookieName, nextArg } = csrfRoundTrip(csrf, (t) => ({ headers: { "x-csrf-token": t } }));
    assert.equal(cookieName, "__Host-saphhilight.csrf");
    assert.equal(nextArg, undefined);
  } finally {
    if (prev === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prev;
  }
});

// ---- routes/api/branding ----

type Call = { args: any[] };
const checkoutCalls: Call[] = [];
let checkoutError: Error | null = null;

const stripePath = require.resolve("stripe");
require("stripe");
require.cache[stripePath]!.exports = {
  __esModule: true,
  default: class FakeStripe {
    checkout = { sessions: { create: (a: any) => { checkoutCalls.push({ args: [a] }); if (checkoutError) return Promise.reject(checkoutError);
      return Promise.resolve({ url: "https://stripe.test/session" });
    } } };
  },
};

async function withBrandingApp<T>(stripeKey: string, fn: (url: string) => Promise<T>): Promise<T> {
  const prevKey = env.stripeSecretKey;
  env.stripeSecretKey = stripeKey;
  const router = freshRequire<{ default: express.Router }>("../src/dashboard/routes/api/branding").default;
  env.stripeSecretKey = prevKey;
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json());
  app.use("/g/:guildId/branding", router);
  const server = app.listen(0);
  try {
    return await fn(`http://127.0.0.1:${(server.address() as AddressInfo).port}/g/777/branding`);
  } finally {
    server.close();
  }
}

const post = (url: string, body: unknown) =>
  fetch(`${url}/checkout`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

test("branding GET returns config, tiers and stripeConfigured=false without a Stripe key", async () => {
  await withBrandingApp("", async (url) => {
    const body: any = await (await fetch(url)).json();
    assert.equal(body.config.guildId, "777");
    assert.equal(body.config.status, "inactive");
    assert.ok(Array.isArray(body.tiers) || typeof body.tiers === "object");
    assert.equal(body.stripeConfigured, false);
  });
});

test("branding GET reports stripeConfigured=true when a Stripe key is set", async () => {
  await withBrandingApp("sk_test", async (url) => {
    assert.equal(((await (await fetch(url)).json()) as any).stripeConfigured, true);
  });
});

test("branding checkout answers 503 when billing is not configured", async () => {
  await withBrandingApp("", async (url) => {
    const res = await post(url, { tier: "small", period: "monthly" });
    assert.equal(res.status, 503);
  });
});

test("branding checkout answers 400 for an unknown tier", async () => {
  await withBrandingApp("sk_test", async (url) => {
    const res = await post(url, { tier: "bogus", period: "monthly" });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: "Unknown tier/period." });
  });
});

test("branding checkout answers 400 when the price id for the period is not configured", async () => {
  env.stripePriceIds.small.yearly = "";
  await withBrandingApp("sk_test", async (url) => {
    const res = await post(url, { tier: "small", period: "yearly" });
    assert.equal(res.status, 400);
  });
});

test("branding checkout creates a subscription session and returns its url", async () => {
  env.stripePriceIds.small.monthly = "price_123";
  checkoutCalls.length = 0;
  await withBrandingApp("sk_test", async (url) => {
    const res = await post(url, { tier: "small", period: "monthly" });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { url: "https://stripe.test/session" });
  });
  const arg = checkoutCalls[0].args[0];
  assert.equal(arg.mode, "subscription");
  assert.deepEqual(arg.line_items, [{ price: "price_123", quantity: 1 }]);
  assert.equal(arg.client_reference_id, "777");
  assert.deepEqual(arg.metadata, { guildId: "777", tier: "small" });
  assert.equal(arg.success_url, `${env.dashboardBaseUrl}/guilds/777/branding?checkout=success`);
  assert.equal(arg.cancel_url, `${env.dashboardBaseUrl}/guilds/777/branding?checkout=cancelled`);
});

test("branding checkout answers 500 and logs when Stripe fails", async () => {
  env.stripePriceIds.small.monthly = "price_123";
  checkoutError = new Error("stripe down");
  const logged: unknown[][] = [];
  const orig = console.error;
  console.error = (...a: unknown[]) => { logged.push(a); };
  try {
    await withBrandingApp("sk_test", async (url) => {
      const res = await post(url, { tier: "small", period: "monthly" });
      assert.equal(res.status, 500);
      assert.deepEqual(await res.json(), { error: "Could not start checkout." });
    });
  } finally {
    console.error = orig;
  }
  assert.equal(logged[0][0], "[stripe:checkout]");
});
