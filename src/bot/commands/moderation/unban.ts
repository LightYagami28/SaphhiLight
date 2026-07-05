import { PermissionFlagsBits } from "discord.js";
import { SimpleCommand } from "@bot/structures/command";
import { unbanMember } from "@bot/modules/moderation/caseManager";
import { successEmbed, errorEmbed } from "@bot/utils/embeds";

const command: SimpleCommand = {
  kind: "simple",
  name: "unban",
  description: "Unban a user by ID.",
  category: "moderation",
  requiredPermissions: [PermissionFlagsBits.BanMembers],
  args: [
    { name: "userid", description: "User ID to unban", type: "string", required: true },
    { name: "reason", description: "Reason for the unban", type: "string-rest" },
  ],
  async execute(ctx) {
    const userId = ctx.getString("userid")!;
    const reason = ctx.getString("reason") ?? undefined;
    const result = await unbanMember(ctx.guild, userId.replace(/\D/g, ""), ctx.user, reason);
    if (!result.ok) return void ctx.reply({ embeds: [errorEmbed(result.error!)] });
    await ctx.reply({ embeds: [successEmbed(`Unbanned <@${userId}>.`)] });
  },
};

export default command;
