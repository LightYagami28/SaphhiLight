import { BotEvent } from "@bot/handlers/eventHandler";
import { logModuleEvent } from "@bot/modules/logging/logger";

const event: BotEvent<"voiceStateUpdate"> = {
  name: "voiceStateUpdate",
  async execute(client, oldState, newState) {
    const guild = newState.guild;
    if (!client.ownsGuild(guild.id)) return;
    const member = newState.member;
    if (!member) return;

    if (!oldState.channelId && newState.channelId) {
      await logModuleEvent(guild, "voice_state", `🔊 <@${member.id}> joined voice channel <#${newState.channelId}>.`);
    } else if (oldState.channelId && !newState.channelId) {
      await logModuleEvent(guild, "voice_state", `🔇 <@${member.id}> left voice channel <#${oldState.channelId}>.`);
    } else if (oldState.channelId !== newState.channelId) {
      await logModuleEvent(guild, "voice_state", `🔀 <@${member.id}> moved voice channels: <#${oldState.channelId}> → <#${newState.channelId}>.`);
    }
  },
};

export default event;
