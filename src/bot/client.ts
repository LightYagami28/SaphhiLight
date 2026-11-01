import { REST, Routes } from "discord.js";
import { inSequence } from "@shared/async";
import { BotClient } from "./structures/botClient";
import { loadCommands } from "./handlers/commandHandler";
import { loadEvents } from "./handlers/eventHandler";
import { toSlashJSON } from "./structures/command";

export interface StartClientOptions {
  token: string;
  isBranded?: boolean;
  brandedGuildIds?: string[];
  excludedGuildIds?: string[];
}

export async function createAndStartClient(options: StartClientOptions): Promise<BotClient> {
  const client = new BotClient(options.isBranded ?? false);
  if (options.brandedGuildIds) client.brandedGuildIds = new Set(options.brandedGuildIds);
  if (options.excludedGuildIds) client.excludedGuildIds = new Set(options.excludedGuildIds);

  loadCommands(client);
  loadEvents(client);

  await client.login(options.token);
  return client;
}

/** Registers (or refreshes) global slash commands for a given bot token/application. */
export async function registerSlashCommands(token: string, clientId: string, guildIds: string[] = []): Promise<void> {
  const rest = new REST().setToken(token);
  const tempClient = new BotClient();
  loadCommands(tempClient);
  const body = [...tempClient.commands.values()].map(toSlashJSON);

  if (guildIds.length) {
    await inSequence(guildIds, (guildId) => rest.put(Routes.applicationGuildCommands(clientId, guildId), { body }));
  } else {
    await rest.put(Routes.applicationCommands(clientId), { body });
  }
}
