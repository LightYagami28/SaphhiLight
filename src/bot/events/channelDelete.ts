import { logModuleEvent } from "@bot/modules/logging/logger";
import { BotEvent } from "@bot/handlers/eventHandler";

const event: BotEvent<"channelDelete"> = {
  name: "channelDelete",
  async execute(client, channel) {
    if (!("guild" in channel) || !client.ownsGuild(channel.guild.id)) return;
    await logModuleEvent(channel.guild, "channel_delete", `🗑️ Channel deleted: ${channel.name} (\`${channel.id}\`)`);
  },
};

export default event;
