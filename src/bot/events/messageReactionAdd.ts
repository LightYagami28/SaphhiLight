import { BotEvent } from "@bot/handlers/eventHandler";
import { getReactionRoleMessage } from "@database/repositories/reactionRoles";
import { addRoleIfAssignable, removeRoleIfAssignable } from "@bot/utils/roleAssignment";

function emojiKey(emoji: { id: string | null; name: string | null }): string {
  return emoji.id ?? emoji.name ?? "";
}

const event: BotEvent<"messageReactionAdd"> = {
  name: "messageReactionAdd",
  async execute(client, reaction, user) {
    if (user.bot) return;
    const message = reaction.message;
    if (!message.inGuild()) return;
    if (!client.ownsGuild(message.guildId)) return;

    const config = getReactionRoleMessage(message.id);
    if (!config) return;

    const member = await message.guild.members.fetch(user.id).catch(() => null);
    if (!member) return;

    if (config.blacklistRoleIds.some((r) => member.roles.cache.has(r))) {
      await reaction.users.remove(user.id).catch(() => null);
      return;
    }
    if (config.whitelistRoleIds.length && !config.whitelistRoleIds.some((r) => member.roles.cache.has(r))) {
      await reaction.users.remove(user.id).catch(() => null);
      return;
    }

    const key = emojiKey(reaction.emoji);
    const entry = config.entries.find((e) => e.emoji === key);
    if (!entry) return;

    if (config.maxRolesPerUser) {
      const grantedRoleIds = new Set(config.entries.map((e) => e.roleId));
      const currentCount = [...member.roles.cache.keys()].filter((id) => grantedRoleIds.has(id)).length;
      if (currentCount >= config.maxRolesPerUser && !member.roles.cache.has(entry.roleId)) {
        await reaction.users.remove(user.id).catch(() => null);
        return;
      }
    }

    if (config.mode === "reversed") {
      const removed = await removeRoleIfAssignable(member, entry.roleId).catch(() => false);
      if (!removed) await reaction.users.remove(user.id).catch(() => null);
    } else {
      const added = await addRoleIfAssignable(member, entry.roleId).catch(() => false);
      if (!added) {
        await reaction.users.remove(user.id).catch(() => null);
        return;
      }
      for (const roleId of entry.removeRoleIds) {
        await removeRoleIfAssignable(member, roleId).catch(() => false);
      }
    }
  },
};

export default event;
