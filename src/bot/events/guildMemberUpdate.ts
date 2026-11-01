import { BotEvent } from "@bot/handlers/eventHandler";
import { sendWelcomeMessage } from "@bot/modules/welcome/dispatcher";
import { evaluateRoleConnectionsForMember } from "@bot/modules/roleconnections/evaluator";
import { logModuleEvent } from "@bot/modules/logging/logger";
import { isIgnored } from "@database/repositories/logging";

const event: BotEvent<"guildMemberUpdate"> = {
  name: "guildMemberUpdate",
  async execute(client, oldMember, newMember) {
    if (!client.ownsGuild(newMember.guild.id)) return;
    if (isIgnored(newMember.guild.id, "user", newMember.id)) return;

    const startedBoosting = !oldMember.premiumSince && newMember.premiumSince;
    if (startedBoosting) {
      await sendWelcomeMessage(newMember, "boost").catch((err) => console.error("[welcome:boost]", err));
      await logModuleEvent(newMember.guild, "member_update", `💎 <@${newMember.id}> started boosting the server.`);
    }

    const addedRoles = newMember.roles.cache.filter((r) => !oldMember.roles.cache.has(r.id));
    const removedRoles = oldMember.roles.cache.filter((r) => !newMember.roles.cache.has(r.id));

    if (addedRoles.size || removedRoles.size) {
      await evaluateRoleConnectionsForMember(newMember).catch((err) => console.error("[roleConnections]", err));

      await Promise.all(
        [...addedRoles.values()].map((role) => sendWelcomeMessage(newMember, "role", { role }).catch((err) => console.error("[welcome:role]", err))),
      );
      const changeDescription = [
        addedRoles.size ? `+${[...addedRoles.values()].map((r) => r.name).join(", ")}` : null,
        removedRoles.size ? `-${[...removedRoles.values()].map((r) => r.name).join(", ")}` : null,
      ]
        .filter(Boolean)
        .join(" ");
      await logModuleEvent(newMember.guild, "member_update", `🔧 Roles updated for <@${newMember.id}>: ${changeDescription}`);
    }
  },
};

export default event;
