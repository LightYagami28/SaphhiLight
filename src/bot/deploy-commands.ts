import { assertBotEnv, env } from "@shared/env";
import { registerSlashCommands } from "./client";

async function main() {
  assertBotEnv();
  console.log(env.devGuildIds.length ? `Registering commands to ${env.devGuildIds.length} dev guild(s)...` : "Registering global commands (may take up to 1h to propagate)...");
  await registerSlashCommands(env.discordToken, env.clientId, env.devGuildIds);
  console.log("Done.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
