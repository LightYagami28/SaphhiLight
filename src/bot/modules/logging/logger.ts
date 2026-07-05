import { EmbedBuilder, Guild } from "discord.js";
import { getLoggingConfig } from "@database/repositories/logging";
import { LogCategory } from "@shared/constants";
import { COLORS } from "@bot/utils/embeds";

export async function logModuleEvent(
  guild: Guild,
  category: LogCategory,
  description: string,
  extra?: { title?: string; color?: number; fields?: { name: string; value: string; inline?: boolean }[] },
): Promise<void> {
  const config = getLoggingConfig(guild.id);
  const entry = config[category];
  if (!entry?.enabled || !entry.channelId) return;

  const channel = await guild.channels.fetch(entry.channelId).catch(() => null);
  if (!channel?.isTextBased()) return;

  const embed = new EmbedBuilder()
    .setColor(extra?.color ?? COLORS.info)
    .setDescription(description)
    .setTimestamp(new Date());
  if (extra?.title) embed.setTitle(extra.title);
  if (extra?.fields) embed.addFields(extra.fields);

  await channel.send({ embeds: [embed] }).catch(() => null);
}
