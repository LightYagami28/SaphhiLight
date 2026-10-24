import { ButtonStyle, PermissionFlagsBits, SlashCommandBuilder, TextChannel } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { upsertTemplate, getTemplate, deleteTemplate, listTemplates } from "@database/repositories/commands";
import { CustomCommandActionType } from "@database/repositories/commands";
import { buildTemplateMessage } from "@bot/modules/templates";
import { successEmbed, infoEmbed, errorEmbed } from "@bot/utils/embeds";
import { automatedRoleDenial } from "@bot/utils/roleAssignment";

const ACTION_TYPES: CustomCommandActionType[] = ["send_channel", "dm_user", "toggle_role", "add_role", "remove_role"];
const BUTTON_STYLES = ["Primary", "Secondary", "Success", "Danger"] as const;

function randomId(): string {
  return Math.random().toString(36).slice(2, 10);
}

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
    const guildId = interaction.guildId;
    const sub = interaction.options.getSubcommand();

    if (sub === "create") {
      const name = interaction.options.getString("name", true);
      const text = interaction.options.getString("text", true);
      const sticky = interaction.options.getBoolean("sticky") ?? false;
      const existing = getTemplate(guildId, name);
      const created = upsertTemplate(guildId, name, { ...existing?.content, text }, sticky, existing?.scheduledAt ?? null);
      await interaction.reply({ embeds: [successEmbed(`Template \`${created.name}\` saved.`)] });
      return;
    }

    if (sub === "addbutton") {
      const name = interaction.options.getString("name", true);
      const existing = getTemplate(guildId, name);
      if (!existing) return void interaction.reply({ embeds: [errorEmbed("Template not found.")], ephemeral: true });

      const label = interaction.options.getString("label", true);
      const style = interaction.options.getString("style", true);
      const actionType = interaction.options.getString("actiontype", true) as CustomCommandActionType;
      const content = interaction.options.getString("actioncontent") ?? undefined;
      const roleId = interaction.options.getRole("actionrole")?.id;
      if (roleId && (actionType === "toggle_role" || actionType === "add_role" || actionType === "remove_role")) {
        const denial = await automatedRoleDenial(interaction.guild, roleId, interaction.member);
        if (denial) return void interaction.reply({ embeds: [errorEmbed(denial)], ephemeral: true });
      }

      const buttons = [...(existing.content.buttons ?? []), { id: randomId(), label, style, action: { type: actionType, content, roleId } }];
      const updated = upsertTemplate(guildId, name, { ...existing.content, buttons }, existing.sticky, existing.scheduledAt);
      await interaction.reply({ embeds: [successEmbed(`Button added to \`${updated.name}\` (${buttons.length} total).`)] });
      return;
    }

    if (sub === "send") {
      const name = interaction.options.getString("name", true);
      const template = getTemplate(guildId, name);
      if (!template) return void interaction.reply({ embeds: [errorEmbed("Template not found.")], ephemeral: true });

      const channel = (interaction.options.getChannel("channel") ?? interaction.channel) as TextChannel;
      await channel.send(buildTemplateMessage(template));
      await interaction.reply({ embeds: [successEmbed(`Sent \`${name}\` to ${channel}.`)], ephemeral: true });
      return;
    }

    if (sub === "list") {
      const templates = listTemplates(guildId);
      if (!templates.length) return void interaction.reply({ embeds: [infoEmbed("No templates configured.")] });
      await interaction.reply({ embeds: [infoEmbed(templates.map((t) => `\`${t.name}\` - ${t.content.buttons?.length ?? 0} button(s)${t.sticky ? " (sticky)" : ""}`).join("\n"))] });
      return;
    }

    if (sub === "delete") {
      const ok = deleteTemplate(guildId, interaction.options.getString("name", true));
      await interaction.reply({ embeds: [ok ? successEmbed("Deleted.") : errorEmbed("Not found.")] });
      return;
    }
  },
};

export default command;
