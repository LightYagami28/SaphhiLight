import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { createWelcomeMessage, listWelcomeMessages, updateWelcomeMessage, deleteWelcomeMessage } from "@database/repositories/welcome";
import { WELCOME_MESSAGE_TYPES, parseChoice } from "@shared/constants";
import { successEmbed, infoEmbed, errorEmbed } from "@bot/utils/embeds";

const command: SlashOnlyCommand = {
  kind: "slash",
  category: "config",
  data: new SlashCommandBuilder()
    .setName("welcome")
    .setDescription("Configure join/leave/boost/role welcome messages")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub
        .setName("create")
        .setDescription("Create a welcome message")
        .addStringOption((o) => {
          o.setName("type").setDescription("Trigger type").setRequired(true);
          for (const t of WELCOME_MESSAGE_TYPES) o.addChoices({ name: t, value: t });
          return o;
        })
        .addStringOption((o) => o.setName("text").setDescription("Message text (supports ${user}, ${server}, ${membercount}, etc.)").setRequired(true))
        .addChannelOption((o) => o.setName("channel").setDescription("Channel to send in (omit for DM)"))
        .addBooleanOption((o) => o.setName("dm").setDescription("Send as a DM instead of a channel message")),
    )
    .addSubcommand((sub) => sub.setName("list").setDescription("List configured welcome messages").addStringOption((o) => {
      o.setName("type").setDescription("Filter by type");
      for (const t of WELCOME_MESSAGE_TYPES) o.addChoices({ name: t, value: t });
      return o;
    }))
    .addSubcommand((sub) => sub.setName("delete").setDescription("Delete a welcome message").addIntegerOption((o) => o.setName("id").setDescription("Message ID").setRequired(true)))
    .addSubcommand((sub) =>
      sub
        .setName("toggle")
        .setDescription("Enable/disable a welcome message")
        .addIntegerOption((o) => o.setName("id").setDescription("Message ID").setRequired(true))
        .addBooleanOption((o) => o.setName("enabled").setDescription("Enabled?").setRequired(true)),
    ),
  async execute(interaction) {
    const guildId = interaction.guildId;
    const sub = interaction.options.getSubcommand();

    if (sub === "create") {
      const type = parseChoice(WELCOME_MESSAGE_TYPES, interaction.options.getString("type", true), "Tipo messaggio");
      const text = interaction.options.getString("text", true);
      const channel = interaction.options.getChannel("channel");
      const isDm = interaction.options.getBoolean("dm") ?? !channel;

      const created = createWelcomeMessage({
        guildId,
        type,
        channelId: channel?.id ?? null,
        isDm,
        content: { text },
        groupId: null,
        weight: 1,
        settings: {},
        enabled: true,
      });
      await interaction.reply({ embeds: [successEmbed(`Welcome message created (ID \`${created.id}\`).`)] });
      return;
    }

    if (sub === "list") {
      const rawType = interaction.options.getString("type");
      const type = rawType ? parseChoice(WELCOME_MESSAGE_TYPES, rawType, "Tipo messaggio") : undefined;
      const messages = listWelcomeMessages(guildId, type);
      if (!messages.length) return void interaction.reply({ embeds: [infoEmbed("No welcome messages configured.")] });
      const describe = (m: (typeof messages)[number]) => {
        const where = m.isDm ? "DM" : `<#${m.channelId}>`;
        return `\`#${m.id}\` [${m.type}] ${m.enabled ? "" : "*(disabled)* "}${where} - ${m.content.text?.slice(0, 60) ?? ""}`;
      };
      await interaction.reply({ embeds: [infoEmbed(messages.map(describe).join("\n"))] });
      return;
    }

    if (sub === "delete") {
      const ok = deleteWelcomeMessage(guildId, interaction.options.getInteger("id", true));
      await interaction.reply({ embeds: [ok ? successEmbed("Deleted.") : errorEmbed("Not found.")] });
      return;
    }

    if (sub === "toggle") {
      const updated = updateWelcomeMessage(guildId, interaction.options.getInteger("id", true), { enabled: interaction.options.getBoolean("enabled", true) });
      const state = updated?.enabled ? "enabled" : "disabled";
      await interaction.reply({ embeds: [updated ? successEmbed(`Message ${state}.`) : errorEmbed("Not found.")] });
    }
  },
};

export default command;
