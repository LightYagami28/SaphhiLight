import { ActivityType, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { getBrandingConfig, updateBrandingConfig } from "@database/repositories/branding";
import { encryptSecret } from "@shared/crypto";
import { successEmbed, infoEmbed, errorEmbed } from "@bot/utils/embeds";

const TOKEN_SHAPE_RE = /^[\w-]{20,}\.[\w-]{6,}\.[\w-]{20,}$/;

const command: SlashOnlyCommand = {
  kind: "slash",
  category: "config",
  data: new SlashCommandBuilder()
    .setName("branding")
    .setDescription("Custom Branding - run this server on your own dedicated bot instance")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) => sub.setName("status").setDescription("View your Custom Branding subscription status"))
    .addSubcommand((sub) =>
      sub
        .setName("settoken")
        .setDescription("Attach your own bot token (requires an active subscription; see the dashboard to subscribe)")
        .addStringOption((o) => o.setName("token").setDescription("Bot token from the Discord Developer Portal").setRequired(true)),
    )
    .addSubcommand((sub) =>
      sub
        .setName("setidentity")
        .setDescription("Set your branded bot's status text (requires an active branded instance)")
        .addStringOption((o) => o.setName("statustext").setDescription("Custom status text")),
    ),
  async execute(interaction) {
    const guildId = interaction.guildId;
    const sub = interaction.options.getSubcommand();

    if (sub === "status") {
      const branding = getBrandingConfig(guildId);
      await interaction.reply({
        embeds: [
          infoEmbed(
            `**Status:** ${branding.status}\n**Tier:** ${branding.tier ?? "None"}\n**Bot attached:** ${branding.assignedTokenRef ? "Yes" : "No"}\n\nManage your subscription from the web dashboard's Custom Branding tab.`,
          ),
        ],
        ephemeral: true,
      });
      return;
    }

    if (sub === "settoken") {
      const branding = getBrandingConfig(guildId);
      if (branding.status !== "active") {
        await interaction.reply({ embeds: [errorEmbed("Custom Branding is not active for this server yet. Subscribe from the web dashboard first.")], ephemeral: true });
        return;
      }
      const token = interaction.options.getString("token", true).trim();
      if (!TOKEN_SHAPE_RE.test(token)) {
        await interaction.reply({ embeds: [errorEmbed("That doesn't look like a valid Discord bot token.")], ephemeral: true });
        return;
      }
      updateBrandingConfig(guildId, { assignedTokenRef: encryptSecret(token) });
      await interaction.reply({
        embeds: [successEmbed("Token saved and encrypted. Restart the bot process (or wait for the next scheduled restart) to bring your branded instance online.")],
        ephemeral: true,
      });
      return;
    }

    if (sub === "setidentity") {
      const branding = getBrandingConfig(guildId);
      if (branding.status !== "active" || !branding.assignedTokenRef) {
        await interaction.reply({ embeds: [errorEmbed("No active branded instance for this server.")], ephemeral: true });
        return;
      }
      const statusText = interaction.options.getString("statustext");
      updateBrandingConfig(guildId, { botStatusText: statusText });

      const { getActiveClients } = await import("@bot/runner");
      const client = getActiveClients().find((c) => c.isBranded && c.brandedGuildIds?.has(guildId));
      if (client && statusText) {
        client.user?.setPresence({ activities: [{ name: statusText, type: ActivityType.Custom }] });
      }
      await interaction.reply({ embeds: [successEmbed("Identity updated.")], ephemeral: true });
      return;
    }
  },
};

export default command;
