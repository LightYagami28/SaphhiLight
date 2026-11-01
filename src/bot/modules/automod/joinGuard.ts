import { GuildMember } from "discord.js";
import { getJoinGuardConfig } from "@database/repositories/automod";
import { logModuleEvent } from "@bot/modules/logging/logger";

const GENERATED_NAME_RE = /^[a-z]+\d{4,}$/i; // e.g. "user1234567" default Discord-generated usernames

type JoinGuardConfig = ReturnType<typeof getJoinGuardConfig>;

function matchesPattern(pattern: string, username: string): boolean {
  try {
    return new RegExp(pattern, "i").test(username);
  } catch {
    return false; // invalid pattern from dashboard input
  }
}

function flagReasons(member: GuildMember, config: JoinGuardConfig): string[] {
  const user = member.user;
  const accountAgeHours = (Date.now() - user.createdTimestamp) / 3_600_000;
  const checks: [boolean, string][] = [
    [accountAgeHours < config.minAccountAgeHours, `account age ${accountAgeHours.toFixed(1)}h < ${config.minAccountAgeHours}h`],
    [config.blockDefaultAvatar && !user.avatar, "default avatar"],
    [config.blockGeneratedName && GENERATED_NAME_RE.test(user.username), "generated-looking username"],
    [config.blockUnverifiedBots && user.bot && !user.flags?.has("VerifiedBot"), "unverified bot"],
  ];
  const reasons = checks.filter(([flagged]) => flagged).map(([, reason]) => reason);
  const patterns = config.flaggedNamePatterns.filter((pattern) => matchesPattern(pattern, user.username));
  return [...reasons, ...patterns.map((pattern) => `username matches flagged pattern \`${pattern}\``)];
}

async function reportFlag(member: GuildMember, config: JoinGuardConfig, description: string): Promise<void> {
  if (!config.logChannelId) {
    await logModuleEvent(member.guild, "member_join", description);
    return;
  }
  const channel = await member.guild.channels.fetch(config.logChannelId).catch(() => null);
  if (channel?.isTextBased()) await channel.send(description).catch(() => null);
}

/** Returns true if the member was actioned (kicked/banned) by Join Guard and the caller should stop further processing (join roles, welcome messages, etc). */
export async function runJoinGuard(member: GuildMember): Promise<boolean> {
  const config = getJoinGuardConfig(member.guild.id);
  if (!config.enabled) return false;

  const reasons = flagReasons(member, config);
  if (reasons.length === 0) return false;

  await reportFlag(member, config, `🛡️ Join Guard flagged <@${member.id}> (\`${member.user.tag}\`): ${reasons.join(", ")}. Action: **${config.action}**.`);

  if (config.action === "kick") {
    if (member.kickable) await member.kick("Join Guard").catch(() => null);
    return true;
  }
  if (config.action === "ban") {
    if (member.bannable) await member.ban({ reason: "Join Guard" }).catch(() => null);
    return true;
  }
  return false;
}
