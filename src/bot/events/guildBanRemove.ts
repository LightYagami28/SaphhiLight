import { logModuleEvent } from "@bot/modules/logging/logger";
import { BotEvent } from "@bot/handlers/eventHandler";

const event: BotEvent<"guildBanRemove"> = {
  name: "guildBanRemove",
  async execute(client, ban) {
    if (!client.ownsGuild(ban.guild.id)) return;
    await logModuleEvent(ban.guild, "ban_remove", `🕊️ <@${ban.user.id}> (\`${ban.user.tag}\`) was unbanned.`);
  },
};

export default event;
