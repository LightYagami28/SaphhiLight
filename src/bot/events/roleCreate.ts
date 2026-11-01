import { logModuleEvent } from "@bot/modules/logging/logger";
import { BotEvent } from "@bot/handlers/eventHandler";

const event: BotEvent<"roleCreate"> = {
  name: "roleCreate",
  async execute(client, role) {
    if (!client.ownsGuild(role.guild.id)) return;
    await logModuleEvent(role.guild, "role_create", `🎭 Role created: **${role.name}** (\`${role.id}\`)`);
  },
};

export default event;
