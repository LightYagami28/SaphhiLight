import { Guild, GuildMember, PermissionFlagsBits, User } from "discord.js";
import { PunishmentType } from "@shared/constants";
import * as ModRepo from "@database/repositories/moderation";
import { getLoggingConfig } from "@database/repositories/logging";
import { formatDurationMs } from "@shared/time";
import { moderationHierarchyDenial } from "@shared/guildSafety";
import { errorEmbed, infoEmbed, successEmbed } from "@bot/utils/embeds";
import { EmbedBuilder } from "discord.js";

export interface PunishResult {
  ok: boolean;
  error?: string;
  case?: ModRepo.Case;
}

async function dmUser(guild: Guild, user: User, embed: EmbedBuilder): Promise<void> {
  await user.send({ embeds: [embed] }).catch(() => null);
}

function punishmentEmbed(guild: Guild, type: PunishmentType, reason: string | undefined, caseNumber: number, durationMs?: number | null, showModerator?: boolean, moderatorTag?: string): EmbedBuilder {
  const verb: Record<PunishmentType, string> = { warn: "warned", mute: "muted", kick: "kicked from", ban: "banned from" };
  const lines = [`You have been **${verb[type]}** in **${guild.name}**.`, `**Reason:** ${reason ?? "No reason provided"}`, `**Case:** #${caseNumber}`];
  if (durationMs) lines.push(`**Duration:** ${formatDurationMs(durationMs)}`);
  if (showModerator && moderatorTag) lines.push(`**Moderator:** ${moderatorTag}`);
  return infoEmbed(lines.join("\n"));
}

async function enforceModeratorHierarchy(guild: Guild, target: GuildMember | null, moderator: User): Promise<string | null> {
  if (!target) return null;
  const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
  const actorMember = moderator.id === me?.id ? me : await guild.members.fetch(moderator.id).catch(() => null);
  if (!actorMember) return "You must be a member of this server to do that.";
  return moderationHierarchyDenial(
    {
      id: actorMember.id,
      isOwner: actorMember.id === guild.ownerId,
      highestRolePosition: actorMember.roles.highest.position,
      isBot: actorMember.id === me?.id,
    },
    {
      id: target.id,
      isOwner: target.id === guild.ownerId,
      highestRolePosition: target.roles.highest.position,
      isBot: false,
    },
  );
}

export async function warnMember(guild: Guild, target: User, moderator: User, reason?: string): Promise<PunishResult> {
  const member = await guild.members.fetch(target.id).catch(() => null);
  const hierarchy = await enforceModeratorHierarchy(guild, member, moderator);
  if (hierarchy) return { ok: false, error: hierarchy };
  if (member && ModRepo.isRoleImmune(guild.id, [...member.roles.cache.keys()], "warn")) {
    return { ok: false, error: "This member is immune to warnings." };
  }
  const settings = ModRepo.getModSettings(guild.id);
  if (settings.mandatoryReason && !reason) return { ok: false, error: "A reason is required for this punishment." };

  const created = ModRepo.createCase({ guildId: guild.id, type: "warn", userId: target.id, moderatorId: moderator.id, reason });
  if (settings.dmOnPunish) {
    await dmUser(guild, target, punishmentEmbed(guild, "warn", reason, created.caseNumber, null, settings.showModeratorInDm, moderator.tag));
  }
  return { ok: true, case: created };
}

export async function muteMember(guild: Guild, target: User, moderator: User, durationMs: number, reason?: string): Promise<PunishResult> {
  const member = await guild.members.fetch(target.id).catch(() => null);
  if (!member) return { ok: false, error: "That user is not a member of this server." };
  const hierarchy = await enforceModeratorHierarchy(guild, member, moderator);
  if (hierarchy) return { ok: false, error: hierarchy };
  if (ModRepo.isRoleImmune(guild.id, [...member.roles.cache.keys()], "mute")) {
    return { ok: false, error: "This member is immune to mutes." };
  }
  const settings = ModRepo.getModSettings(guild.id);
  if (settings.mandatoryReason && !reason) return { ok: false, error: "A reason is required for this punishment." };
  if (!member.moderatable) return { ok: false, error: "I do not have permission to timeout this member (role hierarchy)." };

  const cappedMs = Math.min(durationMs, 28 * 24 * 60 * 60 * 1000); // Discord timeout cap
  await member.timeout(cappedMs, reason ?? undefined);

  const expiresAt = new Date(Date.now() + durationMs);
  const created = ModRepo.createCase({ guildId: guild.id, type: "mute", userId: target.id, moderatorId: moderator.id, reason, durationMs, expiresAt });
  if (settings.dmOnPunish) {
    await dmUser(guild, target, punishmentEmbed(guild, "mute", reason, created.caseNumber, durationMs, settings.showModeratorInDm, moderator.tag));
  }
  return { ok: true, case: created };
}

export async function unmuteMember(guild: Guild, target: User, moderator: User, reason?: string): Promise<PunishResult> {
  const member = await guild.members.fetch(target.id).catch(() => null);
  const hierarchy = await enforceModeratorHierarchy(guild, member, moderator);
  if (hierarchy) return { ok: false, error: hierarchy };
  if (member?.isCommunicationDisabled()) {
    await member.timeout(null, reason ?? "Unmuted").catch(() => null);
  }
  const active = ModRepo.listCases(guild.id, { userId: target.id, type: "mute", activeOnly: true }, 1)[0];
  if (active) ModRepo.updateCase(guild.id, active.caseNumber, { active: false });
  const settings = ModRepo.getModSettings(guild.id);
  if (settings.dmOnUnpunish) {
    await dmUser(guild, target, successEmbed(`You have been unmuted in **${guild.name}**.${reason ? `\nReason: ${reason}` : ""}`));
  }
  return { ok: true, case: active };
}

export async function kickMember(guild: Guild, target: User, moderator: User, reason?: string): Promise<PunishResult> {
  const member = await guild.members.fetch(target.id).catch(() => null);
  if (!member) return { ok: false, error: "That user is not a member of this server." };
  const hierarchy = await enforceModeratorHierarchy(guild, member, moderator);
  if (hierarchy) return { ok: false, error: hierarchy };
  if (ModRepo.isRoleImmune(guild.id, [...member.roles.cache.keys()], "kick")) {
    return { ok: false, error: "This member is immune to kicks." };
  }
  if (!member.kickable) return { ok: false, error: "I do not have permission to kick this member (role hierarchy)." };

  const settings = ModRepo.getModSettings(guild.id);
  if (settings.mandatoryReason && !reason) return { ok: false, error: "A reason is required for this punishment." };

  if (settings.dmOnPunish) {
    const created = ModRepo.createCase({ guildId: guild.id, type: "kick", userId: target.id, moderatorId: moderator.id, reason });
    await dmUser(guild, target, punishmentEmbed(guild, "kick", reason, created.caseNumber, null, settings.showModeratorInDm, moderator.tag));
    await member.kick(reason ?? undefined);
    return { ok: true, case: created };
  }
  await member.kick(reason ?? undefined);
  const created = ModRepo.createCase({ guildId: guild.id, type: "kick", userId: target.id, moderatorId: moderator.id, reason });
  return { ok: true, case: created };
}

export async function banMember(guild: Guild, target: User, moderator: User, reason?: string, durationMs?: number, deleteMessageSeconds = 0): Promise<PunishResult> {
  const member = await guild.members.fetch(target.id).catch(() => null);
  const hierarchy = await enforceModeratorHierarchy(guild, member, moderator);
  if (hierarchy) return { ok: false, error: hierarchy };
  if (member && ModRepo.isRoleImmune(guild.id, [...member.roles.cache.keys()], "ban")) {
    return { ok: false, error: "This member is immune to bans." };
  }
  if (member && !member.bannable) return { ok: false, error: "I do not have permission to ban this member (role hierarchy)." };

  const settings = ModRepo.getModSettings(guild.id);
  if (settings.mandatoryReason && !reason) return { ok: false, error: "A reason is required for this punishment." };

  const expiresAt = durationMs ? new Date(Date.now() + durationMs) : undefined;
  const created = ModRepo.createCase({ guildId: guild.id, type: "ban", userId: target.id, moderatorId: moderator.id, reason, durationMs, expiresAt });

  if (settings.dmOnPunish) {
    await dmUser(guild, target, punishmentEmbed(guild, "ban", reason, created.caseNumber, durationMs, settings.showModeratorInDm, moderator.tag));
  }
  await guild.members.ban(target.id, { reason: reason ?? undefined, deleteMessageSeconds });
  return { ok: true, case: created };
}

export async function unbanMember(guild: Guild, targetId: string, moderator: User, reason?: string): Promise<PunishResult> {
  const banned = await guild.bans.fetch(targetId).catch(() => null);
  if (!banned) return { ok: false, error: "That user is not banned." };
  await guild.members.unban(targetId, reason ?? undefined);
  const active = ModRepo.listCases(guild.id, { userId: targetId, type: "ban", activeOnly: true }, 1)[0];
  if (active) ModRepo.updateCase(guild.id, active.caseNumber, { active: false });
  return { ok: true, case: active };
}

export async function unwarnCase(guild: Guild, caseNumber: number): Promise<PunishResult> {
  const existing = ModRepo.getCaseByNumber(guild.id, caseNumber);
  if (!existing || existing.type !== "warn") return { ok: false, error: "No matching warn case found." };
  const updated = ModRepo.updateCase(guild.id, caseNumber, { active: false })!;
  return { ok: true, case: updated };
}

/** Runs on an interval to lift expired timed mutes/bans (Discord timeouts self-expire, but bans need explicit unban). */
export async function processExpiredPunishments(guild: Guild): Promise<void> {
  for (const c of ModRepo.listActiveTimedCases("ban")) {
    if (c.guildId !== guild.id) continue;
    await guild.members.unban(c.userId, "Temporary ban expired").catch(() => null);
    ModRepo.updateCase(guild.id, c.caseNumber, { active: false });
  }
}
