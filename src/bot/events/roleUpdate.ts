import { logModuleEvent } from "@bot/modules/logging/logger";
import { BotEvent } from "@bot/handlers/eventHandler";

const event: BotEvent<"roleUpdate"> = {
  name: "roleUpdate",
  async execute(client, oldRole, newRole) {
    if (!client.ownsGuild(newRole.guild.id)) return;
    if (oldRole.name === newRole.name && oldRole.permissions.bitfield === newRole.permissions.bitfield && oldRole.color === newRole.color) return;
    await logModuleEvent(newRole.guild, "role_update", `✏️ Role updated: **${oldRole.name}** → **${newRole.name}**`);
  },
};

export default event;
