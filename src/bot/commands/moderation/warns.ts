import { SimpleCommand } from "@bot/structures/command";
import { listCases } from "@database/repositories/moderation";
import { infoEmbed, errorEmbed } from "@bot/utils/embeds";
import { isServerManager } from "@bot/utils/permissions";

const command: SimpleCommand = {
  kind: "simple",
  name: "warns",
  description: "List warnings for a member.",
  category: "moderation",
  args: [{ name: "user", description: "Member to check (defaults to you)", type: "user" }],
  async execute(ctx) {
    const user = ctx.getUser("user") ?? ctx.user;
    if (user.id !== ctx.user.id && !isServerManager(ctx.member)) {
      return void ctx.reply({ embeds: [errorEmbed("You can only check your own warnings.")] });
    }
    const cases = listCases(ctx.guild.id, { userId: user.id, type: "warn" }, 25);
    if (!cases.length) return void ctx.reply({ embeds: [infoEmbed(`${user} has no warnings.`)] });
    const lines = cases.map((c) => `**#${c.caseNumber}** ${c.active ? "" : "*(revoked)* "}- ${c.reason ?? "No reason"} (<t:${Math.floor(new Date(c.createdAt).getTime() / 1000)}:R>)`);
    await ctx.reply({ embeds: [infoEmbed(`**Warnings for ${user}:**\n${lines.join("\n")}`)] });
  },
};

export default command;
