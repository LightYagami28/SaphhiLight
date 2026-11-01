import { logModuleEvent } from "@bot/modules/logging/logger";
import { BotEvent } from "@bot/handlers/eventHandler";

const event: BotEvent<"channelUpdate"> = {
  name: "channelUpdate",
  async execute(client, oldChannel, newChannel) {
    if (!("guild" in newChannel) || !client.ownsGuild(newChannel.guild.id)) return;
    const oldName = "name" in oldChannel ? oldChannel.name : oldChannel.id;
    const newName = newChannel.name;
    if (oldName === newName) return;
    await logModuleEvent(newChannel.guild, "channel_update", `✏️ Channel renamed: \`${oldName}\` → \`${newName}\``);
  },
};

export default event;
