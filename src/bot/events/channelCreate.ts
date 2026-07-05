import { BotEvent } from "@bot/handlers/eventHandler";
import { logModuleEvent } from "@bot/modules/logging/logger";

const event: BotEvent<"channelCreate"> = {
  name: "channelCreate",
  async execute(client, channel) {
    if (!client.ownsGuild(channel.guild.id)) return;
    await logModuleEvent(channel.guild, "channel_create", `📁 Channel created: ${channel.name} (\`${channel.id}\`)`);
  },
};

export default event;
