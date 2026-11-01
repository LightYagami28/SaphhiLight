import { GuildMember } from "discord.js";
import { listRoleConnections } from "@database/repositories/roleConnections";
import { inSequence } from "@shared/async";
import { addRoleIfAssignable, removeRoleIfAssignable } from "@bot/utils/roleAssignment";

function conditionMet(member: GuildMember, condition: { roleId: string; has: boolean }): boolean {
  const memberHasRole = member.roles.cache.has(condition.roleId);
  return condition.has ? memberHasRole : !memberHasRole;
}

/** Re-evaluates every Role Connection rule for a member and assigns/removes each main role accordingly. Call after any role change or on join. */
export async function evaluateRoleConnectionsForMember(member: GuildMember): Promise<void> {
  const connections = listRoleConnections(member.guild.id).filter((c) => c.enabled);

  await inSequence(connections, async (connection) => {
    if (connection.conditions.length === 0) return;
    const results = connection.conditions.map((c) => conditionMet(member, c));
    const satisfied = connection.logic === "AND" ? results.every(Boolean) : results.some(Boolean);
    const hasMainRole = member.roles.cache.has(connection.mainRoleId);

    if (satisfied && !hasMainRole) {
      await addRoleIfAssignable(member, connection.mainRoleId).catch(() => null);
    } else if (!satisfied && hasMainRole) {
      await removeRoleIfAssignable(member, connection.mainRoleId).catch(() => null);
    }
  });
}
