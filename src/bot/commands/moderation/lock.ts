import { PermissionFlagsBits } from "discord.js";
import { SimpleCommand } from "@bot/structures/command";
import { successEmbed, errorEmbed } from "@bot/utils/embeds";

const command: SimpleCommand = {
  kind: "simple",
  name: "lock",
  description: "Lock a text channel, preventing @everyone from sending messages.",
  category: "moderation",
  requiredPermissions: [PermissionFlagsBits.ManageChannels],
  args: [{ name: "channel", description: "Channel to lock (defaults to current)", type: "channel" }],
  async execute(ctx) {
    const channel = ctx.getChannel("channel") ?? ctx.channel;
    if (!("permissionOverwrites" in channel)) return void ctx.reply({ embeds: [errorEmbed("That channel type cannot be locked.")] });
    await channel.permissionOverwrites.edit(ctx.guild.roles.everyone, { SendMessages: false });
    await ctx.reply({ embeds: [successEmbed(`🔒 Locked ${channel}.`)] });
  },
};

export default command;
