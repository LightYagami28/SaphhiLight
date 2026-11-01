import { request } from "undici";
import { ChannelType, EmbedBuilder, TextChannel, WebhookClient } from "discord.js";
import { BotClient } from "@bot/structures/botClient";
import { listAllSubscriptions, updateSubscriptionState, SocialSubscription } from "@database/repositories/social";
import { applyVariables } from "@shared/variables";
import { isSameGuild, parseDiscordWebhookUrl } from "@shared/guildSafety";
import { env } from "@shared/env";
import { inSequence } from "@shared/async";
import { fetchLatestYoutubeVideos } from "./youtube";
import { fetchTwitchStreamStatus, TwitchStreamInfo } from "./twitch";
import { fetchLatestTikTokVideos } from "./tiktok";

function findClient(clients: readonly BotClient[], guildId: string): BotClient | undefined {
  return clients.find((c) => c.guilds.cache.has(guildId) && c.ownsGuild(guildId));
}

async function deliver(
  clients: readonly BotClient[],
  sub: SocialSubscription,
  content: string,
  embed?: EmbedBuilder,
): Promise<string | null> {
  const payload = { content: sub.pingRoleId ? `<@&${sub.pingRoleId}> ${content}` : content, embeds: embed ? [embed] : [] };
  if (sub.webhookUrl) {
    const parts = parseDiscordWebhookUrl(sub.webhookUrl);
    if (!parts) return null;
    try {
      const res = await request(`https://discord.com/api/v10/webhooks/${parts.id}/${parts.token}`, { headersTimeout: 10_000 });
      const data = (await res.body.json().catch(() => null)) as { guild_id?: string | null } | null;
      if (res.statusCode !== 200 || !isSameGuild(data?.guild_id, sub.guildId)) return null;
      const webhook = new WebhookClient({ url: sub.webhookUrl });
      const msg = await webhook.send(payload);
      return msg?.id ?? null;
    } catch {
      return null;
    }
  }
  const client = findClient(clients, sub.guildId);
  if (!client) return null;
  const channel = await client.channels.fetch(sub.channelId).catch(() => null);
  if (!channel?.isTextBased() || !isSameGuild("guildId" in channel ? channel.guildId : null, sub.guildId)) return null;
  const msg = await (channel as TextChannel).send(payload).catch(() => null);
  if (sub.autoPublish && msg && channel.type === ChannelType.GuildAnnouncement) {
    await msg.crosspost().catch(() => null);
  }
  return msg?.id ?? null;
}

async function pollYoutubeSub(clients: readonly BotClient[], sub: SocialSubscription): Promise<void> {
  const videos = await fetchLatestYoutubeVideos(sub.externalId).catch(() => []);
  if (!videos.length) return;
  const latest = videos[0];
  if (sub.lastSeenId === latest.videoId) return;

  if (sub.lastSeenId) {
    const template = sub.messageTemplate ?? "📺 ${channel} just uploaded: **${title}**\n${link}";
    const content = applyVariables(template, {
      pingRoles: sub.pingRoleId ? [sub.pingRoleId] : [],
      extra: { channel: sub.displayName ?? latest.channelTitle, title: latest.title, link: latest.link },
    });
    await deliver(clients, sub, content);
  }
  updateSubscriptionState(sub.id, { lastSeenId: latest.videoId });
}

async function announceTwitchLive(clients: readonly BotClient[], sub: SocialSubscription, status: TwitchStreamInfo): Promise<void> {
  const template = sub.messageTemplate ?? "🔴 **${channel}** is now live on Twitch: **${title}**\nhttps://twitch.tv/${channel}";
  const content = applyVariables(template, {
    pingRoles: sub.pingRoleId ? [sub.pingRoleId] : [],
    extra: { channel: sub.displayName ?? sub.externalId, title: status.title ?? "" },
  });
  const embed = new EmbedBuilder()
    .setColor(0x9146ff)
    .setTitle(status.title ?? "Live on Twitch")
    .setURL(`https://twitch.tv/${sub.externalId}`)
    .setImage(status.thumbnailUrl ?? null)
    .addFields({ name: "Game", value: status.gameName || "N/A", inline: true });
  const messageId = await deliver(clients, sub, content, embed);
  updateSubscriptionState(sub.id, { isLive: true, liveMessageId: messageId ?? undefined });
}

async function clearTwitchLive(clients: readonly BotClient[], sub: SocialSubscription): Promise<void> {
  if (sub.deleteWhenOffline && sub.liveMessageId) {
    const client = findClient(clients, sub.guildId);
    const channel = client ? await client.channels.fetch(sub.channelId).catch(() => null) : null;
    if (channel?.isTextBased() && isSameGuild("guildId" in channel ? channel.guildId : null, sub.guildId)) {
      await channel.messages.delete(sub.liveMessageId).catch(() => null);
    }
  }
  updateSubscriptionState(sub.id, { isLive: false, liveMessageId: null });
}

async function pollTwitchSub(clients: readonly BotClient[], sub: SocialSubscription): Promise<void> {
  const status = await fetchTwitchStreamStatus(sub.externalId).catch((): TwitchStreamInfo => ({ isLive: false }));
  if (status.isLive && !sub.isLive) await announceTwitchLive(clients, sub, status);
  else if (!status.isLive && sub.isLive) await clearTwitchLive(clients, sub);
}

async function pollTikTokSub(clients: readonly BotClient[], sub: SocialSubscription): Promise<void> {
  const videos = await fetchLatestTikTokVideos(sub.externalId);
  if (!videos.length) return;
  const latest = videos[0];
  if (sub.lastSeenId === latest.videoId) return;

  if (sub.lastSeenId) {
    const template = sub.messageTemplate ?? "🎵 **${channel}** posted a new TikTok!\n${link}";
    const content = applyVariables(template, {
      pingRoles: sub.pingRoleId ? [sub.pingRoleId] : [],
      extra: { channel: sub.displayName ?? sub.externalId, link: latest.link },
    });
    await deliver(clients, sub, content);
  }
  updateSubscriptionState(sub.id, { lastSeenId: latest.videoId });
}

const pollYoutube = (clients: readonly BotClient[]) => inSequence(listAllSubscriptions("youtube"), (sub) => pollYoutubeSub(clients, sub));
const pollTwitch = (clients: readonly BotClient[]) => inSequence(listAllSubscriptions("twitch"), (sub) => pollTwitchSub(clients, sub));
const pollTikTok = (clients: readonly BotClient[]) => inSequence(listAllSubscriptions("tiktok"), (sub) => pollTikTokSub(clients, sub));

export function startSocialScheduler(getClients: () => readonly BotClient[]): void {
  setInterval(() => pollYoutube(getClients()).catch((e) => console.error("[social:youtube]", e)), env.youtubePollIntervalSeconds * 1000);
  setInterval(() => pollTwitch(getClients()).catch((e) => console.error("[social:twitch]", e)), env.twitchPollIntervalSeconds * 1000);
  setInterval(() => pollTikTok(getClients()).catch((e) => console.error("[social:tiktok]", e)), env.tiktokPollIntervalSeconds * 1000);
}
