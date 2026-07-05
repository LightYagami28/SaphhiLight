import { GuildMember, PermissionFlagsBits } from "discord.js";
import { getGuildConfig } from "@database/repositories/guildConfig";
import { env } from "@shared/env";

/** Manager Roles ("Manage Server"/Administrator holders always included) grant full Sapphire-equivalent management access. */
export function isServerManager(member: GuildMember): boolean {
  if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  if (member.permissions.has(PermissionFlagsBits.ManageGuild)) return true;
  const config = getGuildConfig(member.guild.id);
  return member.roles.cache.some((role) => config.managerRoleIds.includes(role.id));
}

/** Advanced Permissions grant a specific user/role elevated access to a single module without full manager rights. */
export function hasModuleAccess(member: GuildMember, moduleKey: string): boolean {
  if (isServerManager(member)) return true;
  const config = getGuildConfig(member.guild.id);
  return config.advancedPermissions.some((entry) => {
    if (entry.type === "user") return entry.targetId === member.id && entry.modules.includes(moduleKey);
    return member.roles.cache.has(entry.targetId) && entry.modules.includes(moduleKey);
  });
}

export function isOwner(userId: string): boolean {
  return env.ownerIds.includes(userId);
}
