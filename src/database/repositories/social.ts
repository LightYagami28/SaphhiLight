import { db } from "@database/db";
import { SocialPlatform } from "@shared/constants";

export interface SocialSubscription {
  id: number;
  guildId: string;
  platform: SocialPlatform;
  externalId: string;
  displayName: string | null;
  channelId: string;
  webhookUrl: string | null;
  messageTemplate: string | null;
  pingRoleId: string | null;
  autoPublish: boolean;
  deleteWhenOffline: boolean;
  lastSeenId: string | null;
  liveMessageId: string | null;
  isLive: boolean;
}

interface SocialSubscriptionRow {
  id: number;
  guild_id: string;
  platform: SocialPlatform;
  external_id: string;
  display_name: string | null;
  channel_id: string;
  webhook_url: string | null;
  message_template: string | null;
  ping_role_id: string | null;
  auto_publish: number;
  delete_when_offline: number;
  last_seen_id: string | null;
  live_message_id: string | null;
  is_live: number;
}

function rowToSub(row: SocialSubscriptionRow): SocialSubscription {
  return {
    id: row.id,
    guildId: row.guild_id,
    platform: row.platform,
    externalId: row.external_id,
    displayName: row.display_name,
    channelId: row.channel_id,
    webhookUrl: row.webhook_url,
    messageTemplate: row.message_template,
    pingRoleId: row.ping_role_id,
    autoPublish: !!row.auto_publish,
    deleteWhenOffline: !!row.delete_when_offline,
    lastSeenId: row.last_seen_id,
    liveMessageId: row.live_message_id,
    isLive: !!row.is_live,
  };
}

export function listSubscriptions(guildId: string, platform?: SocialPlatform): SocialSubscription[] {
  const rows = platform
    ? db.prepare<unknown[], SocialSubscriptionRow>("SELECT * FROM social_subscriptions WHERE guild_id = ? AND platform = ?").all(guildId, platform)
    : db.prepare<unknown[], SocialSubscriptionRow>("SELECT * FROM social_subscriptions WHERE guild_id = ?").all(guildId);
  return rows.map(rowToSub);
}

export function listAllSubscriptions(platform: SocialPlatform): SocialSubscription[] {
  return db
    .prepare<unknown[], SocialSubscriptionRow>("SELECT * FROM social_subscriptions WHERE platform = ?")
    .all(platform)
    .map(rowToSub);
}

export function addSubscription(input: Omit<SocialSubscription, "id" | "lastSeenId" | "liveMessageId" | "isLive">): SocialSubscription {
  const info = db
    .prepare(
      `INSERT INTO social_subscriptions (guild_id, platform, external_id, display_name, channel_id, webhook_url, message_template, ping_role_id, auto_publish, delete_when_offline)
       VALUES (@guildId, @platform, @externalId, @displayName, @channelId, @webhookUrl, @messageTemplate, @pingRoleId, @autoPublish, @deleteWhenOffline)`,
    )
    .run({
      guildId: input.guildId,
      platform: input.platform,
      externalId: input.externalId,
      displayName: input.displayName,
      channelId: input.channelId,
      webhookUrl: input.webhookUrl,
      messageTemplate: input.messageTemplate,
      pingRoleId: input.pingRoleId,
      autoPublish: input.autoPublish ? 1 : 0,
      deleteWhenOffline: input.deleteWhenOffline ? 1 : 0,
    });
  return rowToSub(
    db.prepare<unknown[], SocialSubscriptionRow>("SELECT * FROM social_subscriptions WHERE id = ?").get(Number(info.lastInsertRowid))!,
  );
}

export function removeSubscription(guildId: string, id: number): boolean {
  const info = db.prepare("DELETE FROM social_subscriptions WHERE guild_id = ? AND id = ?").run(guildId, id);
  return info.changes > 0;
}

export function updateSubscriptionState(
  id: number,
  patch: Partial<Pick<SocialSubscription, "lastSeenId" | "liveMessageId" | "isLive">>,
): void {
  const current = db
    .prepare<unknown[], SocialSubscriptionRow>("SELECT * FROM social_subscriptions WHERE id = ?")
    .get(id);
  if (!current) return;
  db.prepare(
    "UPDATE social_subscriptions SET last_seen_id=@lastSeenId, live_message_id=@liveMessageId, is_live=@isLive WHERE id=@id",
  ).run({
    id,
    lastSeenId: patch.lastSeenId ?? current.last_seen_id,
    liveMessageId: patch.liveMessageId ?? current.live_message_id,
    isLive: (patch.isLive ?? !!current.is_live) ? 1 : 0,
  });
}
