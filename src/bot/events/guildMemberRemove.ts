import { BotEvent } from "@bot/handlers/eventHandler";
import { sendWelcomeMessage } from "@bot/modules/welcome/dispatcher";
import { logModuleEvent } from "@bot/modules/logging/logger";
import { isIgnored } from "@database/repositories/logging";

const event: BotEvent<"guildMemberRemove"> = {
  name: "guildMemberRemove",
  async execute(client, member) {
    if (!client.ownsGuild(member.guild.id)) return;
    if (isIgnored(member.guild.id, "user", member.id)) return;

    await logModuleEvent(member.guild, "member_leave", `📤 <@${member.id}> (\`${member.user.tag}\`) left the server.`);
    await sendWelcomeMessage(member as any, "leave").catch((err) => console.error("[welcome:leave]", err));
  },
};

export default event;
