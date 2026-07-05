import { GuildMember } from "discord.js";
import { getJoinGuardConfig } from "@database/repositories/automod";
import { logModuleEvent } from "@bot/modules/logging/logger";

const GENERATED_NAME_RE = /^[a-z]+\d{4,}$/i; // e.g. "user1234567" default Discord-generated usernames

/** Returns true if the member was actioned (kicked/banned) by Join Guard and the caller should stop further processing (join roles, welcome messages, etc). */
export async function runJoinGuard(member: GuildMember): Promise<boolean> {
  const config = getJoinGuardConfig(member.guild.id);
  if (!config.enabled) return false;

  const reasons: string[] = [];
  const accountAgeHours = (Date.now() - member.user.createdTimestamp) / 3_600_000;
  if (accountAgeHours < config.minAccountAgeHours) reasons.push(`account age ${accountAgeHours.toFixed(1)}h < ${config.minAccountAgeHours}h`);
  if (config.blockDefaultAvatar && !member.user.avatar) reasons.push("default avatar");
  if (config.blockGeneratedName && GENERATED_NAME_RE.test(member.user.username)) reasons.push("generated-looking username");
  if (config.blockUnverifiedBots && member.user.bot && !member.user.flags?.has("VerifiedBot")) reasons.push("unverified bot");
  for (const pattern of config.flaggedNamePatterns) {
    try {
      if (new RegExp(pattern, "i").test(member.user.username)) reasons.push(`username matches flagged pattern \`${pattern}\``);
    } catch {
      /* invalid pattern from dashboard input, ignore */
    }
  }

  if (reasons.length === 0) return false;

  const description = `🛡️ Join Guard flagged <@${member.id}> (\`${member.user.tag}\`): ${reasons.join(", ")}. Action: **${config.action}**.`;
  if (config.logChannelId) {
    const channel = await member.guild.channels.fetch(config.logChannelId).catch(() => null);
    if (channel?.isTextBased()) await channel.send(description).catch(() => null);
  } else {
    await logModuleEvent(member.guild, "member_join", description);
  }

  switch (config.action) {
    case "kick":
      if (member.kickable) await member.kick("Join Guard").catch(() => null);
      return true;
    case "ban":
      if (member.bannable) await member.ban({ reason: "Join Guard" }).catch(() => null);
      return true;
    case "log_only":
    case "quarantine_role":
    default:
      return false;
  }
}
