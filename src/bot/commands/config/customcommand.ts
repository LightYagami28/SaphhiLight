import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { upsertCustomCommand, getCustomCommand, deleteCustomCommand, listCustomCommands, CustomCommandActionType } from "@database/repositories/commands";
import { successEmbed, infoEmbed, errorEmbed } from "@bot/utils/embeds";
import { automatedRoleDenial } from "@bot/utils/roleAssignment";

const ACTION_TYPES: CustomCommandActionType[] = ["send_channel", "send_specific_channel", "dm_user", "toggle_role", "add_role", "remove_role", "set_role"];

const command: SlashOnlyCommand = {
  kind: "slash",
  category: "config",
  data: new SlashCommandBuilder()
    .setName("customcommand")
    .setDescription("Create and manage custom commands")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub
        .setName("create")
        .setDescription("Create (or reset) a custom command")
        .addStringOption((o) => o.setName("name").setDescription("Command name (no spaces)").setRequired(true))
        .addBooleanOption((o) => o.setName("prefixenabled").setDescription("Usable with the text prefix (default true)"))
        .addBooleanOption((o) => o.setName("slashenabled").setDescription("Register as a slash command too (needs a redeploy)"))
        .addIntegerOption((o) => o.setName("cooldown").setDescription("Cooldown in seconds"))
        .addIntegerOption((o) => o.setName("autodelete").setDescription("Auto-delete the triggering message after N seconds")),
    )
    .addSubcommand((sub) =>
      sub
        .setName("addaction")
        .setDescription("Add an action to a custom command")
        .addStringOption((o) => o.setName("name").setDescription("Command name").setRequired(true))
        .addStringOption((o) => {
          o.setName("type").setDescription("Action type").setRequired(true);
          for (const t of ACTION_TYPES) o.addChoices({ name: t, value: t });
          return o;
        })
        .addStringOption((o) => o.setName("content").setDescription("Message content (for send/dm actions, supports ${user}, ${server}, etc.)"))
        .addChannelOption((o) => o.setName("channel").setDescription("Target channel (for send_specific_channel)"))
        .addRoleOption((o) => o.setName("role").setDescription("Target role (for role actions)")),
    )
    .addSubcommand((sub) => sub.setName("list").setDescription("List custom commands"))
    .addSubcommand((sub) => sub.setName("delete").setDescription("Delete a custom command").addStringOption((o) => o.setName("name").setDescription("Command name").setRequired(true))),
  async execute(interaction) {
    const guildId = interaction.guildId;
    const sub = interaction.options.getSubcommand();

    if (sub === "create") {
      const name = interaction.options.getString("name", true).toLowerCase().replace(/\s+/g, "");
      const created = upsertCustomCommand(guildId, name, {
        prefixEnabled: interaction.options.getBoolean("prefixenabled") ?? true,
        slashEnabled: interaction.options.getBoolean("slashenabled") ?? false,
        cooldownSeconds: interaction.options.getInteger("cooldown") ?? 0,
        autoDeleteSeconds: interaction.options.getInteger("autodelete"),
        actions: [],
      });
      await interaction.reply({ embeds: [successEmbed(`Custom command \`${created.name}\` created/reset. Use \`/customcommand addaction\` to give it behavior.`)] });
      return;
    }

    if (sub === "addaction") {
      const name = interaction.options.getString("name", true).toLowerCase();
      const existing = getCustomCommand(guildId, name);
      if (!existing) return void interaction.reply({ embeds: [errorEmbed("No such custom command. Create it first.")], ephemeral: true });

      const type = interaction.options.getString("type", true) as CustomCommandActionType;
      const content = interaction.options.getString("content") ?? undefined;
      const channel = interaction.options.getChannel("channel");
      const roleId = interaction.options.getRole("role")?.id;
      if (channel && (channel.guildId !== guildId || !channel.isTextBased())) {
        return void interaction.reply({ embeds: [errorEmbed("Pick a text channel in this server.")], ephemeral: true });
      }
      const channelId = channel?.id;
      if (roleId && (type === "toggle_role" || type === "add_role" || type === "remove_role" || type === "set_role")) {
        const denial = await automatedRoleDenial(interaction.guild, roleId, interaction.member);
        if (denial) return void interaction.reply({ embeds: [errorEmbed(denial)], ephemeral: true });
      }

      const updated = upsertCustomCommand(guildId, name, { actions: [...existing.actions, { type, content, channelId, roleId }] });
      await interaction.reply({ embeds: [successEmbed(`Action added to \`${updated.name}\` (${updated.actions.length} total).`)] });
      return;
    }

    if (sub === "list") {
      const commands = listCustomCommands(guildId);
      if (!commands.length) return void interaction.reply({ embeds: [infoEmbed("No custom commands configured.")] });
      await interaction.reply({ embeds: [infoEmbed(commands.map((c) => `\`${c.name}\` - ${c.actions.length} action(s), prefix: ${c.prefixEnabled}, slash: ${c.slashEnabled}`).join("\n"))] });
      return;
    }

    if (sub === "delete") {
      const ok = deleteCustomCommand(guildId, interaction.options.getString("name", true));
      await interaction.reply({ embeds: [ok ? successEmbed("Deleted.") : errorEmbed("Not found.")] });
      return;
    }
  },
};

export default command;
