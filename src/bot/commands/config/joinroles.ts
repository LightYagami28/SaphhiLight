import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { listJoinRoles, addJoinRole, removeJoinRole } from "@database/repositories/joinRoles";
import { successEmbed, infoEmbed, errorEmbed } from "@bot/utils/embeds";
import { automatedRoleDenial } from "@bot/utils/roleAssignment";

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
    const guildId = interaction.guildId;
    const sub = interaction.options.getSubcommand();

    if (sub === "add") {
      const role = interaction.options.getRole("role", true);
      const denial = await automatedRoleDenial(interaction.guild, role.id, interaction.member);
      if (denial) return void interaction.reply({ embeds: [errorEmbed(denial)], ephemeral: true });
      const created = addJoinRole({
        guildId,
        roleId: role.id,
        delaySeconds: interaction.options.getInteger("delay") ?? 0,
        isBotRole: interaction.options.getBoolean("botrole") ?? false,
        requiresRulesScreening: interaction.options.getBoolean("requiresrulesscreening") ?? false,
        userId: interaction.options.getUser("user")?.id ?? null,
      });
      await interaction.reply({ embeds: [successEmbed(`Join role added (ID \`${created.id}\`): ${role}`)] });
      return;
    }

    if (sub === "remove") {
      const ok = removeJoinRole(guildId, interaction.options.getInteger("id", true));
      await interaction.reply({ embeds: [ok ? successEmbed("Join role removed.") : errorEmbed("Not found.")] });
      return;
    }

    if (sub === "list") {
      const roles = listJoinRoles(guildId);
      if (!roles.length) return void interaction.reply({ embeds: [infoEmbed("No join roles configured.")] });
      await interaction.reply({ embeds: [infoEmbed(roles.map((r) => `\`#${r.id}\` <@&${r.roleId}>${r.isBotRole ? " (bots only)" : ""}${r.userId ? ` (user <@${r.userId}> only)` : ""} - delay ${r.delaySeconds}s`).join("\n"))] });
      return;
    }

    if (sub === "sync") {
      await interaction.deferReply();
      const roles = listJoinRoles(guildId).filter((r) => !r.userId);
      const skipped = new Set<string>();
      for (const role of roles) {
        const denial = await automatedRoleDenial(interaction.guild, role.roleId);
        if (denial) skipped.add(role.roleId);
      }
      const members = await interaction.guild.members.fetch();
      let count = 0;
      for (const member of members.values()) {
        const applicable = roles.filter((r) => (member.user.bot ? r.isBotRole : !r.isBotRole) && !skipped.has(r.roleId));
        for (const role of applicable) {
          if (!member.roles.cache.has(role.roleId)) {
            await member.roles.add(role.roleId).catch(() => null);
            count++;
          }
        }
      }
      const skippedNote = skipped.size ? ` ${skipped.size} role(s) skipped because they are not assignable.` : "";
      await interaction.editReply({ embeds: [successEmbed(`Synced roles for ${members.size} member(s), ${count} role assignment(s) made.${skippedNote}`)] });
      return;
    }
  },
};

export default command;
