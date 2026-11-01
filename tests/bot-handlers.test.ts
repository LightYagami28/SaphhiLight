import "./helpers/setup";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after, mock } from "node:test";
import { REST, Routes } from "discord.js";
import { createAndStartClient, registerSlashCommands } from "../src/bot/client";
import { loadCommands } from "../src/bot/handlers/commandHandler";
import { loadEvents } from "../src/bot/handlers/eventHandler";
import { collectModuleFiles } from "../src/bot/handlers/loadFiles";
import { getActiveClients, startAllBotInstances } from "../src/bot/runner";
import { BotClient } from "../src/bot/structures/botClient";
import { updateBrandingConfig } from "../src/database/repositories/branding";
import { encryptSecret } from "../src/shared/crypto";
import { env } from "../src/shared/env";
import { flush, quiet } from "./helpers/botFakes";

const BOT_DIR = path.resolve(__dirname, "..", "src", "bot");
// path.relative() only yields a usable relative path on the same drive as the bot sources.
let base = os.tmpdir();
if (path.parse(base).root !== path.parse(BOT_DIR).root) base = path.join(BOT_DIR, "..", "..", "node_modules", ".cache");
fs.mkdirSync(base, { recursive: true });
const tmp = fs.mkdtempSync(path.join(base, "saphhilight-handlers-"));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

function write(rel: string, content = "module.exports = {};"): string {
  const full = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  return full;
}

/** Makes the loaders see `files` as the content of `bot/<dir>` instead of the real directory. */
function redirectDir(dir: "commands" | "events", files: string[]) {
  const real = path.join(BOT_DIR, dir);
  const origExists = fs.existsSync;
  const origRead = fs.readdirSync as (...args: any[]) => any;
  const exists = mock.method(fs, "existsSync", (p: any) => path.resolve(String(p)) === real || origExists(p));
  const read = mock.method(fs, "readdirSync", (p: any, opts: any) => {
    if (path.resolve(String(p)) !== real) return origRead(p, opts);
    return files.map((f) => ({ name: path.relative(real, f), isDirectory: () => false }));
  });
  return () => {
    exists.mock.restore();
    read.mock.restore();
  };
}

// ---------- loadFiles ----------

test("collectModuleFiles returns an empty list for a missing directory", () => {
  assert.deepEqual(collectModuleFiles(path.join(tmp, "does-not-exist")), []);
});

test("collectModuleFiles walks sub directories and keeps only .ts and .js files without .d.ts", () => {
  const dir = path.join(tmp, "walk");
  const keep = [write("walk/a.ts"), write("walk/b.js"), write("walk/sub/c.ts")];
  write("walk/types.d.ts");
  write("walk/notes.txt");
  assert.deepEqual(collectModuleFiles(dir).sort(), keep.sort());
});

// ---------- commandHandler ----------

test("loadCommands registers the real commands and their lower-cased aliases", () => {
  const client = new BotClient();
  loadCommands(client);
  assert.ok(client.commands.size > 5);
  assert.ok(client.commands.has("ping"));
  assert.ok(client.aliases.size > 0);
  for (const [alias, name] of client.aliases) {
    assert.equal(alias, alias.toLowerCase());
    assert.equal(client.commands.get(name)?.kind, "simple");
  }
  void client.destroy();
});

test("loadCommands clears previous commands, accepts default and named exports and skips modules without a command", () => {
  const files = [
    write("cmds/default.js", 'module.exports = { default: { kind: "simple", name: "alpha", aliases: ["AL", "Beta"], category: "x" } };'),
    write("cmds/named.js", 'module.exports = { command: { kind: "slash", data: { name: "gamma" }, category: "x" } };'),
    write("cmds/none.js", "module.exports = { somethingElse: 1 };"),
    write("cmds/noalias.js", 'module.exports = { default: { kind: "simple", name: "delta", category: "x" } };'),
  ];
  const restore = redirectDir("commands", files);
  const client = new BotClient();
  client.commands.set("stale", {} as any);
  client.aliases.set("stale", "stale");
  loadCommands(client);
  restore();
  assert.deepEqual([...client.commands.keys()].sort(), ["alpha", "delta", "gamma"]);
  assert.deepEqual([...client.aliases.entries()].sort(), [["al", "alpha"], ["beta", "alpha"]]);
  void client.destroy();
});

// ---------- eventHandler ----------

test("loadEvents wires every real event once, with ready registered as a one-shot", () => {
  const client = new BotClient();
  loadEvents(client);
  for (const name of ["messageCreate", "interactionCreate", "guildMemberAdd", "channelCreate", "voiceStateUpdate"]) {
    assert.equal(client.listenerCount(name), 1, name);
  }
  assert.equal(client.listenerCount("clientReady"), 1);
  client.emit("clientReady" as any, client as any);
  assert.equal(client.listenerCount("clientReady"), 0);
  void client.destroy();
});

test("loadEvents runs handlers with the client, logs failures and skips modules without an event", async () => {
  const sink = path.join(tmp, "events-sink.json");
  fs.writeFileSync(sink, "[]");
  const record = `const fs=require("fs");const sink=${JSON.stringify(sink)};const rec=(v)=>fs.writeFileSync(sink,JSON.stringify([...JSON.parse(fs.readFileSync(sink,"utf8")),v]));`;
  const files = [
    write("evts/on.js", `${record} module.exports = { default: { name: "channelCreate", execute: async (c, arg) => { rec(["on", arg]); } } };`),
    write("evts/once.js", `${record} module.exports = { event: { name: "roleCreate", once: true, execute: (c, arg) => { rec(["once", arg]); } } };`),
    write("evts/fail.js", 'module.exports = { default: { name: "roleDelete", execute: async () => { throw new Error("handler broke"); } } };'),
    write("evts/none.js", "module.exports = {};"),
  ];
  const restore = redirectDir("events", files);
  const errors = quiet("error");
  const client = new BotClient();
  loadEvents(client);
  restore();

  client.emit("channelCreate", "c1" as any);
  client.emit("roleCreate", "r1" as any);
  client.emit("roleCreate", "r2" as any);
  client.emit("roleDelete", {} as any);
  await flush();

  assert.deepEqual(JSON.parse(fs.readFileSync(sink, "utf8")), [["on", "c1"], ["once", "r1"]]);
  assert.equal(client.listenerCount("roleCreate"), 0);
  assert.equal(errors.mock.callCount(), 1);
  assert.equal(errors.mock.calls[0].arguments[0], "[event:roleDelete]");
  assert.match(String((errors.mock.calls[0].arguments[1] as Error).message), /handler broke/);
  errors.mock.restore();
  void client.destroy();
});

// ---------- client ----------

test("createAndStartClient logs in with the token and applies the guild ownership options", async () => {
  const login = mock.method(BotClient.prototype, "login", async (_token?: string) => "ok");
  const plain = await createAndStartClient({ token: "t-main" });
  assert.equal(plain.isBranded, false);
  assert.equal(plain.brandedGuildIds, null);
  assert.equal(plain.excludedGuildIds.size, 0);
  assert.ok(plain.commands.has("ping"));
  assert.equal(plain.listenerCount("messageCreate"), 1);

  const branded = await createAndStartClient({ token: "t-brand", isBranded: true, brandedGuildIds: ["g1"] });
  assert.equal(branded.isBranded, true);
  assert.deepEqual([...branded.brandedGuildIds!], ["g1"]);

  const main = await createAndStartClient({ token: "t-main2", excludedGuildIds: ["g1", "g2"] });
  assert.deepEqual([...main.excludedGuildIds].sort(), ["g1", "g2"]);

  assert.deepEqual(login.mock.calls.map((c) => c.arguments[0]), ["t-main", "t-brand", "t-main2"]);
  login.mock.restore();
  for (const c of [plain, branded, main]) void c.destroy();
});

test("registerSlashCommands registers the global commands when no guild is given", async () => {
  const put = mock.method(REST.prototype, "put", async (_route: any, _opts: any) => []);
  await registerSlashCommands("tok", "client-1");
  assert.equal(put.mock.callCount(), 1);
  assert.equal(put.mock.calls[0].arguments[0], Routes.applicationCommands("client-1"));
  const body = (put.mock.calls[0].arguments[1] as any).body as { name: string }[];
  assert.ok(body.some((c) => c.name === "ping"));
  put.mock.restore();
});

test("registerSlashCommands registers per guild, in order, when guild ids are given", async () => {
  const put = mock.method(REST.prototype, "put", async (_route: any, _opts: any) => []);
  await registerSlashCommands("tok", "client-1", ["g1", "g2"]);
  assert.deepEqual(
    put.mock.calls.map((c) => c.arguments[0]),
    [Routes.applicationGuildCommands("client-1", "g1"), Routes.applicationGuildCommands("client-1", "g2")],
  );
  put.mock.restore();
});

// ---------- runner ----------

test("startAllBotInstances refuses to start without bot credentials", async () => {
  env.discordToken = "";
  await assert.rejects(startAllBotInstances(), /DISCORD_TOKEN is not set/);
  assert.equal(getActiveClients().length, 0);
});

test("startAllBotInstances boots the main bot plus database and static branded instances, isolating failures", async () => {
  env.discordToken = "main-token";
  env.clientId = "client-id";
  process.env.ENCRYPTION_KEY = "test-encryption-key-0123456789abcdef";
  updateBrandingConfig("g-db-ok", { status: "active", assignedTokenRef: encryptSecret("db-ok-token") });
  updateBrandingConfig("g-db-bad", { status: "active", assignedTokenRef: "not-a-valid-payload" });
  updateBrandingConfig("g-db-notoken", { status: "active", assignedTokenRef: null });
  updateBrandingConfig("g-db-inactive", { status: "inactive", assignedTokenRef: encryptSecret("inactive-token") });
  env.brandedInstances.push({ token: "static-ok", guildIds: ["g-static-1", "g-static-2"] });
  env.brandedInstances.push({ token: "static-bad", guildIds: ["g-static-bad"] });

  const logins: string[] = [];
  let withUser = true;
  const login = mock.method(BotClient.prototype, "login", async function (this: BotClient, token?: string) {
    logins.push(String(token));
    if (token === "static-bad") throw new Error("invalid token");
    if (withUser) Object.defineProperty(this, "user", { value: { tag: "Bot#0001" }, configurable: true });
    return "ok";
  });
  const log = quiet("log");
  const errors = quiet("error");

  await startAllBotInstances();

  assert.deepEqual(logins, ["main-token", "db-ok-token", "static-ok", "static-bad"]);
  const clients = [...getActiveClients()];
  assert.equal(clients.length, 3);
  const [main, dbBranded, staticBranded] = clients;
  assert.equal(main.isBranded, false);
  assert.deepEqual(
    [...main.excludedGuildIds].sort(),
    ["g-db-bad", "g-db-ok", "g-static-1", "g-static-2", "g-static-bad"],
  );
  assert.equal(dbBranded.isBranded, true);
  assert.deepEqual([...dbBranded.brandedGuildIds!], ["g-db-ok"]);
  assert.deepEqual([...staticBranded.brandedGuildIds!], ["g-static-1", "g-static-2"]);

  const messages = errors.mock.calls.map((c) => String(c.arguments[0]));
  assert.ok(messages.some((m) => m.includes("failed to start branded instance for guild g-db-bad")));
  assert.ok(messages.some((m) => m.includes("failed to start static branded instance")));
  const logged = log.mock.calls.map((c) => String(c.arguments[0]));
  assert.ok(logged.some((m) => m.includes("main instance logged in as Bot#0001")));
  assert.ok(logged.some((m) => m.includes("branded instance for guild g-db-ok logged in as Bot#0001")));
  assert.ok(logged.some((m) => m.includes("static branded instance logged in as Bot#0001 for 2 guild(s)")));

  withUser = false;
  log.mock.resetCalls();
  await startAllBotInstances();
  assert.equal(getActiveClients().length, 6);
  assert.ok(log.mock.calls.some((c) => String(c.arguments[0]).includes("main instance logged in as undefined")));

  login.mock.restore();
  log.mock.restore();
  errors.mock.restore();
  for (const c of getActiveClients()) void c.destroy();
});
