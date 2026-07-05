import { PermissionFlagsBits } from "discord.js";
import { SimpleCommand } from "@bot/structures/command";
import { warnMember } from "@bot/modules/moderation/caseManager";
import { successEmbed, errorEmbed } from "@bot/utils/embeds";

const command: SimpleCommand = {
  kind: "simple",
  name: "warn",
  description: "Warn a member and log a case.",
  category: "moderation",
  requiredPermissions: [PermissionFlagsBits.ModerateMembers],
  args: [
    { name: "user", description: "Member to warn", type: "user", required: true },
    { name: "reason", description: "Reason for the warning", type: "string-rest" },
  ],
  async execute(ctx) {
    const user = ctx.getUser("user");
    if (!user) return void ctx.reply({ embeds: [errorEmbed("You must specify a user.")] });
    const reason = ctx.getString("reason") ?? undefined;

    const result = await warnMember(ctx.guild, user, ctx.user, reason);
    if (!result.ok) return void ctx.reply({ embeds: [errorEmbed(result.error!)] });
    await ctx.reply({ embeds: [successEmbed(`Warned ${user} — case **#${result.case!.caseNumber}**.`)] });
  },
};

export default command;
