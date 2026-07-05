import { PermissionFlagsBits } from "discord.js";
import { SimpleCommand } from "@bot/structures/command";
import { banMember } from "@bot/modules/moderation/caseManager";
import { parseDuration, formatDurationMs } from "@shared/time";
import { successEmbed, errorEmbed } from "@bot/utils/embeds";

const command: SimpleCommand = {
  kind: "simple",
  name: "ban",
  description: "Ban a member from the server.",
  category: "moderation",
  requiredPermissions: [PermissionFlagsBits.BanMembers],
  args: [
    { name: "user", description: "Member/user to ban", type: "user", required: true },
    { name: "duration", description: "Optional duration for a temporary ban, e.g. 7d", type: "string" },
    { name: "reason", description: "Reason for the ban", type: "string-rest" },
  ],
  async execute(ctx) {
    const user = ctx.getUser("user");
    if (!user) return void ctx.reply({ embeds: [errorEmbed("You must specify a user.")] });
    const reason = ctx.getString("reason") ?? undefined;
    const durationInput = ctx.getString("duration");
    const durationMs = durationInput ? parseDuration(durationInput) ?? undefined : undefined;

    const result = await banMember(ctx.guild, user, ctx.user, reason, durationMs);
    if (!result.ok) return void ctx.reply({ embeds: [errorEmbed(result.error!)] });
    const suffix = durationMs ? ` for **${formatDurationMs(durationMs)}**` : "";
    await ctx.reply({ embeds: [successEmbed(`Banned ${user}${suffix} — case **#${result.case!.caseNumber}**.`)] });
  },
};

export default command;
