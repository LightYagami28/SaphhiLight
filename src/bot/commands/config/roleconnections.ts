import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { createRoleConnection, listRoleConnections, updateRoleConnection, deleteRoleConnection, RoleConnectionCondition } from "@database/repositories/roleConnections";
import { successEmbed, infoEmbed, errorEmbed } from "@bot/utils/embeds";
import { automatedRoleDenial } from "@bot/utils/roleAssignment";

const command: SlashOnlyCommand = {
  kind: "slash",
  category: "config",
  data: new SlashCommandBuilder()
    .setName("roleconnections")
    .setDescription("Automatically manage a role based on other roles a member has")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((sub) =>
      sub
        .setName("create")
        .setDescription("Create a role connection")
        .addRoleOption((o) => o.setName("mainrole").setDescription("Role to automatically assign/remove").setRequired(true))
        .addStringOption((o) => o.setName("logic").setDescription("AND or OR").setRequired(true).addChoices({ name: "AND", value: "AND" }, { name: "OR", value: "OR" }))
        .addStringOption((o) =>
          o
            .setName("conditions")
            .setDescription("Comma-separated conditions: +roleId (has) or -roleId (does not have)")
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) => sub.setName("list").setDescription("List role connections"))
    .addSubcommand((sub) =>
      sub.setName("toggle").setDescription("Enable/disable a role connection").addIntegerOption((o) => o.setName("id").setDescription("ID").setRequired(true)).addBooleanOption((o) => o.setName("enabled").setDescription("Enabled?").setRequired(true)),
    )
    .addSubcommand((sub) => sub.setName("delete").setDescription("Delete a role connection").addIntegerOption((o) => o.setName("id").setDescription("ID").setRequired(true))),
  async execute(interaction) {
    const guildId = interaction.guildId;
    const sub = interaction.options.getSubcommand();

    if (sub === "create") {
      const mainRole = interaction.options.getRole("mainrole", true);
      const logic = interaction.options.getString("logic", true) as "AND" | "OR";
      const raw = interaction.options.getString("conditions", true);
      const conditions: RoleConnectionCondition[] = raw
        .split(",")
        .map((token) => token.trim())
        .filter(Boolean)
        .map((token) => ({ has: token.startsWith("+"), roleId: token.slice(1).replace(/\D/g, "") }))
        .filter((c) => c.roleId);

      if (!conditions.length) return void interaction.reply({ embeds: [errorEmbed("No valid conditions provided. Use `+roleId,-roleId`.")], ephemeral: true });

      const denial = await automatedRoleDenial(interaction.guild, mainRole.id, interaction.member);
      if (denial) return void interaction.reply({ embeds: [errorEmbed(denial)], ephemeral: true });

      const created = createRoleConnection({ guildId, mainRoleId: mainRole.id, logic, conditions, enabled: true });
      await interaction.reply({ embeds: [successEmbed(`Role connection created (ID \`${created.id}\`): ${mainRole} via ${logic} of ${conditions.length} condition(s).`)] });
      return;
    }

    if (sub === "list") {
      const connections = listRoleConnections(guildId);
      if (!connections.length) return void interaction.reply({ embeds: [infoEmbed("No role connections configured.")] });
      const lines = connections.map(
        (c) => `\`#${c.id}\` <@&${c.mainRoleId}> ${c.enabled ? "" : "*(disabled)* "}[${c.logic}] ${c.conditions.map((cond) => `${cond.has ? "+" : "-"}<@&${cond.roleId}>`).join(" ")}`,
      );
      await interaction.reply({ embeds: [infoEmbed(lines.join("\n"))] });
      return;
    }

    if (sub === "toggle") {
      const updated = updateRoleConnection(guildId, interaction.options.getInteger("id", true), { enabled: interaction.options.getBoolean("enabled", true) });
      await interaction.reply({ embeds: [updated ? successEmbed(`Role connection ${updated.enabled ? "enabled" : "disabled"}.`) : errorEmbed("Not found.")] });
      return;
    }

    if (sub === "delete") {
      const ok = deleteRoleConnection(guildId, interaction.options.getInteger("id", true));
      await interaction.reply({ embeds: [ok ? successEmbed("Deleted.") : errorEmbed("Not found.")] });
      return;
    }
  },
};

export default command;
