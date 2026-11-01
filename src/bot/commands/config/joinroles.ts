import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { listJoinRoles, addJoinRole, removeJoinRole } from "@database/repositories/joinRoles";
import { successEmbed, infoEmbed, errorEmbed } from "@bot/utils/embeds";
import { automatedRoleDenial } from "@bot/utils/roleAssignment";

type Interaction = Parameters<SlashOnlyCommand["execute"]>[0];

async function add(interaction: Interaction): Promise<void> {
  const role = interaction.options.getRole("role", true);
  const denial = await automatedRoleDenial(interaction.guild, role.id, interaction.member);
  if (denial) {
    await interaction.reply({ embeds: [errorEmbed(denial)], ephemeral: true });
    return;
  }
  const created = addJoinRole({
    guildId: interaction.guildId,
    roleId: role.id,
    delaySeconds: interaction.options.getInteger("delay") ?? 0,
    isBotRole: interaction.options.getBoolean("botrole") ?? false,
    requiresRulesScreening: interaction.options.getBoolean("requiresrulesscreening") ?? false,
    userId: interaction.options.getUser("user")?.id ?? null,
  });
  await interaction.reply({ embeds: [successEmbed(`Join role added (ID \`${created.id}\`): ${role}`)] });
}

async function remove(interaction: Interaction): Promise<void> {
  const ok = removeJoinRole(interaction.guildId, interaction.options.getInteger("id", true));
  await interaction.reply({ embeds: [ok ? successEmbed("Join role removed.") : errorEmbed("Not found.")] });
}

function describeJoinRole(r: ReturnType<typeof listJoinRoles>[number]): string {
  const botNote = r.isBotRole ? " (bots only)" : "";
  const userNote = r.userId ? ` (user <@${r.userId}> only)` : "";
  return `\`#${r.id}\` <@&${r.roleId}>${botNote}${userNote} - delay ${r.delaySeconds}s`;
}

async function list(interaction: Interaction): Promise<void> {
  const roles = listJoinRoles(interaction.guildId);
  const text = roles.length ? roles.map(describeJoinRole).join("\n") : "No join roles configured.";
  await interaction.reply({ embeds: [infoEmbed(text)] });
}

async function sync(interaction: Interaction): Promise<void> {
  await interaction.deferReply();
  const roles = listJoinRoles(interaction.guildId).filter((r) => !r.userId);
  const denials = await Promise.all(roles.map((role) => automatedRoleDenial(interaction.guild, role.roleId)));
  const skipped = new Set(roles.filter((_, i) => denials[i]).map((r) => r.roleId));
  const members = await interaction.guild.members.fetch();
  const additions = [...members.values()].flatMap((member) =>
    roles
      .filter((r) => (member.user.bot ? r.isBotRole : !r.isBotRole) && !skipped.has(r.roleId) && !member.roles.cache.has(r.roleId))
      .map((r) => member.roles.add(r.roleId).catch(() => null)),
  );
  await Promise.all(additions);
  const skippedNote = skipped.size ? ` ${skipped.size} role(s) skipped because they are not assignable.` : "";
  await interaction.editReply({
    embeds: [successEmbed(`Synced roles for ${members.size} member(s), ${additions.length} role assignment(s) made.${skippedNote}`)],
  });
}

const handlers: Record<string, (interaction: Interaction) => Promise<void>> = { add, remove, list, sync };

const command: SlashOnlyCommand = {
  kind: "slash",
  category: "config",
  data: new SlashCommandBuilder()
    .setName("joinroles")
    .setDescription("Configure roles automatically assigned to new members")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((sub) =>
      sub
        .setName("add")
        .setDescription("Add a join role")
        .addRoleOption((o) => o.setName("role").setDescription("Role to assign").setRequired(true))
        .addIntegerOption((o) => o.setName("delay").setDescription("Delay in seconds before assigning"))
        .addBooleanOption((o) => o.setName("botrole").setDescription("Assign only to bots"))
        .addBooleanOption((o) => o.setName("requiresrulesscreening").setDescription("Wait for rules screening"))
        .addUserOption((o) => o.setName("user").setDescription("Assign only to this specific user")),
    )
    .addSubcommand((sub) => sub.setName("remove").setDescription("Remove a join role").addIntegerOption((o) => o.setName("id").setDescription("Join role ID").setRequired(true)))
    .addSubcommand((sub) => sub.setName("list").setDescription("List configured join roles"))
    .addSubcommand((sub) => sub.setName("sync").setDescription("Apply all configured join roles to every current member")),
  async execute(interaction) {
    await handlers[interaction.options.getSubcommand()]?.(interaction);
  },
};

export default command;
