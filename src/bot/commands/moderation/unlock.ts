import { PermissionFlagsBits } from "discord.js";
import { SimpleCommand } from "@bot/structures/command";
import { successEmbed, errorEmbed } from "@bot/utils/embeds";

const command: SimpleCommand = {
  kind: "simple",
  name: "unlock",
  description: "Unlock a previously locked text channel.",
  category: "moderation",
  requiredPermissions: [PermissionFlagsBits.ManageChannels],
  args: [{ name: "channel", description: "Channel to unlock (defaults to current)", type: "channel" }],
  async execute(ctx) {
    const channel = ctx.getChannel("channel") ?? ctx.channel;
    if (!("permissionOverwrites" in channel)) return void ctx.reply({ embeds: [errorEmbed("That channel type cannot be unlocked.")] });
    await channel.permissionOverwrites.edit(ctx.guild.roles.everyone, { SendMessages: null });
    await ctx.reply({ embeds: [successEmbed(`🔓 Unlocked ${channel}.`)] });
  },
};

export default command;
