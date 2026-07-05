import { ChannelType, PermissionFlagsBits } from "discord.js";
import { SimpleCommand } from "@bot/structures/command";
import { successEmbed } from "@bot/utils/embeds";

const command: SimpleCommand = {
  kind: "simple",
  name: "lockall",
  description: "Lock every text channel in the server.",
  category: "moderation",
  requiredPermissions: [PermissionFlagsBits.ManageChannels, PermissionFlagsBits.Administrator],
  async execute(ctx) {
    const channels = ctx.guild.channels.cache.filter((c) => c.type === ChannelType.GuildText);
    for (const channel of channels.values()) {
      await channel.permissionOverwrites.edit(ctx.guild.roles.everyone, { SendMessages: false }).catch(() => null);
    }
    await ctx.reply({ embeds: [successEmbed(`🔒 Locked ${channels.size} text channel(s).`)] });
  },
};

export default command;
