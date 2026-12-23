import path from "node:path";
import { createRequire } from "node:module";
import { BotClient } from "@bot/structures/botClient";
import { BotCommand, commandName } from "@bot/structures/command";
import { collectModuleFiles } from "./loadFiles";

const requireModule = createRequire(__filename);

export function loadCommands(client: BotClient): void {
  client.commands.clear();
  client.aliases.clear();
  const dir = path.join(__dirname, "..", "commands");
  for (const file of collectModuleFiles(dir)) {
    delete requireModule.cache[requireModule.resolve(file)];
    const mod = requireModule(file);
    const command: BotCommand | undefined = mod.default ?? mod.command;
    if (!command) continue;
    const name = commandName(command);
    client.commands.set(name, command);
    if (command.kind === "simple") {
      for (const alias of command.aliases ?? []) {
        client.aliases.set(alias.toLowerCase(), name);
      }
    }
  }
}
