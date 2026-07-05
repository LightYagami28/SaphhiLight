import { EmbedBuilder } from "discord.js";
import { SimpleCommand } from "@bot/structures/command";
import { listCases } from "@database/repositories/moderation";
import { COLORS } from "@bot/utils/embeds";

const command: SimpleCommand = {
  kind: "simple",
  name: "userinfo",
  description: "Show information about a member.",
  category: "utility",
  args: [{ name: "user", description: "Member to inspect (defaults to you)", type: "user" }],
  async execute(ctx) {
    const user = ctx.getUser("user") ?? ctx.user;
    const member = await ctx.guild.members.fetch(user.id).catch(() => null);
    const caseCount = listCases(ctx.guild.id, { userId: user.id }, 1000).length;

    const embed = new EmbedBuilder()
      .setColor(COLORS.info)
      .setThumbnail(user.displayAvatarURL())
      .setTitle(user.tag)
      .addFields(
        { name: "ID", value: user.id, inline: true },
        { name: "Account Created", value: `<t:${Math.floor(user.createdTimestamp / 1000)}:R>`, inline: true },
        { name: "Joined Server", value: member?.joinedTimestamp ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:R>` : "Unknown", inline: true },
        { name: "Roles", value: member ? member.roles.cache.filter((r) => r.id !== ctx.guild.id).map((r) => `${r}`).join(" ") || "None" : "N/A" },
        { name: "Moderation Cases", value: String(caseCount), inline: true },
      );
    await ctx.reply({ embeds: [embed] });
  },
};

export default command;
