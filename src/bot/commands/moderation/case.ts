import { EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { getCaseByNumber, listCases, updateCase, deleteCase, addCaseNote } from "@database/repositories/moderation";
import { successEmbed, errorEmbed, infoEmbed, COLORS } from "@bot/utils/embeds";
import { PUNISHMENT_TYPES, parseChoice } from "@shared/constants";
import { unwarnCase } from "@bot/modules/moderation/caseManager";

function caseEmbed(c: NonNullable<ReturnType<typeof getCaseByNumber>>): EmbedBuilder {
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

type Interaction = Parameters<SlashOnlyCommand["execute"]>[0];

async function replyError(interaction: Interaction, message: string): Promise<void> {
  await interaction.reply({ embeds: [errorEmbed(message)], ephemeral: true });
}

async function info(interaction: Interaction): Promise<void> {
  const number = interaction.options.getInteger("number", true);
  const c = getCaseByNumber(interaction.guildId, number);
  if (!c) return replyError(interaction, `No case #${number} found.`);
  await interaction.reply({ embeds: [caseEmbed(c)] });
}

async function list(interaction: Interaction): Promise<void> {
  const user = interaction.options.getUser("user");
  const rawType = interaction.options.getString("type");
  const type = rawType ? parseChoice(PUNISHMENT_TYPES, rawType, "Tipo caso") : undefined;
  const cases = listCases(interaction.guildId, { userId: user?.id, type }, 15);
  const lines = cases.map((c) => `**#${c.caseNumber}** \`${c.type}\` <@${c.userId}> - ${c.reason ?? "No reason"}`);
  await interaction.reply({ embeds: [infoEmbed(lines.length ? lines.join("\n") : "No cases found.")] });
}

async function update(interaction: Interaction): Promise<void> {
  const number = interaction.options.getInteger("number", true);
  const reason = interaction.options.getString("reason", true);
  if (!updateCase(interaction.guildId, number, { reason })) return replyError(interaction, "Case not found.");
  await interaction.reply({ embeds: [successEmbed(`Case #${number} updated.`)] });
}

async function close(interaction: Interaction): Promise<void> {
  const number = interaction.options.getInteger("number", true);
  if (!updateCase(interaction.guildId, number, { closed: true, active: false })) return replyError(interaction, "Case not found.");
  await interaction.reply({ embeds: [successEmbed(`Case #${number} closed.`)] });
}

async function remove(interaction: Interaction): Promise<void> {
  const number = interaction.options.getInteger("number", true);
  if (!deleteCase(interaction.guildId, number)) return replyError(interaction, "Case not found.");
  await interaction.reply({ embeds: [successEmbed(`Case #${number} deleted.`)] });
}

async function note(interaction: Interaction): Promise<void> {
  const number = interaction.options.getInteger("number", true);
  const text = interaction.options.getString("note", true);
  if (!addCaseNote(interaction.guildId, number, interaction.user.id, text)) return replyError(interaction, "Case not found.");
  await interaction.reply({ embeds: [successEmbed(`Note added to case #${number}.`)] });
}

async function unwarn(interaction: Interaction): Promise<void> {
  const number = interaction.options.getInteger("number", true);
  const result = unwarnCase(interaction.guild, number);
  if (!result.ok) return replyError(interaction, result.error!);
  await interaction.reply({ embeds: [successEmbed(`Case #${number} revoked.`)] });
}

const handlers: Record<string, (interaction: Interaction) => Promise<void>> = { info, list, update, close, delete: remove, note, unwarn };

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
    await handlers[interaction.options.getSubcommand()]?.(interaction);
  },
};

export default command;
