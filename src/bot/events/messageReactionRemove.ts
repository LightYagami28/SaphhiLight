import { BotEvent } from "@bot/handlers/eventHandler";
import { getReactionRoleMessage } from "@database/repositories/reactionRoles";

function emojiKey(emoji: { id: string | null; name: string | null }): string {
  return emoji.id ?? emoji.name ?? "";
}

const event: BotEvent<"messageReactionRemove"> = {
  name: "messageReactionRemove",
  async execute(client, reaction, user) {
    if (user.bot) return;
    const message = reaction.message;
    if (!message.inGuild()) return;
    if (!client.ownsGuild(message.guildId)) return;

    const config = getReactionRoleMessage(message.id);
    if (!config) return;

    const key = emojiKey(reaction.emoji);
    const entry = config.entries.find((e) => e.emoji === key);
    if (!entry) return;

    const member = await message.guild.members.fetch(user.id).catch(() => null);
    if (!member) return;

    if (config.mode === "reversed") {
      await member.roles.add(entry.roleId).catch(() => null);
    } else {
      await member.roles.remove(entry.roleId).catch(() => null);
    }
  },
};

export default event;
