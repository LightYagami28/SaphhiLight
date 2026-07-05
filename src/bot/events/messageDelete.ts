import { BotEvent } from "@bot/handlers/eventHandler";
import { logModuleEvent } from "@bot/modules/logging/logger";
import { isIgnored } from "@database/repositories/logging";

const event: BotEvent<"messageDelete"> = {
  name: "messageDelete",
  async execute(client, message) {
    if (!message.inGuild()) return;
    if (!client.ownsGuild(message.guildId)) return;
    if (message.author?.bot) return;
    if (isIgnored(message.guildId, "channel", message.channelId)) return;
    if (message.author && isIgnored(message.guildId, "user", message.author.id)) return;

    const content = message.content?.slice(0, 1000) || "*(no cached content - message was not in the bot's cache)*";
    await logModuleEvent(message.guild, "message_delete", `🗑️ Message by <@${message.author?.id ?? "unknown"}> deleted in <#${message.channelId}>:\n${content}`, {
      title: "Message Delete",
    });
  },
};

export default event;
