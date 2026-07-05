import { PermissionsBitField } from "discord.js";
import { BotEvent } from "@bot/handlers/eventHandler";
import { SlashContext } from "@bot/structures/context";
import { checkCooldown } from "@bot/utils/cooldowns";
import { isOwner, isServerManager } from "@bot/utils/permissions";
import { getDefaultCommandSettings } from "@database/repositories/commands";
import { errorEmbed } from "@bot/utils/embeds";

const event: BotEvent<"interactionCreate"> = {
  name: "interactionCreate",
  async execute(client, interaction) {
    if (!interaction.inCachedGuild()) return;
    if (!client.ownsGuild(interaction.guildId)) return;

    if (interaction.isChatInputCommand()) {
      const command = client.commands.get(interaction.commandName);
      if (!command) return;

      if (command.ownerOnly && !isOwner(interaction.user.id)) {
        await interaction.reply({ embeds: [errorEmbed("This command is restricted to the bot owner.")], ephemeral: true });
        return;
      }

      if (
        command.kind === "simple" &&
        command.requiredPermissions?.length &&
        !isServerManager(interaction.member) &&
        !interaction.member.permissions.has(new PermissionsBitField(command.requiredPermissions))
      ) {
        await interaction.reply({ embeds: [errorEmbed("You do not have permission to use this command.")], ephemeral: true });
        return;
      }

      const settings = getDefaultCommandSettings(interaction.guildId, interaction.commandName);
      if (!settings.enabled) {
        await interaction.reply({ embeds: [errorEmbed("This command is disabled on this server.")], ephemeral: true });
        return;
      }
      if (settings.roleRestrict.length && !interaction.member.roles.cache.some((r) => settings.roleRestrict.includes(r.id)) && !isServerManager(interaction.member)) {
        await interaction.reply({ embeds: [errorEmbed("You do not have a role allowed to use this command.")], ephemeral: true });
        return;
      }
      if (settings.channelRestrict.length && !settings.channelRestrict.includes(interaction.channelId)) {
        await interaction.reply({ embeds: [errorEmbed("This command cannot be used in this channel.")], ephemeral: true });
        return;
      }
      const cooldown = checkCooldown(client, interaction.commandName, interaction.user.id, settings.cooldownSeconds);
      if (cooldown > 0) {
        await interaction.reply({ embeds: [errorEmbed(`Please wait ${cooldown}s before using this again.`)], ephemeral: true });
        return;
      }

      try {
        if (command.kind === "slash") {
          await command.execute(interaction);
        } else {
          await command.execute(new SlashContext(interaction));
        }
      } catch (err) {
        console.error(`[command:${interaction.commandName}]`, err);
        const payload = { embeds: [errorEmbed("Something went wrong running that command.")], ephemeral: true };
        if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
        else await interaction.reply(payload);
      }
      return;
    }

    if (interaction.isButton() || interaction.isStringSelectMenu()) {
      const { handleComponentInteraction } = await import("@bot/modules/componentRouter");
      await handleComponentInteraction(interaction).catch((err) => console.error("[component]", err));
    }
  },
};

export default event;
