import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { createAppealForm, listAppealForms, updateAppealForm, deleteAppealForm } from "@database/repositories/appeals";
import { successEmbed, infoEmbed, errorEmbed } from "@bot/utils/embeds";
import { env } from "@shared/env";

const command: SlashOnlyCommand = {
  kind: "slash",
  category: "config",
  data: new SlashCommandBuilder()
    .setName("appealform")
    .setDescription("Manage punishment appeal forms")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub
        .setName("create")
        .setDescription("Create an appeal form")
        .addStringOption((o) => o.setName("name").setDescription("Form name").setRequired(true))
        .addStringOption((o) => o.setName("description").setDescription("Shown to users submitting an appeal"))
        .addChannelOption((o) => o.setName("channel").setDescription("Channel to post new submissions in"))
        .addBooleanOption((o) => o.setName("requirespunishment").setDescription("Require the user to have an active case (default true)")),
    )
    .addSubcommand((sub) =>
      sub.setName("publish").setDescription("Publish/unpublish a form").addIntegerOption((o) => o.setName("id").setDescription("Form ID").setRequired(true)).addBooleanOption((o) => o.setName("published").setDescription("Published?").setRequired(true)),
    )
    .addSubcommand((sub) => sub.setName("list").setDescription("List appeal forms"))
    .addSubcommand((sub) => sub.setName("delete").setDescription("Delete a form").addIntegerOption((o) => o.setName("id").setDescription("Form ID").setRequired(true))),
  async execute(interaction) {
    const guildId = interaction.guildId;
    const sub = interaction.options.getSubcommand();

    if (sub === "create") {
      const form = createAppealForm({
        guildId,
        name: interaction.options.getString("name", true),
        description: interaction.options.getString("description"),
        iconUrl: null,
        requiresPunishment: interaction.options.getBoolean("requirespunishment") ?? true,
        blockAfterRejectCount: 3,
        channelId: interaction.options.getChannel("channel")?.id ?? null,
        createThread: false,
        sections: [
          { id: "reason", type: "long_paragraph", label: "Why should this punishment be reversed?", required: true },
        ],
        published: false,
      });
      const link = `${env.dashboardBaseUrl}/appeal/${guildId}/${form.id}`;
      await interaction.reply({ embeds: [successEmbed(`Form **${form.name}** created (ID \`${form.id}\`). Publish it, then share: ${link}`)] });
      return;
    }

    if (sub === "publish") {
      const updated = updateAppealForm(interaction.options.getInteger("id", true), { published: interaction.options.getBoolean("published", true) });
      const state = updated?.published ? "published" : "unpublished";
      await interaction.reply({ embeds: [updated ? successEmbed(`Form ${state}.`) : errorEmbed("Not found.")] });
      return;
    }

    if (sub === "list") {
      const forms = listAppealForms(guildId);
      if (!forms.length) return void interaction.reply({ embeds: [infoEmbed("No appeal forms configured.")] });
      await interaction.reply({ embeds: [infoEmbed(forms.map((f) => `\`#${f.id}\` **${f.name}** ${f.published ? "(published)" : "(draft)"}`).join("\n"))] });
      return;
    }

    if (sub === "delete") {
      const ok = deleteAppealForm(interaction.options.getInteger("id", true));
      await interaction.reply({ embeds: [ok ? successEmbed("Deleted.") : errorEmbed("Not found.")] });
    }
  },
};

export default command;
