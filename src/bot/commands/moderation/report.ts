import { SlashCommandBuilder } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { createReport, listReports, updateReportStatus } from "@database/repositories/moderation";
import { getModSettings } from "@database/repositories/moderation";
import { successEmbed, errorEmbed, infoEmbed } from "@bot/utils/embeds";
import { isServerManager } from "@bot/utils/permissions";

const command: SlashOnlyCommand = {
  kind: "slash",
  category: "moderation",
  data: new SlashCommandBuilder()
    .setName("report")
    .setDescription("Report a user to the moderation team")
    .addSubcommand((sub) =>
      sub
        .setName("submit")
        .setDescription("Submit a report about a user")
        .addUserOption((o) => o.setName("user").setDescription("User to report").setRequired(true))
        .addStringOption((o) => o.setName("reason").setDescription("Why are you reporting them?").setRequired(true)),
    )
    .addSubcommand((sub) => sub.setName("list").setDescription("List pending reports (moderators only)")),
  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === "submit") {
      const target = interaction.options.getUser("user", true);
      const reason = interaction.options.getString("reason", true);
      const id = createReport(interaction.guildId, interaction.user.id, target.id, reason);

      const settings = getModSettings(interaction.guildId);
      if (settings.reportChannelId) {
        const channel = await interaction.guild.channels.fetch(settings.reportChannelId).catch(() => null);
        if (channel?.isTextBased()) {
          await channel.send({ embeds: [infoEmbed(`📋 **Report #${id}**\nReporter: <@${interaction.user.id}>\nTarget: <@${target.id}>\nReason: ${reason}`)] });
        }
      }
      await interaction.reply({ embeds: [successEmbed("Your report has been submitted.")], ephemeral: true });
      return;
    }

    if (sub === "list") {
      if (!isServerManager(interaction.member)) {
        await interaction.reply({ embeds: [errorEmbed("You do not have permission to view reports.")], ephemeral: true });
        return;
      }
      const reports = listReports(interaction.guildId, "pending") as any[];
      if (!reports.length) return void interaction.reply({ embeds: [infoEmbed("No pending reports.")], ephemeral: true });
      const lines = reports.map((r) => `**#${r.id}** <@${r.reporter_id}> reported <@${r.target_id}>: ${r.reason}`);
      await interaction.reply({ embeds: [infoEmbed(lines.join("\n"))], ephemeral: true });
      return;
    }
  },
};

export default command;
