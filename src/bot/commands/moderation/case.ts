import { EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import * as ModRepo from "@database/repositories/moderation";
import { successEmbed, errorEmbed, infoEmbed, COLORS } from "@bot/utils/embeds";
import { unwarnCase } from "@bot/modules/moderation/caseManager";

function caseEmbed(c: NonNullable<ReturnType<typeof ModRepo.getCaseByNumber>>): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(COLORS.info)
    .setTitle(`Case #${c.caseNumber} - ${c.type.toUpperCase()}`)
    .addFields(
      { name: "User", value: `<@${c.userId}>`, inline: true },
      { name: "Moderator", value: `<@${c.moderatorId}>`, inline: true },
      { name: "Active", value: c.active ? "Yes" : "No", inline: true },
      { name: "Reason", value: c.reason ?? "No reason provided" },
    )
    .setTimestamp(new Date(c.createdAt));
}

const command: SlashOnlyCommand = {
  kind: "slash",
  category: "moderation",
  data: new SlashCommandBuilder()
    .setName("case")
    .setDescription("Manage moderation cases")
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addSubcommand((sub) =>
      sub
        .setName("info")
        .setDescription("View a single case")
        .addIntegerOption((o) => o.setName("number").setDescription("Case number").setRequired(true)),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("List cases for a user")
        .addUserOption((o) => o.setName("user").setDescription("Filter by user"))
        .addStringOption((o) =>
          o
            .setName("type")
            .setDescription("Filter by type")
            .addChoices({ name: "warn", value: "warn" }, { name: "mute", value: "mute" }, { name: "kick", value: "kick" }, { name: "ban", value: "ban" }),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("update")
        .setDescription("Update a case's reason")
        .addIntegerOption((o) => o.setName("number").setDescription("Case number").setRequired(true))
        .addStringOption((o) => o.setName("reason").setDescription("New reason").setRequired(true)),
    )
    .addSubcommand((sub) =>
      sub
        .setName("close")
        .setDescription("Mark a case as closed")
        .addIntegerOption((o) => o.setName("number").setDescription("Case number").setRequired(true)),
    )
    .addSubcommand((sub) =>
      sub
        .setName("delete")
        .setDescription("Permanently delete a case")
        .addIntegerOption((o) => o.setName("number").setDescription("Case number").setRequired(true)),
    )
    .addSubcommand((sub) =>
      sub
        .setName("note")
        .setDescription("Add a moderator note to a case")
        .addIntegerOption((o) => o.setName("number").setDescription("Case number").setRequired(true))
        .addStringOption((o) => o.setName("note").setDescription("Note content").setRequired(true)),
    )
    .addSubcommand((sub) =>
      sub
        .setName("unwarn")
        .setDescription("Revoke a warn case")
        .addIntegerOption((o) => o.setName("number").setDescription("Case number").setRequired(true)),
    ),
  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;

    if (sub === "info") {
      const number = interaction.options.getInteger("number", true);
      const c = ModRepo.getCaseByNumber(guildId, number);
      if (!c) return void interaction.reply({ embeds: [errorEmbed(`No case #${number} found.`)], ephemeral: true });
      await interaction.reply({ embeds: [caseEmbed(c)] });
      return;
    }

    if (sub === "list") {
      const user = interaction.options.getUser("user");
      const type = interaction.options.getString("type") as any;
      const cases = ModRepo.listCases(guildId, { userId: user?.id, type }, 15);
      if (!cases.length) return void interaction.reply({ embeds: [infoEmbed("No cases found.")] });
      const lines = cases.map((c) => `**#${c.caseNumber}** \`${c.type}\` <@${c.userId}> - ${c.reason ?? "No reason"}`);
      await interaction.reply({ embeds: [infoEmbed(lines.join("\n"))] });
      return;
    }

    if (sub === "update") {
      const number = interaction.options.getInteger("number", true);
      const reason = interaction.options.getString("reason", true);
      const updated = ModRepo.updateCase(guildId, number, { reason });
      if (!updated) return void interaction.reply({ embeds: [errorEmbed("Case not found.")], ephemeral: true });
      await interaction.reply({ embeds: [successEmbed(`Case #${number} updated.`)] });
      return;
    }

    if (sub === "close") {
      const number = interaction.options.getInteger("number", true);
      const updated = ModRepo.updateCase(guildId, number, { closed: true, active: false });
      if (!updated) return void interaction.reply({ embeds: [errorEmbed("Case not found.")], ephemeral: true });
      await interaction.reply({ embeds: [successEmbed(`Case #${number} closed.`)] });
      return;
    }

    if (sub === "delete") {
      const number = interaction.options.getInteger("number", true);
      const deleted = ModRepo.deleteCase(guildId, number);
      if (!deleted) return void interaction.reply({ embeds: [errorEmbed("Case not found.")], ephemeral: true });
      await interaction.reply({ embeds: [successEmbed(`Case #${number} deleted.`)] });
      return;
    }

    if (sub === "note") {
      const number = interaction.options.getInteger("number", true);
      const note = interaction.options.getString("note", true);
      const updated = ModRepo.addCaseNote(guildId, number, interaction.user.id, note);
      if (!updated) return void interaction.reply({ embeds: [errorEmbed("Case not found.")], ephemeral: true });
      await interaction.reply({ embeds: [successEmbed(`Note added to case #${number}.`)] });
      return;
    }

    if (sub === "unwarn") {
      const number = interaction.options.getInteger("number", true);
      const result = await unwarnCase(interaction.guild, number);
      if (!result.ok) return void interaction.reply({ embeds: [errorEmbed(result.error!)], ephemeral: true });
      await interaction.reply({ embeds: [successEmbed(`Case #${number} revoked.`)] });
      return;
    }
  },
};

export default command;
