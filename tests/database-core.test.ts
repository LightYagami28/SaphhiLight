import "./helpers/setup";
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { db, nextCaseNumber, parseJsonColumn } from "../src/database/db";
import { env } from "../src/shared/env";

test("db creates the migrated schema", () => {
  const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => t.name);
  assert.ok(tables.includes("cases"));
  assert.ok(tables.includes("dashboard_sessions"));
});

test("nextCaseNumber starts at 1 for a guild without cases", () => {
  assert.equal(nextCaseNumber("g-empty"), 1);
});

test("nextCaseNumber increments past the highest case of that guild only", () => {
  const ins = db.prepare("INSERT INTO cases (guild_id, case_number, type, user_id, moderator_id) VALUES (?, ?, 'warn', 'u', 'm')");
  ins.run("g-a", 1);
  ins.run("g-a", 7);
  ins.run("g-b", 2);
  assert.equal(nextCaseNumber("g-a"), 8);
  assert.equal(nextCaseNumber("g-b"), 3);
});

test("parseJsonColumn parses valid JSON", () => {
  assert.deepEqual(parseJsonColumn('{"a":1}', {}), { a: 1 });
});

test("parseJsonColumn returns fallback for null, undefined and empty input", () => {
  assert.deepEqual(parseJsonColumn(null, [1]), [1]);
  assert.deepEqual(parseJsonColumn(undefined, [2]), [2]);
  assert.deepEqual(parseJsonColumn("", [3]), [3]);
});

test("parseJsonColumn returns fallback for invalid JSON", () => {
  assert.deepEqual(parseJsonColumn("{nope", ["x"]), ["x"]);
});

// ---- backupScheduler (Supabase and cron mocked through require.cache) ----

type Call = { name: string; args: unknown[] };
const calls: Call[] = [];
const state: { uploadError: { message: string } | null; list: { data: any; error: any } } = {
  uploadError: null,
  list: { data: [], error: null },
};
let scheduled: { expr: string; fn: () => void } | null = null;

function mock(id: string, exports: unknown): void {
  const resolved = require.resolve(id);
  require(id);
  require.cache[resolved]!.exports = exports;
}

mock("@supabase/supabase-js", {
  createClient: (url: string, key: string, opts: unknown) => {
    calls.push({ name: "createClient", args: [url, key, opts] });
    return {
      storage: {
        from: (bucket: string) => ({
          upload: async (p: string, body: Buffer, o: unknown) => {
            calls.push({ name: "upload", args: [bucket, p, body, o] });
            return { error: state.uploadError };
          },
          list: async (folder: string, o: unknown) => {
            calls.push({ name: "list", args: [bucket, folder, o] });
            return state.list;
          },
          remove: async (paths: string[]) => {
            calls.push({ name: "remove", args: [bucket, paths] });
            return { error: null };
          },
        }),
      },
    };
  },
});
mock("node-cron", {
  __esModule: true,
  default: { schedule: (expr: string, fn: () => void) => { scheduled = { expr, fn }; } },
  schedule: (expr: string, fn: () => void) => { scheduled = { expr, fn }; },
});

// tsc (CommonJS) keeps this import after the mocks above, so the module sees the fake Supabase/cron.
import { runBackupNow, startBackupScheduler } from "../src/database/backupScheduler";

function capture(level: "log" | "warn" | "error"): string[][] {
  const out: string[][] = [];
  (console as any)[level] = (...a: unknown[]) => out.push(a.map(String));
  return out;
}
const orig = { log: console.log, warn: console.warn, error: console.error };
function reset(): void {
  calls.length = 0;
  state.uploadError = null;
  state.list = { data: [], error: null };
  scheduled = null;
  Object.assign(console, orig);
  env.supabaseUrl = "https://example.supabase.co";
  env.supabaseSecretKey = "secret";
  process.env.ENCRYPTION_KEY = "enc-key";
}

test("runBackupNow skips and warns when Supabase is not configured", async () => {
  reset();
  env.supabaseUrl = "";
  const warns = capture("warn");
  await runBackupNow();
  assert.equal(calls.length, 0);
  assert.match(warns[0][0], /skipping scheduled backup/);
});

test("runBackupNow skips when only the secret key is missing", async () => {
  reset();
  env.supabaseSecretKey = "";
  capture("warn");
  await runBackupNow();
  assert.equal(calls.length, 0);
});

test("runBackupNow uploads an encrypted copy of the database and logs it", async () => {
  reset();
  const logs = capture("log");
  await runBackupNow();
  const upload = calls.find((c) => c.name === "upload")!;
  assert.equal(upload.args[0], env.supabaseBackupBucket);
  assert.match(upload.args[1] as string, /^sqlite\/.+\.sqlite\.enc$/);
  const body = upload.args[2] as Buffer;
  const raw = fs.readFileSync(env.databasePath);
  assert.ok(raw.length > 0);
  assert.equal(body.length, raw.length + 12 + 16);
  assert.ok(!body.subarray(28).equals(raw));
  assert.deepEqual(upload.args[3], { contentType: "application/octet-stream", upsert: false });
  assert.deepEqual(calls[0].args[2], { auth: { persistSession: false } });
  assert.match(logs[0][0], /uploaded sqlite\//);
});

test("runBackupNow throws when ENCRYPTION_KEY is missing", async () => {
  reset();
  delete process.env.ENCRYPTION_KEY;
  await assert.rejects(runBackupNow(), /ENCRYPTION_KEY is not set/);
  assert.ok(!calls.some((c) => c.name === "upload"));
});

test("runBackupNow logs the error and does not prune when the upload fails", async () => {
  reset();
  state.uploadError = { message: "boom" };
  const errs = capture("error");
  await runBackupNow();
  assert.deepEqual(errs[0], ["[backup] upload failed:", "boom"]);
  assert.ok(!calls.some((c) => c.name === "list"));
});

test("runBackupNow stops quietly when listing old backups returns an error", async () => {
  reset();
  state.list = { data: null, error: { message: "x" } };
  capture("log");
  await runBackupNow();
  assert.ok(calls.some((c) => c.name === "list"));
  assert.ok(!calls.some((c) => c.name === "remove"));
});

test("runBackupNow stops quietly when listing returns no data and no error", async () => {
  reset();
  state.list = { data: null, error: null };
  capture("log");
  await runBackupNow();
  assert.ok(calls.some((c) => c.name === "list"));
  assert.ok(!calls.some((c) => c.name === "remove"));
});

test("runBackupNow removes only backups older than the retention window", async () => {
  reset();
  const old = new Date(Date.now() - (env.backupRetentionDays + 1) * 86_400_000).toISOString();
  const fresh = new Date().toISOString();
  state.list = {
    data: [
      { name: "old.enc", created_at: old },
      { name: "fresh.enc", created_at: fresh },
      { name: "nodate.enc", created_at: null },
    ],
    error: null,
  };
  const logs = capture("log");
  await runBackupNow();
  const remove = calls.find((c) => c.name === "remove")!;
  assert.deepEqual(remove.args[1], ["sqlite/old.enc"]);
  assert.match(logs[1][0], /pruned 1 backup\(s\)/);
});

test("runBackupNow does not call remove when nothing is stale", async () => {
  reset();
  state.list = { data: [{ name: "fresh.enc", created_at: new Date().toISOString() }], error: null };
  capture("log");
  await runBackupNow();
  assert.ok(calls.some((c) => c.name === "list"));
  assert.ok(!calls.some((c) => c.name === "remove"));
});

test("startBackupScheduler warns and schedules nothing without Supabase config", () => {
  reset();
  env.supabaseUrl = "";
  const warns = capture("warn");
  startBackupScheduler();
  assert.equal(scheduled, null);
  assert.match(warns[0][0], /daily backups are disabled/);
});

test("startBackupScheduler schedules the configured cron expression", () => {
  reset();
  const logs = capture("log");
  startBackupScheduler();
  assert.equal(scheduled!.expr, env.backupCron);
  assert.match(logs[0][0], /scheduled daily Supabase backup/);
});

test("scheduled callback runs a backup", async () => {
  reset();
  capture("log");
  startBackupScheduler();
  scheduled!.fn();
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(calls.some((c) => c.name === "upload"));
});

test("scheduled callback logs failures instead of throwing", async () => {
  reset();
  capture("log");
  startBackupScheduler();
  delete process.env.ENCRYPTION_KEY;
  const errs = capture("error");
  scheduled!.fn();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(errs[0][0], "[backup] scheduled run failed");
});
