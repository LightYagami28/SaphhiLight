import { BotEvent } from "@bot/handlers/eventHandler";
import { getReactionRoleMessage } from "@database/repositories/reactionRoles";
import { addRoleIfAssignable, removeRoleIfAssignable } from "@bot/utils/roleAssignment";

function emojiKey(emoji: { id: string | null; name: string | null }): string {
  return emoji.id ?? emoji.name ?? "";
}

type Config = NonNullable<ReturnType<typeof getReactionRoleMessage>>;
type Member = { roles: { cache: { has(id: string): boolean; keys(): IterableIterator<string> } } };

function isBlockedByRoles(config: Config, member: Member): boolean {
  const has = (r: string) => member.roles.cache.has(r);
  return config.blacklistRoleIds.some(has) || (config.whitelistRoleIds.length > 0 && !config.whitelistRoleIds.some(has));
}

function exceedsRoleLimit(config: Config, member: Member, entry: Config["entries"][number]): boolean {
  if (!config.maxRolesPerUser) return false;
  const grantedRoleIds = new Set(config.entries.map((e) => e.roleId));
  const currentCount = [...member.roles.cache.keys()].filter((id) => grantedRoleIds.has(id)).length;
  return currentCount >= config.maxRolesPerUser && !member.roles.cache.has(entry.roleId);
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

    const entry = config.entries.find((e) => e.emoji === emojiKey(reaction.emoji));
    if (isBlockedByRoles(config, member) || (entry && exceedsRoleLimit(config, member, entry))) {
      await reaction.users.remove(user.id).catch(() => null);
      return;
    }
    if (!entry) return;

    if (config.mode === "reversed") {
      const removed = await removeRoleIfAssignable(member, entry.roleId).catch(() => false);
      if (!removed) await reaction.users.remove(user.id).catch(() => null);
      return;
    }
    const added = await addRoleIfAssignable(member, entry.roleId).catch(() => false);
    if (!added) {
      await reaction.users.remove(user.id).catch(() => null);
      return;
    }
    await Promise.all(entry.removeRoleIds.map((roleId) => removeRoleIfAssignable(member, roleId).catch(() => false)));
  },
};

export default event;
