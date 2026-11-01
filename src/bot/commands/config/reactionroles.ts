import { PermissionFlagsBits, SlashCommandBuilder, TextChannel } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import {
  createReactionRoleMessage,
  addReactionRoleEntry,
  listReactionRoleMessages,
  deleteReactionRoleMessage,
  getReactionRoleMessage,
} from "@database/repositories/reactionRoles";
import { successEmbed, infoEmbed, errorEmbed } from "@bot/utils/embeds";
import { automatedRoleDenial } from "@bot/utils/roleAssignment";

type Interaction = Parameters<SlashOnlyCommand["execute"]>[0];
type Mode = "normal" | "reversed";

async function create(interaction: Interaction): Promise<void> {
  const o = interaction.options;
  const channel = o.getChannel("channel", true) as TextChannel;
  const mode = (o.getString("mode") ?? "normal") as Mode;
  const message = await channel.send({ content: o.getString("text", true) });
  const created = createReactionRoleMessage({ guildId: interaction.guildId, messageId: message.id, channelId: channel.id, mode, maxRolesPerUser: o.getInteger("maxroles") ?? null });
  await interaction.reply({ embeds: [successEmbed(`Reaction-role message created (config ID \`${created.id}\`, message ID \`${message.id}\`). Use \`/reactionroles addentry\` next.`)] });
}

async function addToExisting(interaction: Interaction): Promise<void> {
  const o = interaction.options;
  const channel = o.getChannel("channel", true) as TextChannel;
  const messageId = o.getString("messageid", true);
  const mode = (o.getString("mode") ?? "normal") as Mode;
  const message = await channel.messages.fetch(messageId).catch(() => null);
  if (!message) {
    await interaction.reply({ embeds: [errorEmbed("Message not found in that channel.")], ephemeral: true });
    return;
  }
  const created = createReactionRoleMessage({ guildId: interaction.guildId, messageId, channelId: channel.id, mode });
  await interaction.reply({ embeds: [successEmbed(`Message registered (config ID \`${created.id}\`). Use \`/reactionroles addentry\` next.`)] });
}

async function firstRoleDenial(interaction: Interaction, roleIds: string[]): Promise<string | null> {
  for (const roleId of roleIds) {
    const denial = await automatedRoleDenial(interaction.guild, roleId, interaction.member);
    if (denial) return denial;
  }
  return null;
}

async function addEntry(interaction: Interaction): Promise<void> {
  const o = interaction.options;
  const messageId = o.getString("messageid", true);
  const emoji = o.getString("emoji", true);
  const role = o.getRole("role", true);
  const removeRole = o.getRole("removerole");

  const config = getReactionRoleMessage(messageId);
  if (config?.guildId !== interaction.guildId) {
    await interaction.reply({ embeds: [errorEmbed("No reaction-role config found for that message ID.")], ephemeral: true });
    return;
  }
  const denial = await firstRoleDenial(interaction, removeRole ? [role.id, removeRole.id] : [role.id]);
  if (denial) {
    await interaction.reply({ embeds: [errorEmbed(denial)], ephemeral: true });
    return;
  }

  addReactionRoleEntry(config.id, emoji, role.id, removeRole ? [removeRole.id] : []);

  const channel = await interaction.guild.channels.fetch(config.channelId).catch(() => null);
  const message = channel?.isTextBased() ? await channel.messages.fetch(messageId).catch(() => null) : null;
  await message?.react(emoji).catch(() => null);

  await interaction.reply({ embeds: [successEmbed(`Entry added: ${emoji} → ${role}`)] });
}

async function list(interaction: Interaction): Promise<void> {
  const messages = listReactionRoleMessages(interaction.guildId);
  const lines = messages.map((m) => `\`#${m.id}\` <#${m.channelId}> (${m.mode}) - ${m.entries.length} entries`);
  await interaction.reply({ embeds: [infoEmbed(lines.length ? lines.join("\n") : "No reaction-role messages configured.")] });
}

async function remove(interaction: Interaction): Promise<void> {
  const ok = deleteReactionRoleMessage(interaction.guildId, interaction.options.getInteger("id", true));
  await interaction.reply({ embeds: [ok ? successEmbed("Deleted.") : errorEmbed("Not found.")] });
}

const handlers: Record<string, (interaction: Interaction) => Promise<void>> = {
  create,
  addtoexisting: addToExisting,
  addentry: addEntry,
  list,
  delete: remove,
};

const command: SlashOnlyCommand = {
  kind: "slash",
  category: "config",
  data: new SlashCommandBuilder()
    .setName("reactionroles")
    .setDescription("Configure reaction roles")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((sub) =>
      sub
        .setName("create")
        .setDescription("Post a new reaction-role message")
        .addChannelOption((o) => o.setName("channel").setDescription("Channel to post in").setRequired(true))
        .addStringOption((o) => o.setName("text").setDescription("Message content").setRequired(true))
        .addStringOption((o) => o.setName("mode").setDescription("normal or reversed").addChoices({ name: "normal", value: "normal" }, { name: "reversed", value: "reversed" }))
        .addIntegerOption((o) => o.setName("maxroles").setDescription("Max roles a user can hold from this message")),
    )
    .addSubcommand((sub) =>
      sub
        .setName("addtoexisting")
        .setDescription("Turn an existing message into a reaction-role message")
        .addChannelOption((o) => o.setName("channel").setDescription("Channel containing the message").setRequired(true))
        .addStringOption((o) => o.setName("messageid").setDescription("Message ID").setRequired(true))
        .addStringOption((o) => o.setName("mode").setDescription("normal or reversed").addChoices({ name: "normal", value: "normal" }, { name: "reversed", value: "reversed" })),
    )
    .addSubcommand((sub) =>
      sub
        .setName("addentry")
        .setDescription("Add an emoji -> role mapping to a reaction-role message")
        .addStringOption((o) => o.setName("messageid").setDescription("Message ID").setRequired(true))
        .addStringOption((o) => o.setName("emoji").setDescription("Emoji (unicode or custom emoji ID)").setRequired(true))
        .addRoleOption((o) => o.setName("role").setDescription("Role to grant").setRequired(true))
        .addRoleOption((o) => o.setName("removerole").setDescription("Role to remove when this one is granted")),
    )
    .addSubcommand((sub) => sub.setName("list").setDescription("List reaction-role messages"))
    .addSubcommand((sub) => sub.setName("delete").setDescription("Delete a reaction-role message config").addIntegerOption((o) => o.setName("id").setDescription("Config ID").setRequired(true))),
  async execute(interaction) {
    await handlers[interaction.options.getSubcommand()]?.(interaction);
  },
};

export default command;
