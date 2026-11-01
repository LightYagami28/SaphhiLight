import { PermissionFlagsBits, SlashCommandBuilder, TextChannel } from "discord.js";
import { randomBytes } from "node:crypto";
import { SlashOnlyCommand } from "@bot/structures/command";
import { upsertTemplate, getTemplate, deleteTemplate, listTemplates, CustomCommandActionType } from "@database/repositories/commands";
import { buildTemplateMessage } from "@bot/modules/templates";
import { successEmbed, infoEmbed, errorEmbed } from "@bot/utils/embeds";
import { automatedRoleDenial } from "@bot/utils/roleAssignment";

const ACTION_TYPES: CustomCommandActionType[] = ["send_channel", "dm_user", "toggle_role", "add_role", "remove_role"];
const BUTTON_STYLES = ["Primary", "Secondary", "Success", "Danger"] as const;

function randomId(): string {
  return randomBytes(4).toString("hex");
}

type Interaction = Parameters<SlashOnlyCommand["execute"]>[0];

const ROLE_ACTIONS = new Set<string>(["toggle_role", "add_role", "remove_role"]);

async function create(interaction: Interaction): Promise<void> {
  const o = interaction.options;
  const name = o.getString("name", true);
  const existing = getTemplate(interaction.guildId, name);
  const content = { ...existing?.content, text: o.getString("text", true) };
  const created = upsertTemplate(interaction.guildId, name, content, o.getBoolean("sticky") ?? false, existing?.scheduledAt ?? null);
  await interaction.reply({ embeds: [successEmbed(`Template \`${created.name}\` saved.`)] });
}

async function addButton(interaction: Interaction): Promise<void> {
  const o = interaction.options;
  const guildId = interaction.guildId;
  const name = o.getString("name", true);
  const existing = getTemplate(guildId, name);
  if (!existing) {
    await interaction.reply({ embeds: [errorEmbed("Template not found.")], ephemeral: true });
    return;
  }
  const actionType = o.getString("actiontype", true) as CustomCommandActionType;
  const roleId = o.getRole("actionrole")?.id;
  if (roleId && ROLE_ACTIONS.has(actionType)) {
    const denial = await automatedRoleDenial(interaction.guild, roleId, interaction.member);
    if (denial) {
      await interaction.reply({ embeds: [errorEmbed(denial)], ephemeral: true });
      return;
    }
  }
  const action = { type: actionType, content: o.getString("actioncontent") ?? undefined, roleId };
  const buttons = [...(existing.content.buttons ?? []), { id: randomId(), label: o.getString("label", true), style: o.getString("style", true), action }];
  const updated = upsertTemplate(guildId, name, { ...existing.content, buttons }, existing.sticky, existing.scheduledAt);
  await interaction.reply({ embeds: [successEmbed(`Button added to \`${updated.name}\` (${buttons.length} total).`)] });
}

async function send(interaction: Interaction): Promise<void> {
  const name = interaction.options.getString("name", true);
  const template = getTemplate(interaction.guildId, name);
  if (!template) {
    await interaction.reply({ embeds: [errorEmbed("Template not found.")], ephemeral: true });
    return;
  }
  const channel = (interaction.options.getChannel("channel") ?? interaction.channel) as TextChannel;
  await channel.send(buildTemplateMessage(template));
  await interaction.reply({ embeds: [successEmbed(`Sent \`${name}\` to ${channel}.`)], ephemeral: true });
}

function describeTemplate(t: ReturnType<typeof listTemplates>[number]): string {
  return `\`${t.name}\` - ${t.content.buttons?.length ?? 0} button(s)${t.sticky ? " (sticky)" : ""}`;
}

async function list(interaction: Interaction): Promise<void> {
  const templates = listTemplates(interaction.guildId);
  const text = templates.length ? templates.map(describeTemplate).join("\n") : "No templates configured.";
  await interaction.reply({ embeds: [infoEmbed(text)] });
}

async function remove(interaction: Interaction): Promise<void> {
  const ok = deleteTemplate(interaction.guildId, interaction.options.getString("name", true));
  await interaction.reply({ embeds: [ok ? successEmbed("Deleted.") : errorEmbed("Not found.")] });
}

const handlers: Record<string, (interaction: Interaction) => Promise<void>> = { create, addbutton: addButton, send, list, delete: remove };

const command: SlashOnlyCommand = {
  kind: "slash",
  category: "config",
  data: new SlashCommandBuilder()
    .setName("template")
    .setDescription("Create reusable message templates with embeds/buttons")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub
        .setName("create")
        .setDescription("Create or update a template")
        .addStringOption((o) => o.setName("name").setDescription("Template name").setRequired(true))
        .addStringOption((o) => o.setName("text").setDescription("Message text").setRequired(true))
        .addBooleanOption((o) => o.setName("sticky").setDescription("Re-send after new messages so it stays at the bottom")),
    )
    .addSubcommand((sub) =>
      sub
        .setName("addbutton")
        .setDescription("Add a button to a template")
        .addStringOption((o) => o.setName("name").setDescription("Template name").setRequired(true))
        .addStringOption((o) => o.setName("label").setDescription("Button label").setRequired(true))
        .addStringOption((o) => {
          o.setName("style").setDescription("Button style").setRequired(true);
          for (const s of BUTTON_STYLES) o.addChoices({ name: s, value: s });
          return o;
        })
        .addStringOption((o) => {
          o.setName("actiontype").setDescription("Action to run on click").setRequired(true);
          for (const t of ACTION_TYPES) o.addChoices({ name: t, value: t });
          return o;
        })
        .addStringOption((o) => o.setName("actioncontent").setDescription("Content for send/dm actions"))
        .addRoleOption((o) => o.setName("actionrole").setDescription("Role for role actions")),
    )
    .addSubcommand((sub) =>
      sub
        .setName("send")
        .setDescription("Send a template")
        .addStringOption((o) => o.setName("name").setDescription("Template name").setRequired(true))
        .addChannelOption((o) => o.setName("channel").setDescription("Channel (defaults to current)")),
    )
    .addSubcommand((sub) => sub.setName("list").setDescription("List templates"))
    .addSubcommand((sub) => sub.setName("delete").setDescription("Delete a template").addStringOption((o) => o.setName("name").setDescription("Template name").setRequired(true))),
  async execute(interaction) {
    await handlers[interaction.options.getSubcommand()]?.(interaction);
  },
};

export default command;
