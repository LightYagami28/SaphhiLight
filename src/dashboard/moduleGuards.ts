import { fetchChannelGuild, fetchGuildOwnerId, fetchGuildRoleRecords, fetchMemberRoleIds, fetchBotUserId } from "@dashboard/discordApi";
import {
  actorOutranksRole,
  automatedRoleDenialReason,
  canManageRoles,
  combinedPermissions,
  highestRolePosition,
} from "@shared/guildSafety";

const SNOWFLAKE = /^\d{15,25}$/;
const POSTABLE_CHANNEL_TYPES = new Set([0, 5, 10, 11, 12]);

export interface GuardResult {
  ok: boolean;
  status: number;
  error?: string;
}

function deny(status: number, error: string): GuardResult {
  return { ok: false, status, error };
}

const allow: GuardResult = { ok: true, status: 200 };

async function assertActorCanAutomateRole(guildId: string, userId: string, roleId: string): Promise<GuardResult> {
  if (!SNOWFLAKE.test(roleId) || !SNOWFLAKE.test(userId)) {
    return deny(400, "That role does not exist in this server.");
  }

  const [roles, ownerId, actorRoleIds, botId] = await Promise.all([
    fetchGuildRoleRecords(guildId),
    fetchGuildOwnerId(guildId),
    fetchMemberRoleIds(guildId, userId),
    fetchBotUserId(),
  ]);
  if (!roles || !ownerId || !actorRoleIds || !botId) {
    return deny(503, "Could not verify this change with Discord. Try again.");
  }
  const botRoleIds = await fetchMemberRoleIds(guildId, botId);
  if (!botRoleIds) return deny(503, "Could not verify this change with Discord. Try again.");

  const role = roles.find((entry) => entry.id === roleId);
  if (!role) return deny(400, "That role does not exist in this server.");

  const botPermissions = combinedPermissions(roles, botRoleIds, guildId);
  const reason = automatedRoleDenialReason(
    { ...role, guildId },
    highestRolePosition(roles, botRoleIds),
    canManageRoles(botPermissions),
  );
  if (reason) return deny(400, reason);

  const actor = {
    isOwner: userId === ownerId,
    highestRolePosition: highestRolePosition(roles, actorRoleIds),
  };
  if (!actorOutranksRole(actor, role.position)) {
    return deny(403, "You can only configure roles below your highest role.");
  }
  return allow;
}

/** Rejects dashboard creates that would post into another guild or grant a role the actor cannot assign. */
export async function validateModuleCreate(
  moduleKey: string,
  guildId: string,
  userId: string,
  body: Record<string, unknown>,
): Promise<GuardResult> {
  if (moduleKey === "social") {
    const channelId = typeof body.channelId === "string" ? body.channelId : "";
    if (!SNOWFLAKE.test(channelId)) return deny(400, "Choose a text channel in this server.");
    const channel = await fetchChannelGuild(channelId);
    if (!channel || channel.guildId !== guildId || !POSTABLE_CHANNEL_TYPES.has(channel.type)) {
      return deny(400, "Choose a text channel in this server.");
    }
    return allow;
  }

  if (moduleKey === "joinroles") {
    const roleId = typeof body.roleId === "string" ? body.roleId : "";
    return assertActorCanAutomateRole(guildId, userId, roleId);
  }

  if (moduleKey === "roleconnections") {
    const roleId = typeof body.mainRoleId === "string" ? body.mainRoleId : "";
    return assertActorCanAutomateRole(guildId, userId, roleId);
  }

  return allow;
}
