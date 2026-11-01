import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { listSubmissions, getSubmission, resolveSubmission, blockUser, countRejectedSubmissions, getAppealForm } from "@database/repositories/appeals";
import { successEmbed, infoEmbed, errorEmbed } from "@bot/utils/embeds";

const command: SlashOnlyCommand = {
  kind: "slash",
  category: "moderation",
  data: new SlashCommandBuilder()
    .setName("appeals")
    .setDescription("Review punishment appeal submissions")
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addSubcommand((sub) => sub.setName("list").setDescription("List pending appeal submissions"))
    .addSubcommand((sub) =>
      sub
        .setName("accept")
        .setDescription("Accept an appeal")
        .addIntegerOption((o) => o.setName("id").setDescription("Submission ID").setRequired(true))
        .addStringOption((o) => o.setName("reason").setDescription("Reason shown to the user")),
    )
    .addSubcommand((sub) =>
      sub
        .setName("reject")
        .setDescription("Reject an appeal")
        .addIntegerOption((o) => o.setName("id").setDescription("Submission ID").setRequired(true))
        .addStringOption((o) => o.setName("reason").setDescription("Reason shown to the user")),
    ),
  async execute(interaction) {
    const guildId = interaction.guildId;
    const sub = interaction.options.getSubcommand();

    if (sub === "list") {
      const submissions = listSubmissions(guildId, "pending");
      if (!submissions.length) return void interaction.reply({ embeds: [infoEmbed("No pending appeals.")], ephemeral: true });
      await interaction.reply({
        embeds: [infoEmbed(submissions.map((s) => `\`#${s.id}\` <@${s.userId}> - ${Object.values(s.answers)[0]?.toString().slice(0, 80) ?? ""}`).join("\n"))],
        ephemeral: true,
      });
      return;
    }

    const id = interaction.options.getInteger("id", true);
    const reason = interaction.options.getString("reason") ?? undefined;
    const submission = getSubmission(id);
    if (!submission || submission.guildId !== guildId) return void interaction.reply({ embeds: [errorEmbed("Submission not found.")], ephemeral: true });

    const status = sub === "accept" ? "accepted" : "rejected";
    resolveSubmission(id, status, interaction.user.id, reason);

    if (status === "rejected") {
      const form = getAppealForm(submission.formId)!; // submissions cascade-delete with their form
      const rejectCount = countRejectedSubmissions(guildId, submission.userId);
      if (form.blockAfterRejectCount && rejectCount >= form.blockAfterRejectCount) {
        blockUser(guildId, submission.userId, "Exceeded rejected appeal limit");
      }
    }

    const user = await interaction.client.users.fetch(submission.userId).catch(() => null);
    const reasonNote = reason ? `\nReason: ${reason}` : "";
    await user?.send({ embeds: [infoEmbed(`Your appeal in **${interaction.guild.name}** was **${status}**.${reasonNote}`)] }).catch(() => null);

    await interaction.reply({ embeds: [successEmbed(`Submission #${id} ${status}.`)] });
  },
};

export default command;
