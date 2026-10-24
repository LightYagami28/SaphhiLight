/**
 * Guild-scoped checks for social delivery, automated role changes, and moderator actions.
 * Permission bits match Discord's documented flags; tests compare them with discord.js.
 */

export const DISCORD_PERMISSIONS = {
  KickMembers: 1n << 1n,
  BanMembers: 1n << 2n,
  Administrator: 1n << 3n,
  ManageGuild: 1n << 5n,
  ManageRoles: 1n << 28n,
  ModerateMembers: 1n << 40n,
} as const;

/** Permissions an automated role change must never grant or remove. */
const ELEVATED_ROLE_PERMISSIONS = [
  DISCORD_PERMISSIONS.Administrator,
  DISCORD_PERMISSIONS.ManageGuild,
  DISCORD_PERMISSIONS.ManageRoles,
  DISCORD_PERMISSIONS.BanMembers,
  DISCORD_PERMISSIONS.KickMembers,
  DISCORD_PERMISSIONS.ModerateMembers,
] as const;

export interface RoleSnapshot {
  id: string;
  guildId: string;
  position: number;
  managed: boolean;
  permissions: bigint;
}

export interface HierarchyActor {
  id: string;
  isOwner: boolean;
  highestRolePosition: number;
  isBot: boolean;
}

export function isSameGuild(left: string | null | undefined, right: string | null | undefined): boolean {
  return !!left && !!right && left === right;
}

const DISCORD_WEBHOOK_URL =
  /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/(\d{15,25})\/([\w-]+)\/?(?:\?.*)?$/i;

/** Accepts only Discord-hosted webhook URLs. The token is returned for a follow-up request to Discord and must not be logged. */
export function parseDiscordWebhookUrl(url: string): { id: string; token: string } | null {
  const match = DISCORD_WEBHOOK_URL.exec(url.trim());
  if (!match) return null;
  return { id: match[1], token: match[2] };
}

export function hasPermission(permissions: bigint, bit: bigint): boolean {
  return (permissions & bit) === bit;
}

export function combinedPermissions(
  roles: readonly { id: string; permissions: bigint }[],
  memberRoleIds: readonly string[],
  everyoneRoleId: string,
): bigint {
  const ids = new Set(memberRoleIds);
  ids.add(everyoneRoleId);
  let bits = 0n;
  for (const role of roles) {
    if (ids.has(role.id)) bits |= role.permissions;
  }
  return bits;
}

export function highestRolePosition(roles: readonly { id: string; position: number }[], memberRoleIds: readonly string[]): number {
  const ids = new Set(memberRoleIds);
  let max = 0;
  for (const role of roles) {
    if (ids.has(role.id) && role.position > max) max = role.position;
  }
  return max;
}

export function canManageRoles(permissions: bigint): boolean {
  return hasPermission(permissions, DISCORD_PERMISSIONS.Administrator) || hasPermission(permissions, DISCORD_PERMISSIONS.ManageRoles);
}

export function roleHasElevatedPermissions(permissions: bigint): boolean {
  return ELEVATED_ROLE_PERMISSIONS.some((bit) => hasPermission(permissions, bit));
}

/**
 * Whether the bot may apply this role on its own (join, reaction, custom command, role connection).
 * Hierarchy against the configuring member is a separate check.
 */
export function automatedRoleDenialReason(
  role: RoleSnapshot,
  botHighestPosition: number,
  botHasManageRoles: boolean,
): string | null {
  if (role.id === role.guildId) return "The @everyone role cannot be assigned automatically.";
  if (role.managed) return "Managed roles cannot be assigned automatically.";
  if (roleHasElevatedPermissions(role.permissions)) {
    return "Automated actions cannot grant or remove roles with moderation or management permissions.";
  }
  if (!botHasManageRoles || role.position >= botHighestPosition) {
    return "The bot needs Manage Roles, and its highest role must be above the target role.";
  }
  return null;
}

export function actorOutranksRole(actor: { isOwner: boolean; highestRolePosition: number }, rolePosition: number): boolean {
  if (actor.isOwner) return true;
  return actor.highestRolePosition > rolePosition;
}

/**
 * Human moderators must outrank the target. The bot (auto-moderation) is skipped here;
 * Discord's own moderatable/kickable/bannable checks still apply to it.
 * Returns null when the target is not in the guild (nothing to compare).
 */
export function moderationHierarchyDenial(actor: HierarchyActor, target: HierarchyActor | null): string | null {
  if (!target) return null;
  if (actor.isBot) return null;
  if (actor.id === target.id) return "You cannot moderate yourself.";
  if (target.isOwner) return "You cannot moderate the server owner.";
  if (actor.isOwner) return null;
  if (actor.highestRolePosition <= target.highestRolePosition) {
    return "You cannot moderate a member with an equal or higher role.";
  }
  return null;
}
