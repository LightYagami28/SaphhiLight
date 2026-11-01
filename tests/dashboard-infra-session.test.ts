import "./helpers/setup";
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import type session from "express-session";
import { db } from "../src/database/db";

// The store schedules its expired-session cleanup at import time, so fake the interval before loading it.
mock.timers.enable({ apis: ["setInterval"] });
const { SqliteSessionStore } = require("../src/dashboard/sessionStore") as typeof import("../src/dashboard/sessionStore");

const store = new SqliteSessionStore();
const data = (extra: Record<string, unknown> = {}, maxAge?: number) =>
  ({ cookie: { maxAge, originalMaxAge: maxAge }, userId: "u1", ...extra }) as unknown as session.SessionData;

const get = (sid: string) =>
  new Promise<{ err: unknown; value: session.SessionData | null | undefined }>((resolve) =>
    store.get(sid, (err, value) => resolve({ err, value })),
  );
const set = (sid: string, value: session.SessionData) => new Promise<unknown>((resolve) => store.set(sid, value, resolve));
const destroy = (sid: string) => new Promise<unknown>((resolve) => store.destroy(sid, resolve));
const expiresAt = (sid: string) => (db.prepare("SELECT expires_at FROM dashboard_sessions WHERE sid = ?").get(sid) as { expires_at: number } | undefined)?.expires_at;

test("get returns null for an unknown session", async () => {
  assert.deepEqual(await get("missing"), { err: null, value: null });
});

test("set then get round-trips the session data", async () => {
  assert.equal(await set("s1", data({ username: "alice" }, 60_000)), undefined);
  const { err, value } = await get("s1");
  assert.equal(err, null);
  assert.equal((value as unknown as { username: string }).username, "alice");
});

test("set overwrites an existing session and its expiry", async () => {
  await set("s2", data({ username: "old" }, 1000));
  await set("s2", data({ username: "new" }, 3_600_000));
  assert.equal(((await get("s2")).value as unknown as { username: string }).username, "new");
  assert.ok(expiresAt("s2")! > Date.now() + 3_000_000);
});

test("set defaults to a 24 hour lifetime when the cookie has no maxAge", async () => {
  await set("s3", data());
  assert.ok(expiresAt("s3")! > Date.now() + 23 * 3_600_000);
  await set("s3b", { userId: "u" } as unknown as session.SessionData);
  assert.ok(expiresAt("s3b")! > Date.now() + 23 * 3_600_000);
});

test("get returns null for an expired session", async () => {
  await set("s4", data({}, -1000));
  assert.deepEqual(await get("s4"), { err: null, value: null });
});

test("get reports corrupt stored JSON as an error", async () => {
  db.prepare("INSERT INTO dashboard_sessions (sid, sess, expires_at) VALUES (?, ?, ?)").run("bad", "{nope", Date.now() + 60_000);
  const { err } = await get("bad");
  assert.ok(err instanceof SyntaxError);
});

test("set reports an error and keeps working without a callback", async () => {
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  assert.ok((await set("s5", data(circular, 1000))) instanceof Error);
  assert.doesNotThrow(() => store.set("s5", data(circular, 1000)));
  assert.doesNotThrow(() => store.set("s5b", data({}, 1000)));
  assert.notEqual(expiresAt("s5b"), undefined);
});

test("destroy removes the session", async () => {
  await set("s6", data({}, 60_000));
  assert.equal(await destroy("s6"), undefined);
  assert.equal(expiresAt("s6"), undefined);
  assert.deepEqual(await get("s6"), { err: null, value: null });
});

test("destroy reports an error for an invalid session id and tolerates a missing callback", async () => {
  assert.ok((await destroy({} as unknown as string)) instanceof Error);
  assert.doesNotThrow(() => store.destroy({} as unknown as string));
  assert.doesNotThrow(() => store.destroy("never-existed"));
});

test("get reports an error for an invalid session id", async () => {
  const { err } = await get({} as unknown as string);
  assert.ok(err instanceof Error);
});

test("touch extends the expiry using the cookie maxAge", async () => {
  await set("s7", data({}, 1000));
  await new Promise<void>((resolve) => store.touch("s7", data({}, 7_200_000), resolve));
  assert.ok(expiresAt("s7")! > Date.now() + 7_000_000);
});

test("touch defaults to 24 hours and works without a callback", async () => {
  await set("s8", data({}, 1000));
  store.touch("s8", { userId: "u" } as unknown as session.SessionData);
  assert.ok(expiresAt("s8")! > Date.now() + 23 * 3_600_000);
});

test("touch still invokes the callback before surfacing an invalid session id", () => {
  let called = false;
  assert.throws(() => store.touch({} as unknown as string, data({}, 1000), () => (called = true)), Error);
  assert.equal(called, true);
});

test("the periodic cleanup deletes only expired sessions", async () => {
  await set("keep", data({}, 3_600_000));
  await set("drop", data({}, -60_000));
  mock.timers.tick(15 * 60_000);
  assert.equal(expiresAt("drop"), undefined);
  assert.notEqual(expiresAt("keep"), undefined);
});
