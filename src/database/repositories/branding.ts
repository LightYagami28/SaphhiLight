import { db } from "@database/db";
import { BrandingTierDefinition } from "@shared/constants";

export interface BrandingConfig {
  guildId: string;
  tier: BrandingTierDefinition["key"] | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  status: "inactive" | "active" | "past_due" | "canceled";
  botUsername: string | null;
  botAvatarUrl: string | null;
  botStatusText: string | null;
  botActivityType: string | null;
  disableLoggingWebhooks: boolean;
  globalUserTracking: boolean;
  assignedTokenRef: string | null;
  currentPeriodEnd: string | null;
}

interface BrandingRow {
  guild_id: string;
  tier: BrandingConfig["tier"];
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  status: BrandingConfig["status"];
  bot_username: string | null;
  bot_avatar_url: string | null;
  bot_status_text: string | null;
  bot_activity_type: string | null;
  disable_logging_webhooks: number;
  global_user_tracking: number;
  assigned_token_ref: string | null;
  current_period_end: string | null;
}

function rowToBranding(row: BrandingRow): BrandingConfig {
  return {
    guildId: row.guild_id,
    tier: row.tier,
    stripeCustomerId: row.stripe_customer_id,
    stripeSubscriptionId: row.stripe_subscription_id,
    status: row.status,
    botUsername: row.bot_username,
    botAvatarUrl: row.bot_avatar_url,
    botStatusText: row.bot_status_text,
    botActivityType: row.bot_activity_type,
    disableLoggingWebhooks: !!row.disable_logging_webhooks,
    globalUserTracking: !!row.global_user_tracking,
    assignedTokenRef: row.assigned_token_ref,
    currentPeriodEnd: row.current_period_end,
  };
}

export function getBrandingConfig(guildId: string): BrandingConfig {
  const row = db.prepare<unknown[], BrandingRow>("SELECT * FROM branding_config WHERE guild_id = ?").get(guildId);
  if (row) return rowToBranding(row);
  db.prepare("INSERT INTO branding_config (guild_id) VALUES (?)").run(guildId);
  return getBrandingConfig(guildId);
}

export function updateBrandingConfig(guildId: string, patch: Partial<Omit<BrandingConfig, "guildId">>): BrandingConfig {
  const current = getBrandingConfig(guildId);
  const merged = { ...current, ...patch };
  db.prepare(
    `UPDATE branding_config SET tier=@tier, stripe_customer_id=@stripeCustomerId, stripe_subscription_id=@stripeSubscriptionId,
     status=@status, bot_username=@botUsername, bot_avatar_url=@botAvatarUrl, bot_status_text=@botStatusText,
     bot_activity_type=@botActivityType, disable_logging_webhooks=@disableLoggingWebhooks,
     global_user_tracking=@globalUserTracking, assigned_token_ref=@assignedTokenRef, current_period_end=@currentPeriodEnd
     WHERE guild_id=@guildId`,
  ).run({
    guildId,
    tier: merged.tier,
    stripeCustomerId: merged.stripeCustomerId,
    stripeSubscriptionId: merged.stripeSubscriptionId,
    status: merged.status,
    botUsername: merged.botUsername,
    botAvatarUrl: merged.botAvatarUrl,
    botStatusText: merged.botStatusText,
    botActivityType: merged.botActivityType,
    disableLoggingWebhooks: merged.disableLoggingWebhooks ? 1 : 0,
    globalUserTracking: merged.globalUserTracking ? 1 : 0,
    assignedTokenRef: merged.assignedTokenRef,
    currentPeriodEnd: merged.currentPeriodEnd,
  });
  return merged;
}

export function findGuildByStripeCustomer(stripeCustomerId: string): BrandingConfig | null {
  const row = db
    .prepare<unknown[], BrandingRow>("SELECT * FROM branding_config WHERE stripe_customer_id = ?")
    .get(stripeCustomerId);
  return row ? rowToBranding(row) : null;
}

export function listActiveBrandedGuilds(): BrandingConfig[] {
  return db
    .prepare<unknown[], BrandingRow>("SELECT * FROM branding_config WHERE status = 'active'")
    .all()
    .map(rowToBranding);
}
