import { runJoinGuard } from "@bot/modules/automod/joinGuard";
import { listJoinRoles } from "@database/repositories/joinRoles";
import { sendWelcomeMessage } from "@bot/modules/welcome/dispatcher";
import { evaluateRoleConnectionsForMember } from "@bot/modules/roleconnections/evaluator";
import { logModuleEvent } from "@bot/modules/logging/logger";
import { addRoleIfAssignable } from "@bot/utils/roleAssignment";
import { BotEvent } from "@bot/handlers/eventHandler";

const event: BotEvent<"guildMemberAdd"> = {
  name: "guildMemberAdd",
  async execute(client, member) {
    if (!client.ownsGuild(member.guild.id)) return;

    const actioned = await runJoinGuard(member).catch((err) => {
      console.error("[joinGuard]", err);
      return false;
    });
    if (actioned) return;

    await logModuleEvent(member.guild, "member_join", `📥 <@${member.id}> (\`${member.user.tag}\`) joined the server.`);

    const roles = listJoinRoles(member.guild.id).filter((r) => (member.user.bot ? r.isBotRole : !r.isBotRole && !r.userId) || r.userId === member.id);
    const immediate: Promise<unknown>[] = [];
    for (const role of roles) {
      if (role.requiresRulesScreening && member.pending) continue;
      const apply = () => addRoleIfAssignable(member, role.roleId).catch(() => null);
      if (role.delaySeconds > 0) setTimeout(apply, role.delaySeconds * 1000);
      else immediate.push(apply());
    }
    await Promise.all(immediate);

    await sendWelcomeMessage(member, "join").catch((err) => console.error("[welcome:join]", err));
    await evaluateRoleConnectionsForMember(member).catch((err) => console.error("[roleConnections]", err));
  },
};

export default event;
