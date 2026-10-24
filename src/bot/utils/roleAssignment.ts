import { Guild, GuildMember, PermissionFlagsBits } from "discord.js";
import { actorOutranksRole, automatedRoleDenialReason, RoleSnapshot } from "@shared/guildSafety";

const SNOWFLAKE = /^\d{15,25}$/;

function snapshot(role: { id: string; guild: { id: string }; position: number; managed: boolean; permissions: { bitfield: bigint } }): RoleSnapshot {
  return {
    id: role.id,
    guildId: role.guild.id,
    position: role.position,
    managed: role.managed,
    permissions: role.permissions.bitfield,
  };
}

/** Config-time checks pass `actor`. Execution-time checks omit it and still refuse unassignable roles. */
export async function automatedRoleDenial(guild: Guild, roleId: string, actor?: GuildMember | null): Promise<string | null> {
  if (!SNOWFLAKE.test(roleId)) return "That role does not exist in this server.";
  const role = await guild.roles.fetch(roleId).catch(() => null);
  if (!role) return "That role does not exist in this server.";

  const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
  const reason = automatedRoleDenialReason(
    snapshot(role),
    me?.roles.highest.position ?? -1,
    !!me?.permissions.has(PermissionFlagsBits.ManageRoles),
  );
  if (reason) return reason;

  if (actor && !actorOutranksRole({ isOwner: actor.id === guild.ownerId, highestRolePosition: actor.roles.highest.position }, role.position)) {
    return "You can only configure roles below your highest role.";
  }
  return null;
}

export async function addRoleIfAssignable(member: GuildMember, roleId: string): Promise<boolean> {
  const denial = await automatedRoleDenial(member.guild, roleId);
  if (denial) {
    console.warn(`[roles] skipped role add in guild ${member.guild.id}: ${denial}`);
    return false;
  }
  await member.roles.add(roleId);
  return true;
}

export async function removeRoleIfAssignable(member: GuildMember, roleId: string): Promise<boolean> {
  const denial = await automatedRoleDenial(member.guild, roleId);
  if (denial) {
    console.warn(`[roles] skipped role remove in guild ${member.guild.id}: ${denial}`);
    return false;
  }
  await member.roles.remove(roleId);
  return true;
}
