import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { addPrefix, removePrefix, getPrefixes } from "@database/repositories/guildConfig";
import { successEmbed, infoEmbed } from "@bot/utils/embeds";

const command: SlashOnlyCommand = {
  kind: "slash",
  category: "utility",
  data: new SlashCommandBuilder()
    .setName("prefix")
    .setDescription("Manage the bot's text-command prefixes")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) => sub.setName("add").setDescription("Add a prefix").addStringOption((o) => o.setName("prefix").setDescription("New prefix").setRequired(true)))
    .addSubcommand((sub) => sub.setName("remove").setDescription("Remove a prefix").addStringOption((o) => o.setName("prefix").setDescription("Prefix to remove").setRequired(true)))
    .addSubcommand((sub) => sub.setName("list").setDescription("List current prefixes")),
  async execute(interaction) {
    const guildId = interaction.guildId;
    const sub = interaction.options.getSubcommand();
    if (sub === "add") {
      addPrefix(guildId, interaction.options.getString("prefix", true));
      await interaction.reply({ embeds: [successEmbed("Prefix added.")] });
    } else if (sub === "remove") {
      removePrefix(guildId, interaction.options.getString("prefix", true));
      await interaction.reply({ embeds: [successEmbed("Prefix removed.")] });
    } else {
      await interaction.reply({ embeds: [infoEmbed(getPrefixes(guildId).map((p) => `\`${p}\``).join(", "))] });
    }
  },
};

export default command;
