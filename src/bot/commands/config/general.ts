import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { getGuildConfig, updateGuildConfig, clearAllErrorLogs, listErrorLogs, createBackup } from "@database/repositories/guildConfig";
import { successEmbed, infoEmbed } from "@bot/utils/embeds";

type Interaction = Parameters<SlashOnlyCommand["execute"]>[0];

async function update(interaction: Interaction): Promise<void> {
  const o = interaction.options;
  const dateFormat = o.getString("dateformat");
  const durationLanguage = o.getString("durationlanguage");
  const deleteDataOnKick = o.getBoolean("deletedataonkick");
  const updated = updateGuildConfig(interaction.guildId, {
    ...(dateFormat ? { dateFormat } : {}),
    ...(durationLanguage ? { durationLanguage } : {}),
    ...(deleteDataOnKick === null ? {} : { deleteDataOnKick }),
  });
  await interaction.reply({ embeds: [successEmbed(`Settings updated. Date format: \`${updated.dateFormat}\`, language: \`${updated.durationLanguage}\`.`)] });
}

async function backup(interaction: Interaction): Promise<void> {
  const id = createBackup(interaction.guildId, getGuildConfig(interaction.guildId));
  await interaction.reply({ embeds: [successEmbed(`Backup #${id} created.`)] });
}

async function managerAdd(interaction: Interaction): Promise<void> {
  const role = interaction.options.getRole("role", true);
  const config = getGuildConfig(interaction.guildId);
  updateGuildConfig(interaction.guildId, { managerRoleIds: [...new Set([...config.managerRoleIds, role.id])] });
  await interaction.reply({ embeds: [successEmbed(`Added ${role} as a manager role.`)] });
}

async function managerRemove(interaction: Interaction): Promise<void> {
  const role = interaction.options.getRole("role", true);
  const config = getGuildConfig(interaction.guildId);
  updateGuildConfig(interaction.guildId, { managerRoleIds: config.managerRoleIds.filter((id) => id !== role.id) });
  await interaction.reply({ embeds: [successEmbed(`Removed ${role} as a manager role.`)] });
}

async function managerList(interaction: Interaction): Promise<void> {
  const ids = getGuildConfig(interaction.guildId).managerRoleIds;
  const text = ids.length ? ids.map((id) => `<@&${id}>`).join(" ") : "No manager roles configured.";
  await interaction.reply({ embeds: [infoEmbed(text)] });
}

async function errorLogView(interaction: Interaction): Promise<void> {
  const logs = listErrorLogs(interaction.guildId, 10) as any[];
  const text = logs.length ? logs.map((l) => `\`#${l.id}\` ${l.message} (${l.created_at})`).join("\n") : "No errors logged.";
  await interaction.reply({ embeds: [infoEmbed(text)], ephemeral: true });
}

async function errorLogClear(interaction: Interaction): Promise<void> {
  clearAllErrorLogs(interaction.guildId);
  await interaction.reply({ embeds: [successEmbed("Error log cleared.")], ephemeral: true });
}

const handlers: Record<string, (interaction: Interaction) => Promise<void>> = {
  "null:update": update,
  "null:backup": backup,
  "managerrole:add": managerAdd,
  "managerrole:remove": managerRemove,
  "managerrole:list": managerList,
  "errorlog:view": errorLogView,
  "errorlog:clear": errorLogClear,
};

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
    const key = `${interaction.options.getSubcommandGroup(false)}:${interaction.options.getSubcommand()}`;
    await handlers[key]?.(interaction);
  },
};

export default command;
