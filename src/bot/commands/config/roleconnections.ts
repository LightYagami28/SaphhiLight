import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { createRoleConnection, listRoleConnections, updateRoleConnection, deleteRoleConnection, RoleConnectionCondition } from "@database/repositories/roleConnections";
import { successEmbed, infoEmbed, errorEmbed } from "@bot/utils/embeds";
import { automatedRoleDenial } from "@bot/utils/roleAssignment";

type Interaction = Parameters<SlashOnlyCommand["execute"]>[0];

function parseConditions(raw: string): RoleConnectionCondition[] {
  return raw
    .split(",")
    .map((token) => token.trim())
    .filter(Boolean)
    .map((token) => ({ has: token.startsWith("+"), roleId: token.slice(1).replace(/\D/g, "") }))
    .filter((c) => c.roleId);
}

async function create(interaction: Interaction): Promise<void> {
  const o = interaction.options;
  const mainRole = o.getRole("mainrole", true);
  const logic = o.getString("logic", true) as "AND" | "OR";
  const conditions = parseConditions(o.getString("conditions", true));
  if (!conditions.length) {
    await interaction.reply({ embeds: [errorEmbed("No valid conditions provided. Use `+roleId,-roleId`.")], ephemeral: true });
    return;
  }
  const denial = await automatedRoleDenial(interaction.guild, mainRole.id, interaction.member);
  if (denial) {
    await interaction.reply({ embeds: [errorEmbed(denial)], ephemeral: true });
    return;
  }
  const created = createRoleConnection({ guildId: interaction.guildId, mainRoleId: mainRole.id, logic, conditions, enabled: true });
  await interaction.reply({ embeds: [successEmbed(`Role connection created (ID \`${created.id}\`): ${mainRole} via ${logic} of ${conditions.length} condition(s).`)] });
}

function describeConnection(c: ReturnType<typeof listRoleConnections>[number]): string {
  const disabled = c.enabled ? "" : "*(disabled)* ";
  const conditions = c.conditions.map((cond) => `${cond.has ? "+" : "-"}<@&${cond.roleId}>`).join(" ");
  return `\`#${c.id}\` <@&${c.mainRoleId}> ${disabled}[${c.logic}] ${conditions}`;
}

async function list(interaction: Interaction): Promise<void> {
  const connections = listRoleConnections(interaction.guildId);
  const text = connections.length ? connections.map(describeConnection).join("\n") : "No role connections configured.";
  await interaction.reply({ embeds: [infoEmbed(text)] });
}

async function toggle(interaction: Interaction): Promise<void> {
  const enabled = interaction.options.getBoolean("enabled", true);
  const updated = updateRoleConnection(interaction.guildId, interaction.options.getInteger("id", true), { enabled });
  const state = updated?.enabled ? "enabled" : "disabled";
  await interaction.reply({ embeds: [updated ? successEmbed(`Role connection ${state}.`) : errorEmbed("Not found.")] });
}

async function remove(interaction: Interaction): Promise<void> {
  const ok = deleteRoleConnection(interaction.guildId, interaction.options.getInteger("id", true));
  await interaction.reply({ embeds: [ok ? successEmbed("Deleted.") : errorEmbed("Not found.")] });
}

const handlers: Record<string, (interaction: Interaction) => Promise<void>> = { create, list, toggle, delete: remove };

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
    await handlers[interaction.options.getSubcommand()]?.(interaction);
  },
};

export default command;
