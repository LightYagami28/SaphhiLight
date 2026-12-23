import { join } from "node:path";
import { createRequire } from "node:module";
import { ClientEvents } from "discord.js";
import { BotClient } from "@bot/structures/botClient";
import { collectModuleFiles } from "./loadFiles";

const requireModule = createRequire(__filename);

export interface BotEvent<K extends keyof ClientEvents = keyof ClientEvents> {
  name: K;
  once?: boolean;
  execute(client: BotClient, ...args: ClientEvents[K]): Promise<void> | void;
}

export function loadEvents(client: BotClient): void {
  const dir = join(__dirname, "..", "events");
  for (const file of collectModuleFiles(dir)) {
    delete requireModule.cache[requireModule.resolve(file)];
    const mod = requireModule(file);
    const event: BotEvent | undefined = mod.default ?? mod.event;
    if (!event) continue;
    const handler = (...args: unknown[]) =>
      Promise.resolve(event.execute(client, ...(args as ClientEvents[typeof event.name]))).catch((err) =>
        console.error(`[event:${event.name}]`, err),
      );
    if (event.once) client.once(event.name, handler);
    else client.on(event.name, handler);
  }
}
