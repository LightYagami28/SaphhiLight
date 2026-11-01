import { logModuleEvent } from "@bot/modules/logging/logger";
import { BotEvent } from "@bot/handlers/eventHandler";

const event: BotEvent<"guildBanAdd"> = {
  name: "guildBanAdd",
  async execute(client, ban) {
    if (!client.ownsGuild(ban.guild.id)) return;
    await logModuleEvent(ban.guild, "ban_add", `🔨 <@${ban.user.id}> (\`${ban.user.tag}\`) was banned.`);
  },
};

export default event;
