import { ChatInputCommandInteraction, PermissionsBitField } from "discord.js";
import { BotEvent } from "@bot/handlers/eventHandler";
import { BotCommand } from "@bot/structures/command";
import { SlashContext } from "@bot/structures/context";
import { checkCooldown } from "@bot/utils/cooldowns";
import { isOwner, isServerManager } from "@bot/utils/permissions";
import { getDefaultCommandSettings } from "@database/repositories/commands";
import { errorEmbed } from "@bot/utils/embeds";

type GuildCommandInteraction = ChatInputCommandInteraction<"cached">;

function missingPermission(command: BotCommand, interaction: GuildCommandInteraction): boolean {
  return (
    command.kind === "simple" &&
    !!command.requiredPermissions?.length &&
    !isServerManager(interaction.member) &&
    !interaction.member.permissions.has(new PermissionsBitField(command.requiredPermissions))
  );
}

function lacksAllowedRole(interaction: GuildCommandInteraction, roleRestrict: string[]): boolean {
  if (!roleRestrict.length) return false;
  return !interaction.member.roles.cache.some((r) => roleRestrict.includes(r.id)) && !isServerManager(interaction.member);
}

/** Returns the reason a command invocation must be refused, or null when it may run. */
function commandDenial(client: Parameters<BotEvent<"interactionCreate">["execute"]>[0], command: BotCommand, interaction: GuildCommandInteraction): string | null {
  if (command.ownerOnly && !isOwner(interaction.user.id)) return "This command is restricted to the bot owner.";
  if (missingPermission(command, interaction)) return "You do not have permission to use this command.";

  const settings = getDefaultCommandSettings(interaction.guildId, interaction.commandName);
  if (!settings.enabled) return "This command is disabled on this server.";
  if (lacksAllowedRole(interaction, settings.roleRestrict)) return "You do not have a role allowed to use this command.";
  if (settings.channelRestrict.length && !settings.channelRestrict.includes(interaction.channelId)) return "This command cannot be used in this channel.";

  const cooldown = checkCooldown(client, interaction.commandName, interaction.user.id, settings.cooldownSeconds);
  return cooldown > 0 ? `Please wait ${cooldown}s before using this again.` : null;
}

async function runCommand(command: BotCommand, interaction: GuildCommandInteraction): Promise<void> {
  try {
    if (command.kind === "slash") await command.execute(interaction);
    else await command.execute(new SlashContext(interaction));
  } catch (err) {
    console.error(`[command:${interaction.commandName}]`, err);
    const payload = { embeds: [errorEmbed("Something went wrong running that command.")], ephemeral: true };
    if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
    else await interaction.reply(payload);
  }
}

const event: BotEvent<"interactionCreate"> = {
  name: "interactionCreate",
  async execute(client, interaction) {
    if (!interaction.inCachedGuild()) return;
    if (!client.ownsGuild(interaction.guildId)) return;

    if (interaction.isChatInputCommand()) {
      const command = client.commands.get(interaction.commandName);
      if (!command) return;
      const denial = commandDenial(client, command, interaction);
      if (denial) {
        await interaction.reply({ embeds: [errorEmbed(denial)], ephemeral: true });
        return;
      }
      await runCommand(command, interaction);
      return;
    }

    if (interaction.isButton() || interaction.isStringSelectMenu()) {
      const { handleComponentInteraction } = await import("@bot/modules/componentRouter");
      await handleComponentInteraction(interaction).catch((err) => console.error("[component]", err));
    }
  },
};

export default event;
