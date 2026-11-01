import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PermissionFlagsBits } from "discord.js";
import {
  DISCORD_PERMISSIONS,
  actorOutranksRole,
  automatedRoleDenialReason,
  canManageRoles,
  combinedPermissions,
  hasPermission,
  highestRolePosition,
  isSameGuild,
  moderationHierarchyDenial,
  parseDiscordWebhookUrl,
  roleHasElevatedPermissions,
  type HierarchyActor,
  type RoleSnapshot,
} from "../src/shared/guildSafety";

const GUILD = "100000000000000001";

function role(partial: Partial<RoleSnapshot> & Pick<RoleSnapshot, "id" | "position">): RoleSnapshot {
  return {
    guildId: GUILD,
    managed: false,
    permissions: 0n,
    ...partial,
  };
}

function actor(partial: Partial<HierarchyActor> & Pick<HierarchyActor, "id" | "highestRolePosition">): HierarchyActor {
  return { isOwner: false, isBot: false, ...partial };
}

test("permission bits match discord.js", () => {
  assert.equal(DISCORD_PERMISSIONS.KickMembers, PermissionFlagsBits.KickMembers);
  assert.equal(DISCORD_PERMISSIONS.BanMembers, PermissionFlagsBits.BanMembers);
  assert.equal(DISCORD_PERMISSIONS.Administrator, PermissionFlagsBits.Administrator);
  assert.equal(DISCORD_PERMISSIONS.ManageGuild, PermissionFlagsBits.ManageGuild);
  assert.equal(DISCORD_PERMISSIONS.ManageRoles, PermissionFlagsBits.ManageRoles);
  assert.equal(DISCORD_PERMISSIONS.ModerateMembers, PermissionFlagsBits.ModerateMembers);
});

test("social delivery stays inside the subscription guild", () => {
  assert.equal(isSameGuild("guild-a", "guild-a"), true);
  assert.equal(isSameGuild("guild-a", "guild-b"), false);
  assert.equal(isSameGuild(null, "guild-a"), false);
  assert.equal(isSameGuild(undefined, "guild-a"), false);
  assert.equal(isSameGuild("", "guild-a"), false);
});

test("webhook targets must be Discord webhook URLs", () => {
  const parsed = parseDiscordWebhookUrl("https://discord.com/api/webhooks/123456789012345678/not-a-secret");
  assert.deepEqual(parsed, { id: "123456789012345678", token: "not-a-secret" });
  assert.ok(parseDiscordWebhookUrl("https://canary.discord.com/api/v10/webhooks/123456789012345678/not-a-secret"));
  assert.equal(parseDiscordWebhookUrl("https://example.com/api/webhooks/123456789012345678/not-a-secret"), null);
  assert.equal(parseDiscordWebhookUrl("http://discord.com/api/webhooks/123456789012345678/not-a-secret"), null);
  assert.equal(parseDiscordWebhookUrl("https://discord.com/api/webhooks/not-an-id/not-a-secret"), null);
});

test("automated roles must be assignable and below the bot", () => {
  const botTop = 10;
  assert.equal(automatedRoleDenialReason(role({ id: "200000000000000002", position: 3 }), botTop, true), null);
  assert.match(
    automatedRoleDenialReason(role({ id: GUILD, position: 0 }), botTop, true) ?? "",
    /@everyone/,
  );
  assert.match(
    automatedRoleDenialReason(role({ id: "200000000000000002", position: 3, managed: true }), botTop, true) ?? "",
    /Managed/,
  );
  assert.match(
    automatedRoleDenialReason(role({ id: "200000000000000002", position: 10 }), botTop, true) ?? "",
    /highest role/,
  );
  assert.match(
    automatedRoleDenialReason(role({ id: "200000000000000002", position: 3 }), botTop, false) ?? "",
    /Manage Roles/,
  );
  for (const bit of [
    DISCORD_PERMISSIONS.Administrator,
    DISCORD_PERMISSIONS.ManageGuild,
    DISCORD_PERMISSIONS.ManageRoles,
    DISCORD_PERMISSIONS.BanMembers,
    DISCORD_PERMISSIONS.KickMembers,
    DISCORD_PERMISSIONS.ModerateMembers,
  ]) {
    assert.equal(roleHasElevatedPermissions(bit), true);
    assert.match(
      automatedRoleDenialReason(role({ id: "200000000000000002", position: 3, permissions: bit }), botTop, true) ?? "",
      /moderation or management/,
    );
  }
});

test("only a higher member, or the owner, may configure a role", () => {
  assert.equal(actorOutranksRole({ isOwner: false, highestRolePosition: 5 }, 4), true);
  assert.equal(actorOutranksRole({ isOwner: false, highestRolePosition: 4 }, 4), false);
  assert.equal(actorOutranksRole({ isOwner: false, highestRolePosition: 3 }, 4), false);
  assert.equal(actorOutranksRole({ isOwner: true, highestRolePosition: 0 }, 20), true);
});

test("role position and permission helpers include @everyone", () => {
  const roles = [
    { id: GUILD, position: 0, permissions: DISCORD_PERMISSIONS.Administrator },
    { id: "200000000000000002", position: 4, permissions: 0n },
    { id: "200000000000000003", position: 8, permissions: DISCORD_PERMISSIONS.ManageRoles },
  ];
  assert.equal(highestRolePosition(roles, ["200000000000000002"]), 4);
  assert.equal(highestRolePosition(roles, []), 0);
  assert.equal(canManageRoles(combinedPermissions(roles, [], GUILD)), true);
  assert.equal(canManageRoles(combinedPermissions(roles, ["200000000000000003"], "999")), true);
  assert.equal(canManageRoles(0n), false);
});

test("moderators cannot punish peers, superiors, themselves, or the owner", () => {
  const junior = actor({ id: "mod-low", highestRolePosition: 2 });
  const senior = actor({ id: "mod-high", highestRolePosition: 5 });
  const peer = actor({ id: "mod-peer", highestRolePosition: 2 });
  const owner = actor({ id: "owner", highestRolePosition: 1, isOwner: true });
  const bot = actor({ id: "bot", highestRolePosition: 1, isBot: true });

  assert.equal(moderationHierarchyDenial(senior, junior), null);
  assert.match(moderationHierarchyDenial(junior, senior) ?? "", /equal or higher/);
  assert.match(moderationHierarchyDenial(junior, peer) ?? "", /equal or higher/);
  assert.match(moderationHierarchyDenial(senior, senior) ?? "", /yourself/);
  assert.match(moderationHierarchyDenial(senior, owner) ?? "", /server owner/);
  assert.equal(moderationHierarchyDenial(owner, senior), null);
  assert.match(moderationHierarchyDenial(owner, owner) ?? "", /yourself/);
  assert.equal(moderationHierarchyDenial(bot, senior), null);
  assert.equal(moderationHierarchyDenial(junior, null), null);
});

test("case list is built without innerHTML", () => {
  const src = readFileSync(new URL("../src/dashboard/public/js/moderation.js", import.meta.url), "utf8");
  assert.equal(src.includes("innerHTML"), false);
  assert.equal(src.includes("textContent"), true);
});

test("login regenerates the session before storing the user", () => {
  const src = readFileSync(new URL("../src/dashboard/routes/auth.ts", import.meta.url), "utf8");
  const regenerateAt = src.indexOf("session.regenerate");
  const userIdAt = src.indexOf("req.session.userId = userId");
  assert.ok(regenerateAt > 0);
  assert.ok(userIdAt > regenerateAt);
});

test("moderation hierarchy: bot, missing target and owner actor are allowed", () => {
  const t: HierarchyActor = { id: "t", isBot: false, isOwner: false, highestRolePosition: 5 };
  assert.equal(moderationHierarchyDenial({ ...t, id: "a", isBot: true }, t), null);
  assert.equal(moderationHierarchyDenial({ ...t, id: "a" }, null), null);
  assert.equal(moderationHierarchyDenial({ ...t, id: "a", isOwner: true }, t), null);
});

test("moderation hierarchy: equal or higher role is denied, lower role allowed", () => {
  const mk = (id: string, pos: number): HierarchyActor => ({ id, isBot: false, isOwner: false, highestRolePosition: pos });
  assert.match(moderationHierarchyDenial(mk("a", 5), mk("t", 5)) ?? "", /equal or higher/);
  assert.match(moderationHierarchyDenial(mk("a", 5), mk("t", 9)) ?? "", /equal or higher/);
  assert.equal(moderationHierarchyDenial(mk("a", 9), mk("t", 5)), null);
});

test("hasPermission checks a single bit", () => {
  assert.equal(hasPermission(PermissionFlagsBits.BanMembers, PermissionFlagsBits.BanMembers), true);
  assert.equal(hasPermission(0n, PermissionFlagsBits.BanMembers), false);
});
