import { BotEvent } from "@bot/handlers/eventHandler";
import { logModuleEvent } from "@bot/modules/logging/logger";

const event: BotEvent<"roleDelete"> = {
  name: "roleDelete",
  async execute(client, role) {
    if (!client.ownsGuild(role.guild.id)) return;
    await logModuleEvent(role.guild, "role_delete", `🗑️ Role deleted: **${role.name}** (\`${role.id}\`)`);
  },
};

export default event;
