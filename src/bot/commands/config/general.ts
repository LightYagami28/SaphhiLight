import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { getGuildConfig, updateGuildConfig, clearErrorLog, clearAllErrorLogs, listErrorLogs, createBackup } from "@database/repositories/guildConfig";
import { successEmbed, infoEmbed, errorEmbed } from "@bot/utils/embeds";

const command: SlashOnlyCommand = {
  kind: "slash",
  category: "config",
  data: new SlashCommandBuilder()
    .setName("general")
    .setDescription("General bot settings for this server")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub
        .setName("update")
        .setDescription("Update general settings")
        .addStringOption((o) => o.setName("dateformat").setDescription("e.g. DD/MM/YYYY - HH:mm"))
        .addStringOption((o) => o.setName("durationlanguage").setDescription("ISO 639-1 code, e.g. en, de"))
        .addBooleanOption((o) => o.setName("deletedataonkick").setDescription("Instantly delete data when the bot is kicked")),
    )
    .addSubcommandGroup((group) =>
      group
        .setName("managerrole")
        .setDescription("Roles with full Sapphire management access")
        .addSubcommand((sub) => sub.setName("add").setDescription("Add a manager role").addRoleOption((o) => o.setName("role").setDescription("Role").setRequired(true)))
        .addSubcommand((sub) => sub.setName("remove").setDescription("Remove a manager role").addRoleOption((o) => o.setName("role").setDescription("Role").setRequired(true)))
        .addSubcommand((sub) => sub.setName("list").setDescription("List manager roles")),
    )
    .addSubcommandGroup((group) =>
      group
        .setName("errorlog")
        .setDescription("View or clear the error log")
        .addSubcommand((sub) => sub.setName("view").setDescription("View recent errors"))
        .addSubcommand((sub) => sub.setName("clear").setDescription("Clear all errors")),
    )
    .addSubcommand((sub) => sub.setName("backup").setDescription("Create a manual config backup")),
  async execute(interaction) {
    const guildId = interaction.guildId;
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();

    if (!group && sub === "update") {
      const dateFormat = interaction.options.getString("dateformat");
      const durationLanguage = interaction.options.getString("durationlanguage");
      const deleteDataOnKick = interaction.options.getBoolean("deletedataonkick");
      const updated = updateGuildConfig(guildId, {
        ...(dateFormat ? { dateFormat } : {}),
        ...(durationLanguage ? { durationLanguage } : {}),
        ...(deleteDataOnKick !== null ? { deleteDataOnKick: deleteDataOnKick! } : {}),
      });
      await interaction.reply({ embeds: [successEmbed(`Settings updated. Date format: \`${updated.dateFormat}\`, language: \`${updated.durationLanguage}\`.`)] });
      return;
    }

    if (!group && sub === "backup") {
      const id = createBackup(guildId, getGuildConfig(guildId));
      await interaction.reply({ embeds: [successEmbed(`Backup #${id} created.`)] });
      return;
    }

    if (group === "managerrole") {
      const config = getGuildConfig(guildId);
      if (sub === "add") {
        const role = interaction.options.getRole("role", true);
        updateGuildConfig(guildId, { managerRoleIds: [...new Set([...config.managerRoleIds, role.id])] });
        await interaction.reply({ embeds: [successEmbed(`Added ${role} as a manager role.`)] });
      } else if (sub === "remove") {
        const role = interaction.options.getRole("role", true);
        updateGuildConfig(guildId, { managerRoleIds: config.managerRoleIds.filter((id) => id !== role.id) });
        await interaction.reply({ embeds: [successEmbed(`Removed ${role} as a manager role.`)] });
      } else if (sub === "list") {
        await interaction.reply({ embeds: [infoEmbed(config.managerRoleIds.length ? config.managerRoleIds.map((id) => `<@&${id}>`).join(" ") : "No manager roles configured.")] });
      }
      return;
    }

    if (group === "errorlog") {
      if (sub === "view") {
        const logs = listErrorLogs(guildId, 10) as any[];
        if (!logs.length) return void interaction.reply({ embeds: [infoEmbed("No errors logged.")], ephemeral: true });
        await interaction.reply({ embeds: [infoEmbed(logs.map((l) => `\`#${l.id}\` ${l.message} (${l.created_at})`).join("\n"))], ephemeral: true });
      } else if (sub === "clear") {
        clearAllErrorLogs(guildId);
        await interaction.reply({ embeds: [successEmbed("Error log cleared.")], ephemeral: true });
      }
      return;
    }
  },
};

export default command;
