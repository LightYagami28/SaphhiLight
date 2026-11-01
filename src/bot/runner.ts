import { assertBotEnv, env } from "@shared/env";
import { createAndStartClient } from "./client";
import { BotClient } from "./structures/botClient";
import { listActiveBrandedGuilds } from "@database/repositories/branding";
import { decryptSecret } from "@shared/crypto";
import { inSequence } from "@shared/async";

const activeClients: BotClient[] = [];

/**
 * Boots the main bot plus one dedicated BotClient per Custom Branding subscriber that has
 * supplied their own bot token (created by the guild admin in the Discord Developer Portal —
 * we cannot mint new bot applications on their behalf). Guilds served by a branded instance are
 * excluded from the main client so events are only ever handled once.
 */
export async function startAllBotInstances(): Promise<void> {
  assertBotEnv();

  const dbBranded = listActiveBrandedGuilds().filter((b) => b.assignedTokenRef);
  const staticBranded = env.brandedInstances;

  const brandedGuildIds = new Set<string>([
    ...dbBranded.map((b) => b.guildId),
    ...staticBranded.flatMap((b) => b.guildIds),
  ]);

  const main = await createAndStartClient({
    token: env.discordToken,
    excludedGuildIds: [...brandedGuildIds],
  });
  activeClients.push(main);
  console.log(`[bot] main instance logged in as ${main.user?.tag} (${brandedGuildIds.size} guild(s) delegated to branded instances)`);

  await inSequence(dbBranded, async (branding) => {
    try {
      const token = decryptSecret(branding.assignedTokenRef!);
      const client = await createAndStartClient({ token, isBranded: true, brandedGuildIds: [branding.guildId] });
      activeClients.push(client);
      console.log(`[bot] branded instance for guild ${branding.guildId} logged in as ${client.user?.tag}`);
    } catch (err) {
      console.error(`[bot] failed to start branded instance for guild ${branding.guildId}`, err);
    }
  });

  await inSequence(staticBranded, async (staticInstance) => {
    try {
      const client = await createAndStartClient({
        token: staticInstance.token,
        isBranded: true,
        brandedGuildIds: staticInstance.guildIds,
      });
      activeClients.push(client);
      console.log(`[bot] static branded instance logged in as ${client.user?.tag} for ${staticInstance.guildIds.length} guild(s)`);
    } catch (err) {
      console.error("[bot] failed to start static branded instance", err);
    }
  });
}

export function getActiveClients(): readonly BotClient[] {
  return activeClients;
}
