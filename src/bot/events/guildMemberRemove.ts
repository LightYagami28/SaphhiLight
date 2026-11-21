import { sendWelcomeMessage } from "@bot/modules/welcome/dispatcher";
import { logModuleEvent } from "@bot/modules/logging/logger";
import { isIgnored } from "@database/repositories/logging";
import { BotEvent } from "@bot/handlers/eventHandler";

const event: BotEvent<"guildMemberRemove"> = {
  name: "guildMemberRemove",
  async execute(client, member) {
    if (!client.ownsGuild(member.guild.id)) return;
    if (isIgnored(member.guild.id, "user", member.id)) return;

    await logModuleEvent(member.guild, "member_leave", `📤 <@${member.id}> (\`${member.user.tag}\`) left the server.`);
    const fullMember = member.partial ? await member.fetch().catch(() => null) : member;
    if (!fullMember) return;
    await sendWelcomeMessage(fullMember, "leave").catch((err) => console.error("[welcome:leave]", err));
  },
};

export default event;
