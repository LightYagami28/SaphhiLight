import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { setLoggingChannel, setLoggingChannelForAll, getLoggingConfig, addLoggingIgnore, removeLoggingIgnore } from "@database/repositories/logging";
import { LOG_CATEGORIES, parseChoice } from "@shared/constants";

const IGNORE_TARGET_TYPES = ["channel", "role", "user"] as const;
import { successEmbed, infoEmbed } from "@bot/utils/embeds";

const command: SlashOnlyCommand = {
  kind: "slash",
  category: "config",
  data: new SlashCommandBuilder()
    .setName("logging")
    .setDescription("Configure server logging")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub
        .setName("set")
        .setDescription("Set the log channel for one category")
        .addStringOption((o) => {
          o.setName("category").setDescription("Log category").setRequired(true);
          for (const cat of LOG_CATEGORIES) o.addChoices({ name: cat, value: cat });
          return o;
        })
        .addChannelOption((o) => o.setName("channel").setDescription("Channel to log to").setRequired(true))
        .addBooleanOption((o) => o.setName("enabled").setDescription("Enabled (default true)")),
    )
    .addSubcommand((sub) => sub.setName("setall").setDescription("Set one channel for every log category").addChannelOption((o) => o.setName("channel").setDescription("Channel").setRequired(true)))
    .addSubcommand((sub) => sub.setName("status").setDescription("View current logging configuration"))
    .addSubcommandGroup((group) =>
      group
        .setName("ignore")
        .setDescription("Exclude a target from logging")
        .addSubcommand((sub) =>
          sub
            .setName("add")
            .setDescription("Ignore a channel/role/user")
            .addStringOption((o) => o.setName("type").setDescription("Target type").setRequired(true).addChoices({ name: "channel", value: "channel" }, { name: "role", value: "role" }, { name: "user", value: "user" }))
            .addStringOption((o) => o.setName("id").setDescription("Target ID").setRequired(true)),
        )
        .addSubcommand((sub) =>
          sub
            .setName("remove")
            .setDescription("Stop ignoring a channel/role/user")
            .addStringOption((o) => o.setName("type").setDescription("Target type").setRequired(true).addChoices({ name: "channel", value: "channel" }, { name: "role", value: "role" }, { name: "user", value: "user" }))
            .addStringOption((o) => o.setName("id").setDescription("Target ID").setRequired(true)),
        ),
    ),
  async execute(interaction) {
    const guildId = interaction.guildId;
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();

    if (!group && sub === "set") {
      const category = parseChoice(LOG_CATEGORIES, interaction.options.getString("category", true), "Categoria log");
      const channel = interaction.options.getChannel("channel", true);
      const enabled = interaction.options.getBoolean("enabled") ?? true;
      setLoggingChannel(guildId, category, channel.id, enabled);
      await interaction.reply({ embeds: [successEmbed(`\`${category}\` will now log to ${channel}.`)] });
      return;
    }

    if (!group && sub === "setall") {
      const channel = interaction.options.getChannel("channel", true);
      setLoggingChannelForAll(guildId, channel.id);
      await interaction.reply({ embeds: [successEmbed(`All log categories now point to ${channel}.`)] });
      return;
    }

    if (!group && sub === "status") {
      const config = getLoggingConfig(guildId);
      const lines = Object.entries(config).map(([cat, v]) => {
        const target = v.enabled && v.channelId ? `<#${v.channelId}>` : "disabled";
        return `\`${cat}\`: ${target}`;
      });
      await interaction.reply({ embeds: [infoEmbed(lines.join("\n"))] });
      return;
    }

    if (group === "ignore") {
      const type = parseChoice(IGNORE_TARGET_TYPES, interaction.options.getString("type", true), "Tipo bersaglio");
      const id = interaction.options.getString("id", true);
      if (sub === "add") {
        addLoggingIgnore(guildId, type, id);
        await interaction.reply({ embeds: [successEmbed(`Now ignoring ${type} \`${id}\`.`)] });
      } else if (sub === "remove") {
        removeLoggingIgnore(guildId, type, id);
        await interaction.reply({ embeds: [successEmbed(`No longer ignoring ${type} \`${id}\`.`)] });
      }
    }
  },
};

export default command;
