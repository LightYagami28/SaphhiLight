import test from "node:test";
import assert from "node:assert/strict";
import { decryptSecret, encryptSecret, timingSafeEqual } from "../src/shared/crypto";

const ENV_KEYS = [
  "DOTENV_CONFIG_PATH",
  "DISCORD_TOKEN",
  "DISCORD_CLIENT_ID",
  "DISCORD_CLIENT_SECRET",
  "DEV_GUILD_IDS",
  "OWNER_IDS",
  "DATABASE_PATH",
  "DASHBOARD_PORT",
  "DASHBOARD_BASE_URL",
  "DISCORD_OAUTH_REDIRECT_URI",
  "SESSION_SECRET",
  "ENCRYPTION_KEY",
  "BRANDED_BOT_INSTANCES",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "STRIPE_PRICE_TIER_SMALL_MONTHLY",
  "STRIPE_PRICE_TIER_SMALL_YEARLY",
  "STRIPE_PRICE_TIER_MEDIUM_MONTHLY",
  "STRIPE_PRICE_TIER_MEDIUM_YEARLY",
  "STRIPE_PRICE_TIER_LARGE_MONTHLY",
  "STRIPE_PRICE_TIER_LARGE_YEARLY",
  "STRIPE_PRICE_TIER_XLARGE_MONTHLY",
  "STRIPE_PRICE_TIER_XLARGE_YEARLY",
  "TWITCH_CLIENT_ID",
  "TWITCH_CLIENT_SECRET",
  "YOUTUBE_POLL_INTERVAL_SECONDS",
  "TWITCH_POLL_INTERVAL_SECONDS",
  "TIKTOK_POLL_INTERVAL_SECONDS",
  "OPENAI_API_KEY",
  "SUPABASE_URL",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_JWKS_URL",
  "SUPABASE_BACKUP_BUCKET",
  "BACKUP_CRON",
  "BACKUP_RETENTION_DAYS",
];

/** Loads a fresh copy of the env module with exactly the given variables set. */
async function loadEnv(vars: Record<string, string> = {}) {
  for (const key of ENV_KEYS) delete process.env[key];
  process.env.DOTENV_CONFIG_PATH = "does-not-exist.env";
  Object.assign(process.env, vars);
  const id = require.resolve("../src/shared/env");
  delete require.cache[id];
  return require(id) as typeof import("../src/shared/env");
}

test("encryptSecret and decryptSecret round-trip a value", () => {
  process.env.ENCRYPTION_KEY = "unit-test-key";
  const payload = encryptSecret("super secret ✓");
  assert.notEqual(payload, "super secret ✓");
  assert.equal(payload.split(".").length, 3);
  assert.equal(decryptSecret(payload), "super secret ✓");
});

test("encryptSecret produces a different payload each time", () => {
  process.env.ENCRYPTION_KEY = "unit-test-key";
  assert.notEqual(encryptSecret("same"), encryptSecret("same"));
});

test("encryptSecret refuses to run without ENCRYPTION_KEY", () => {
  delete process.env.ENCRYPTION_KEY;
  assert.throws(() => encryptSecret("x"), /ENCRYPTION_KEY is not set/);
});

test("decryptSecret rejects malformed payloads", () => {
  process.env.ENCRYPTION_KEY = "unit-test-key";
  for (const bad of ["", "a.b", "a..c", ".b.c"]) {
    assert.throws(() => decryptSecret(bad), /Malformed encrypted payload/);
  }
});

test("decryptSecret rejects a payload encrypted with a different key", () => {
  process.env.ENCRYPTION_KEY = "key-one";
  const payload = encryptSecret("x");
  process.env.ENCRYPTION_KEY = "key-two";
  assert.throws(() => decryptSecret(payload));
});

test("decryptSecret rejects a tampered ciphertext", () => {
  process.env.ENCRYPTION_KEY = "unit-test-key";
  const [iv, tag, data] = encryptSecret("hello world").split(".");
  const flipped = Buffer.from(data, "base64");
  flipped[0] ^= 0xff;
  assert.throws(() => decryptSecret([iv, tag, flipped.toString("base64")].join(".")));
});

test("timingSafeEqual is true only for identical strings", () => {
  assert.equal(timingSafeEqual("abc", "abc"), true);
  assert.equal(timingSafeEqual("abc", "abd"), false);
});

test("timingSafeEqual is false for different lengths", () => {
  assert.equal(timingSafeEqual("abc", "abcd"), false);
});

test("env falls back to defaults when nothing is configured", async () => {
  const { env } = await loadEnv();
  assert.equal(env.discordToken, "");
  assert.equal(env.clientId, "");
  assert.deepEqual(env.devGuildIds, []);
  assert.deepEqual(env.ownerIds, []);
  assert.match(env.databasePath, /data[\\/]saphhilight\.sqlite$/);
  assert.equal(env.dashboardPort, 3000);
  assert.equal(env.dashboardBaseUrl, "http://localhost:3000");
  assert.equal(env.oauthRedirectUri, "http://localhost:3000/auth/discord/callback");
  assert.equal(env.sessionSecret, "insecure-dev-secret-change-me");
  assert.deepEqual(env.brandedInstances, []);
  assert.equal(env.stripePriceIds.xlarge.yearly, "");
  assert.equal(env.youtubePollIntervalSeconds, 120);
  assert.equal(env.twitchPollIntervalSeconds, 90);
  assert.equal(env.tiktokPollIntervalSeconds, 180);
  assert.equal(env.supabaseBackupBucket, "saphhilight-backups");
  assert.equal(env.backupCron, "0 3 * * *");
  assert.equal(env.backupRetentionDays, 14);
});

test("env reads every configured variable", async () => {
  const { env } = await loadEnv({
    DISCORD_TOKEN: "tok",
    DISCORD_CLIENT_ID: "cid",
    DISCORD_CLIENT_SECRET: "csec",
    DEV_GUILD_IDS: " 1, 2 ,,3 ",
    OWNER_IDS: "9",
    DATABASE_PATH: "./custom.sqlite",
    DASHBOARD_PORT: "8080",
    DASHBOARD_BASE_URL: "https://dash.example",
    DISCORD_OAUTH_REDIRECT_URI: "https://dash.example/cb",
    SESSION_SECRET: "sess",
    STRIPE_SECRET_KEY: "sk",
    STRIPE_WEBHOOK_SECRET: "whsec",
    STRIPE_PRICE_TIER_SMALL_MONTHLY: "p1",
    STRIPE_PRICE_TIER_SMALL_YEARLY: "p2",
    STRIPE_PRICE_TIER_MEDIUM_MONTHLY: "p3",
    STRIPE_PRICE_TIER_MEDIUM_YEARLY: "p4",
    STRIPE_PRICE_TIER_LARGE_MONTHLY: "p5",
    STRIPE_PRICE_TIER_LARGE_YEARLY: "p6",
    STRIPE_PRICE_TIER_XLARGE_MONTHLY: "p7",
    STRIPE_PRICE_TIER_XLARGE_YEARLY: "p8",
    TWITCH_CLIENT_ID: "tid",
    TWITCH_CLIENT_SECRET: "tsec",
    YOUTUBE_POLL_INTERVAL_SECONDS: "10",
    TWITCH_POLL_INTERVAL_SECONDS: "20",
    TIKTOK_POLL_INTERVAL_SECONDS: "30",
    OPENAI_API_KEY: "oa",
    SUPABASE_URL: "https://sb",
    SUPABASE_SECRET_KEY: "sbs",
    SUPABASE_PUBLISHABLE_KEY: "sbp",
    SUPABASE_JWKS_URL: "https://sb/jwks",
    SUPABASE_BACKUP_BUCKET: "bk",
    BACKUP_CRON: "*/5 * * * *",
    BACKUP_RETENTION_DAYS: "3",
  });
  assert.equal(env.discordToken, "tok");
  assert.equal(env.clientId, "cid");
  assert.equal(env.clientSecret, "csec");
  assert.deepEqual(env.devGuildIds, ["1", "2", "3"]);
  assert.deepEqual(env.ownerIds, ["9"]);
  assert.match(env.databasePath, /custom\.sqlite$/);
  assert.equal(env.dashboardPort, 8080);
  assert.equal(env.dashboardBaseUrl, "https://dash.example");
  assert.equal(env.oauthRedirectUri, "https://dash.example/cb");
  assert.equal(env.sessionSecret, "sess");
  assert.equal(env.stripeSecretKey, "sk");
  assert.equal(env.stripeWebhookSecret, "whsec");
  assert.deepEqual(env.stripePriceIds, {
    small: { monthly: "p1", yearly: "p2" },
    medium: { monthly: "p3", yearly: "p4" },
    large: { monthly: "p5", yearly: "p6" },
    xlarge: { monthly: "p7", yearly: "p8" },
  });
  assert.equal(env.twitchClientId, "tid");
  assert.equal(env.twitchClientSecret, "tsec");
  assert.equal(env.youtubePollIntervalSeconds, 10);
  assert.equal(env.twitchPollIntervalSeconds, 20);
  assert.equal(env.tiktokPollIntervalSeconds, 30);
  assert.equal(env.openaiApiKey, "oa");
  assert.equal(env.supabaseUrl, "https://sb");
  assert.equal(env.supabaseSecretKey, "sbs");
  assert.equal(env.supabasePublishableKey, "sbp");
  assert.equal(env.supabaseJwksUrl, "https://sb/jwks");
  assert.equal(env.supabaseBackupBucket, "bk");
  assert.equal(env.backupCron, "*/5 * * * *");
  assert.equal(env.backupRetentionDays, 3);
});

test("env ignores non-positive or non-numeric numeric settings", async () => {
  const { env } = await loadEnv({ DASHBOARD_PORT: "abc", YOUTUBE_POLL_INTERVAL_SECONDS: "0", TWITCH_POLL_INTERVAL_SECONDS: "-4" });
  assert.equal(env.dashboardPort, 3000);
  assert.equal(env.youtubePollIntervalSeconds, 120);
  assert.equal(env.twitchPollIntervalSeconds, 90);
});

test("env parses branded instances and drops malformed entries", async () => {
  const { env } = await loadEnv({
    BRANDED_BOT_INSTANCES: JSON.stringify([
      { token: "a", guildIds: ["1", "2"] },
      { token: "b" },
      { token: 5 },
      null,
    ]),
  });
  assert.deepEqual(env.brandedInstances, [
    { token: "a", guildIds: ["1", "2"] },
    { token: "b", guildIds: [] },
  ]);
});

test("env treats invalid or non-array branded instance JSON as empty", async () => {
  assert.deepEqual((await loadEnv({ BRANDED_BOT_INSTANCES: "{not json" })).env.brandedInstances, []);
  assert.deepEqual((await loadEnv({ BRANDED_BOT_INSTANCES: '{"token":"a"}' })).env.brandedInstances, []);
});

test("assertBotEnv requires the Discord token and client id", async () => {
  const mod = await loadEnv();
  assert.throws(() => mod.assertBotEnv(), /DISCORD_TOKEN is not set/);
  mod.env.discordToken = "tok";
  assert.throws(() => mod.assertBotEnv(), /DISCORD_CLIENT_ID is not set/);
});

test("assertBotEnv requires real secrets and passes once configured", async () => {
  const mod = await loadEnv({ DISCORD_TOKEN: "tok", DISCORD_CLIENT_ID: "cid" });
  assert.throws(() => mod.assertBotEnv(), /SESSION_SECRET is not set/);
  mod.env.sessionSecret = "";
  assert.throws(() => mod.assertBotEnv(), /SESSION_SECRET is not set/);
  mod.env.sessionSecret = "real-secret";
  assert.throws(() => mod.assertBotEnv(), /ENCRYPTION_KEY is not set/);
  process.env.ENCRYPTION_KEY = "k";
  assert.doesNotThrow(() => mod.assertBotEnv());
});

test("assertDashboardEnv requires the OAuth client credentials", async () => {
  const mod = await loadEnv({ SESSION_SECRET: "real-secret", ENCRYPTION_KEY: "k" });
  assert.throws(() => mod.assertDashboardEnv(), /DISCORD_CLIENT_ID \/ DISCORD_CLIENT_SECRET/);
  mod.env.clientId = "cid";
  assert.throws(() => mod.assertDashboardEnv(), /DISCORD_CLIENT_ID \/ DISCORD_CLIENT_SECRET/);
  mod.env.clientSecret = "csec";
  assert.doesNotThrow(() => mod.assertDashboardEnv());
});
