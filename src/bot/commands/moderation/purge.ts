import { PermissionFlagsBits, TextChannel } from "discord.js";
import { SimpleCommand } from "@bot/structures/command";
import { successEmbed, errorEmbed } from "@bot/utils/embeds";

const command: SimpleCommand = {
  kind: "simple",
  name: "purge",
  description: "Bulk delete recent messages in this channel.",
  category: "moderation",
  requiredPermissions: [PermissionFlagsBits.ManageMessages],
  args: [
    { name: "amount", description: "Number of messages to delete (1-100)", type: "integer", required: true, minValue: 1, maxValue: 100 },
    { name: "user", description: "Only delete messages from this user", type: "user" },
  ],
  async execute(ctx) {
    const amount = ctx.getInteger("amount")!;
    const user = ctx.getUser("user");
    const channel = ctx.channel as TextChannel;

    const messages = await channel.messages.fetch({ limit: 100 });
    const targeted = (user ? messages.filter((m) => m.author.id === user.id) : messages).first(amount);
    if (!targeted.length) return void ctx.reply({ embeds: [errorEmbed("No matching messages found.")] });

    const deleted = await channel.bulkDelete(targeted, true).catch(() => null);
    await ctx.reply({ embeds: [successEmbed(`Deleted ${deleted?.size ?? 0} message(s).`)] });
  },
};

export default command;
