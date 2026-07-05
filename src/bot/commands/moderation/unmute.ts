import { PermissionFlagsBits } from "discord.js";
import { SimpleCommand } from "@bot/structures/command";
import { unmuteMember } from "@bot/modules/moderation/caseManager";
import { successEmbed, errorEmbed } from "@bot/utils/embeds";

const command: SimpleCommand = {
  kind: "simple",
  name: "unmute",
  description: "Remove an active timeout from a member.",
  category: "moderation",
  requiredPermissions: [PermissionFlagsBits.ModerateMembers],
  args: [
    { name: "user", description: "Member to unmute", type: "user", required: true },
    { name: "reason", description: "Reason for the unmute", type: "string-rest" },
  ],
  async execute(ctx) {
    const user = ctx.getUser("user");
    if (!user) return void ctx.reply({ embeds: [errorEmbed("You must specify a user.")] });
    const reason = ctx.getString("reason") ?? undefined;
    const result = await unmuteMember(ctx.guild, user, ctx.user, reason);
    if (!result.ok) return void ctx.reply({ embeds: [errorEmbed(result.error!)] });
    await ctx.reply({ embeds: [successEmbed(`Unmuted ${user}.`)] });
  },
};

export default command;
