import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { upsertCustomCommand, getCustomCommand, deleteCustomCommand, listCustomCommands, CustomCommandActionType } from "@database/repositories/commands";
import { successEmbed, infoEmbed, errorEmbed } from "@bot/utils/embeds";
import { automatedRoleDenial } from "@bot/utils/roleAssignment";

const ACTION_TYPES: CustomCommandActionType[] = ["send_channel", "send_specific_channel", "dm_user", "toggle_role", "add_role", "remove_role", "set_role"];

type Interaction = Parameters<SlashOnlyCommand["execute"]>[0];

const ROLE_ACTIONS = new Set<string>(["toggle_role", "add_role", "remove_role", "set_role"]);

async function create(interaction: Interaction): Promise<void> {
  const o = interaction.options;
  const name = o.getString("name", true).toLowerCase().replace(/\s+/g, "");
  const created = upsertCustomCommand(interaction.guildId, name, {
    prefixEnabled: o.getBoolean("prefixenabled") ?? true,
    slashEnabled: o.getBoolean("slashenabled") ?? false,
    cooldownSeconds: o.getInteger("cooldown") ?? 0,
    autoDeleteSeconds: o.getInteger("autodelete"),
    actions: [],
  });
  await interaction.reply({ embeds: [successEmbed(`Custom command \`${created.name}\` created/reset. Use \`/customcommand addaction\` to give it behavior.`)] });
}

function addActionDenial(interaction: Interaction, type: string, roleId: string | undefined): Promise<string | null> {
  const channel = interaction.options.getChannel("channel");
  if (channel && (channel.guildId !== interaction.guildId || !channel.isTextBased())) return Promise.resolve("Pick a text channel in this server.");
  if (roleId && ROLE_ACTIONS.has(type)) return automatedRoleDenial(interaction.guild, roleId, interaction.member);
  return Promise.resolve(null);
}

async function addAction(interaction: Interaction): Promise<void> {
  const o = interaction.options;
  const guildId = interaction.guildId;
  const name = o.getString("name", true).toLowerCase();
  const existing = getCustomCommand(guildId, name);
  if (!existing) {
    await interaction.reply({ embeds: [errorEmbed("No such custom command. Create it first.")], ephemeral: true });
    return;
  }
  const type = o.getString("type", true) as CustomCommandActionType;
  const roleId = o.getRole("role")?.id;
  const denial = await addActionDenial(interaction, type, roleId);
  if (denial) {
    await interaction.reply({ embeds: [errorEmbed(denial)], ephemeral: true });
    return;
  }
  const action = { type, content: o.getString("content") ?? undefined, channelId: o.getChannel("channel")?.id, roleId };
  const updated = upsertCustomCommand(guildId, name, { actions: [...existing.actions, action] });
  await interaction.reply({ embeds: [successEmbed(`Action added to \`${updated.name}\` (${updated.actions.length} total).`)] });
}

function describeCommand(c: ReturnType<typeof listCustomCommands>[number]): string {
  return `\`${c.name}\` - ${c.actions.length} action(s), prefix: ${c.prefixEnabled}, slash: ${c.slashEnabled}`;
}

async function list(interaction: Interaction): Promise<void> {
  const commands = listCustomCommands(interaction.guildId);
  const text = commands.length ? commands.map(describeCommand).join("\n") : "No custom commands configured.";
  await interaction.reply({ embeds: [infoEmbed(text)] });
}

async function remove(interaction: Interaction): Promise<void> {
  const ok = deleteCustomCommand(interaction.guildId, interaction.options.getString("name", true));
  await interaction.reply({ embeds: [ok ? successEmbed("Deleted.") : errorEmbed("Not found.")] });
}

const handlers: Record<string, (interaction: Interaction) => Promise<void>> = { create, addaction: addAction, list, delete: remove };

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
    await handlers[interaction.options.getSubcommand()]?.(interaction);
  },
};

export default command;
