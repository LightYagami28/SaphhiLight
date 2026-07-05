import { PermissionFlagsBits } from "discord.js";
import { SimpleCommand } from "@bot/structures/command";
import { muteMember } from "@bot/modules/moderation/caseManager";
import { getModSettings } from "@database/repositories/moderation";
import { parseDuration, formatDurationMs } from "@shared/time";
import { successEmbed, errorEmbed } from "@bot/utils/embeds";

const command: SimpleCommand = {
  kind: "simple",
  name: "mute",
  description: "Timeout a member for a duration.",
  category: "moderation",
  requiredPermissions: [PermissionFlagsBits.ModerateMembers],
  args: [
    { name: "user", description: "Member to mute", type: "user", required: true },
    { name: "duration", description: "Duration, e.g. 10m, 2h, 1d (default from settings)", type: "string" },
    { name: "reason", description: "Reason for the mute", type: "string-rest" },
  ],
  async execute(ctx) {
    const user = ctx.getUser("user");
    if (!user) return void ctx.reply({ embeds: [errorEmbed("You must specify a user.")] });
    const reason = ctx.getString("reason") ?? undefined;
    const durationInput = ctx.getString("duration");
    const settings = getModSettings(ctx.guild.id);
    const durationMs = durationInput ? parseDuration(durationInput) : settings.defaultMuteDurationMs;

    if (!durationMs) return void ctx.reply({ embeds: [errorEmbed("Could not parse that duration.")] });

    const result = await muteMember(ctx.guild, user, ctx.user, durationMs, reason);
    if (!result.ok) return void ctx.reply({ embeds: [errorEmbed(result.error!)] });
    await ctx.reply({ embeds: [successEmbed(`Muted ${user} for **${formatDurationMs(durationMs)}** — case **#${result.case!.caseNumber}**.`)] });
  },
};

export default command;
