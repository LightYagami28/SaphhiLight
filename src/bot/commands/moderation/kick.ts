import { PermissionFlagsBits } from "discord.js";
import { SimpleCommand } from "@bot/structures/command";
import { kickMember } from "@bot/modules/moderation/caseManager";
import { successEmbed, errorEmbed } from "@bot/utils/embeds";

const command: SimpleCommand = {
  kind: "simple",
  name: "kick",
  description: "Kick a member from the server.",
  category: "moderation",
  requiredPermissions: [PermissionFlagsBits.KickMembers],
  args: [
    { name: "user", description: "Member to kick", type: "user", required: true },
    { name: "reason", description: "Reason for the kick", type: "string-rest" },
  ],
  async execute(ctx) {
    const user = ctx.getUser("user");
    if (!user) return void ctx.reply({ embeds: [errorEmbed("You must specify a user.")] });
    const reason = ctx.getString("reason") ?? undefined;
    const result = await kickMember(ctx.guild, user, ctx.user, reason);
    if (!result.ok) return void ctx.reply({ embeds: [errorEmbed(result.error!)] });
    await ctx.reply({ embeds: [successEmbed(`Kicked ${user} — case **#${result.case!.caseNumber}**.`)] });
  },
};

export default command;
