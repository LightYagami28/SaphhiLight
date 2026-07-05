import { ActivityType } from "discord.js";
import { BotEvent } from "@bot/handlers/eventHandler";
import { getBrandingConfig } from "@database/repositories/branding";

const event: BotEvent<"clientReady"> = {
  name: "clientReady",
  once: true,
  async execute(client) {
    console.log(`[bot] ${client.isBranded ? "Branded instance" : "Main instance"} ready as ${client.user?.tag} (${client.guilds.cache.size} guild(s))`);

    if (client.isBranded && client.brandedGuildIds) {
      const guildId = [...client.brandedGuildIds][0];
      const branding = guildId ? getBrandingConfig(guildId) : null;
      if (branding?.botStatusText) {
        client.user?.setPresence({
          status: "online",
          activities: [{ name: branding.botStatusText, type: ActivityType.Custom }],
        });
      }
      return;
    }

    client.user?.setPresence({
      status: "online",
      activities: [{ name: "s!help | dashboard.sapph.local", type: ActivityType.Watching }],
    });
  },
};

export default event;
