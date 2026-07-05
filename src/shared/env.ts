import "dotenv/config";
import path from "node:path";

function csv(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
}

function int(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export interface BrandedInstanceConfig {
  token: string;
  guildIds: string[];
}

function brandedInstances(): BrandedInstanceConfig[] {
  const raw = process.env.BRANDED_BOT_INSTANCES;
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry) => entry && typeof entry.token === "string")
      .map((entry) => ({
        token: entry.token as string,
        guildIds: Array.isArray(entry.guildIds) ? (entry.guildIds as string[]) : [],
      }));
  } catch {
    return [];
  }
}

export const env = {
  discordToken: process.env.DISCORD_TOKEN ?? "",
  clientId: process.env.DISCORD_CLIENT_ID ?? "",
  clientSecret: process.env.DISCORD_CLIENT_SECRET ?? "",
  devGuildIds: csv(process.env.DEV_GUILD_IDS),
  ownerIds: csv(process.env.OWNER_IDS),

  databasePath: process.env.DATABASE_PATH
    ? path.resolve(process.env.DATABASE_PATH)
    : path.resolve("./data/saphhilight.sqlite"),

  dashboardPort: int(process.env.DASHBOARD_PORT, 3000),
  dashboardBaseUrl: process.env.DASHBOARD_BASE_URL ?? "http://localhost:3000",
  oauthRedirectUri:
    process.env.DISCORD_OAUTH_REDIRECT_URI ?? "http://localhost:3000/auth/discord/callback",
  sessionSecret: process.env.SESSION_SECRET ?? "insecure-dev-secret-change-me",

  brandedInstances: brandedInstances(),

  stripeSecretKey: process.env.STRIPE_SECRET_KEY ?? "",
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? "",
  stripePriceIds: {
    small: {
      monthly: process.env.STRIPE_PRICE_TIER_SMALL_MONTHLY ?? "",
      yearly: process.env.STRIPE_PRICE_TIER_SMALL_YEARLY ?? "",
    },
    medium: {
      monthly: process.env.STRIPE_PRICE_TIER_MEDIUM_MONTHLY ?? "",
      yearly: process.env.STRIPE_PRICE_TIER_MEDIUM_YEARLY ?? "",
    },
    large: {
      monthly: process.env.STRIPE_PRICE_TIER_LARGE_MONTHLY ?? "",
      yearly: process.env.STRIPE_PRICE_TIER_LARGE_YEARLY ?? "",
    },
    xlarge: {
      monthly: process.env.STRIPE_PRICE_TIER_XLARGE_MONTHLY ?? "",
      yearly: process.env.STRIPE_PRICE_TIER_XLARGE_YEARLY ?? "",
    },
  },

  twitchClientId: process.env.TWITCH_CLIENT_ID ?? "",
  twitchClientSecret: process.env.TWITCH_CLIENT_SECRET ?? "",
  youtubePollIntervalSeconds: int(process.env.YOUTUBE_POLL_INTERVAL_SECONDS, 120),
  twitchPollIntervalSeconds: int(process.env.TWITCH_POLL_INTERVAL_SECONDS, 90),
  tiktokPollIntervalSeconds: int(process.env.TIKTOK_POLL_INTERVAL_SECONDS, 180),

  openaiApiKey: process.env.OPENAI_API_KEY ?? "",

  supabaseUrl: process.env.SUPABASE_URL ?? "",
  supabaseSecretKey: process.env.SUPABASE_SECRET_KEY ?? "",
  supabasePublishableKey: process.env.SUPABASE_PUBLISHABLE_KEY ?? "",
  supabaseJwksUrl: process.env.SUPABASE_JWKS_URL ?? "",
  supabaseBackupBucket: process.env.SUPABASE_BACKUP_BUCKET ?? "saphhilight-backups",
  backupCron: process.env.BACKUP_CRON ?? "0 3 * * *",
  backupRetentionDays: int(process.env.BACKUP_RETENTION_DAYS, 14),
};

const INSECURE_DEFAULT_SECRET = "insecure-dev-secret-change-me";

/**
 * SESSION_SECRET/ENCRYPTION_KEY back session-cookie signing, CSRF tokens, and AES-256-GCM
 * encryption of stored OAuth/bot tokens and Supabase backups. A well-known default value there
 * would let anyone who obtains the DB file decrypt every stored credential and forge session
 * cookies, so both processes refuse to start without a real secret configured - no silent fallback.
 */
function assertSecrets(): void {
  if (!env.sessionSecret || env.sessionSecret === INSECURE_DEFAULT_SECRET) {
    throw new Error(
      "SESSION_SECRET is not set (or is left at the insecure placeholder). Generate one with `openssl rand -hex 32` and set it in .env.",
    );
  }
  if (!process.env.ENCRYPTION_KEY) {
    throw new Error(
      "ENCRYPTION_KEY is not set. Generate one with `openssl rand -hex 32` and set it in .env - it encrypts stored OAuth/bot tokens and backups.",
    );
  }
}

export function assertBotEnv(): void {
  if (!env.discordToken) {
    throw new Error("DISCORD_TOKEN is not set. Copy .env.example to .env and fill it in.");
  }
  if (!env.clientId) {
    throw new Error("DISCORD_CLIENT_ID is not set. Copy .env.example to .env and fill it in.");
  }
  assertSecrets();
}

export function assertDashboardEnv(): void {
  if (!env.clientId || !env.clientSecret) {
    throw new Error(
      "DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET are not set - the dashboard needs them for OAuth2 login.",
    );
  }
  assertSecrets();
}
