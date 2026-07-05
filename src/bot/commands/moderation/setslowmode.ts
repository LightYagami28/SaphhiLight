import { PermissionFlagsBits, TextChannel } from "discord.js";
import { SimpleCommand } from "@bot/structures/command";
import { successEmbed } from "@bot/utils/embeds";

const command: SimpleCommand = {
  kind: "simple",
  name: "setslowmode",
  description: "Set slowmode (rate limit) for this or another channel.",
  category: "moderation",
  requiredPermissions: [PermissionFlagsBits.ManageChannels],
  args: [
    { name: "seconds", description: "Seconds between messages (0 to disable, max 21600)", type: "integer", required: true, minValue: 0, maxValue: 21600 },
    { name: "channel", description: "Channel to update (defaults to current)", type: "channel" },
  ],
  async execute(ctx) {
    const seconds = ctx.getInteger("seconds")!;
    const channel = (ctx.getChannel("channel") ?? ctx.channel) as TextChannel;
    await channel.setRateLimitPerUser(seconds);
    await ctx.reply({ embeds: [successEmbed(`Slowmode for ${channel} set to ${seconds}s.`)] });
  },
};

export default command;
