import { BotEvent } from "@bot/handlers/eventHandler";
import { logModuleEvent } from "@bot/modules/logging/logger";
import { isIgnored } from "@database/repositories/logging";

const event: BotEvent<"messageUpdate"> = {
  name: "messageUpdate",
  async execute(client, oldMessage, newMessage) {
    if (!newMessage.inGuild()) return;
    if (!client.ownsGuild(newMessage.guildId)) return;
    if (newMessage.author?.bot) return;
    if (oldMessage.content === newMessage.content) return;
    if (isIgnored(newMessage.guildId, "channel", newMessage.channelId)) return;

    await logModuleEvent(
      newMessage.guild,
      "message_edit",
      `✏️ Message by <@${newMessage.author?.id}> edited in <#${newMessage.channelId}> ([jump](${newMessage.url})):\n**Before:** ${oldMessage.content?.slice(0, 500) || "*(uncached)*"}\n**After:** ${newMessage.content?.slice(0, 500)}`,
      { title: "Message Edit" },
    );
  },
};

export default event;
