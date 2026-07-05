import "@database/db";
import { startAllBotInstances, getActiveClients } from "./runner";
import { processExpiredPunishments } from "./modules/moderation/caseManager";
import { startSocialScheduler } from "./modules/social/scheduler";
import { startBackupScheduler } from "@database/backupScheduler";

async function main() {
  await startAllBotInstances();

  setInterval(() => {
    for (const client of getActiveClients()) {
      for (const guild of client.guilds.cache.values()) {
        processExpiredPunishments(guild).catch((err) => console.error("[expired-punishments]", err));
      }
    }
  }, 60_000);

  startSocialScheduler(getActiveClients);
  startBackupScheduler();
}

main().catch((err) => {
  console.error("[bot] fatal startup error", err);
  process.exit(1);
});

process.on("unhandledRejection", (err) => console.error("[unhandledRejection]", err));
process.on("SIGINT", () => process.exit(0));
process.on("SIGTERM", () => process.exit(0));
