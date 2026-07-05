import { BotEvent } from "@bot/handlers/eventHandler";
import { getReactionRoleMessage } from "@database/repositories/reactionRoles";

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
      await member.roles.remove(entry.roleId).catch(() => null);
    } else {
      await member.roles.add(entry.roleId).catch(() => null);
      if (entry.removeRoleIds.length) await member.roles.remove(entry.removeRoleIds).catch(() => null);
    }
  },
};

export default event;
