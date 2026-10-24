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
    const guildId = interaction.guildId;
    const sub = interaction.options.getSubcommand();

    if (sub === "create") {
      const channel = interaction.options.getChannel("channel", true) as TextChannel;
      const text = interaction.options.getString("text", true);
      const mode = (interaction.options.getString("mode") ?? "normal") as "normal" | "reversed";
      const maxRoles = interaction.options.getInteger("maxroles");

      const message = await channel.send({ content: text });
      const created = createReactionRoleMessage({ guildId, messageId: message.id, channelId: channel.id, mode, maxRolesPerUser: maxRoles ?? null });
      await interaction.reply({ embeds: [successEmbed(`Reaction-role message created (config ID \`${created.id}\`, message ID \`${message.id}\`). Use \`/reactionroles addentry\` next.`)] });
      return;
    }

    if (sub === "addtoexisting") {
      const channel = interaction.options.getChannel("channel", true) as TextChannel;
      const messageId = interaction.options.getString("messageid", true);
      const mode = (interaction.options.getString("mode") ?? "normal") as "normal" | "reversed";
      const message = await channel.messages.fetch(messageId).catch(() => null);
      if (!message) return void interaction.reply({ embeds: [errorEmbed("Message not found in that channel.")], ephemeral: true });

      const created = createReactionRoleMessage({ guildId, messageId, channelId: channel.id, mode });
      await interaction.reply({ embeds: [successEmbed(`Message registered (config ID \`${created.id}\`). Use \`/reactionroles addentry\` next.`)] });
      return;
    }

    if (sub === "addentry") {
      const messageId = interaction.options.getString("messageid", true);
      const emoji = interaction.options.getString("emoji", true);
      const role = interaction.options.getRole("role", true);
      const removeRole = interaction.options.getRole("removerole");

      const config = getReactionRoleMessage(messageId);
      if (!config) return void interaction.reply({ embeds: [errorEmbed("No reaction-role config found for that message ID.")], ephemeral: true });
      if (config.guildId !== guildId) return void interaction.reply({ embeds: [errorEmbed("No reaction-role config found for that message ID.")], ephemeral: true });

      const denial = await automatedRoleDenial(interaction.guild, role.id, interaction.member);
      if (denial) return void interaction.reply({ embeds: [errorEmbed(denial)], ephemeral: true });
      if (removeRole) {
        const removeDenial = await automatedRoleDenial(interaction.guild, removeRole.id, interaction.member);
        if (removeDenial) return void interaction.reply({ embeds: [errorEmbed(removeDenial)], ephemeral: true });
      }

      addReactionRoleEntry(config.id, emoji, role.id, removeRole ? [removeRole.id] : []);

      const channel = await interaction.guild.channels.fetch(config.channelId).catch(() => null);
      const message = channel?.isTextBased() ? await channel.messages.fetch(messageId).catch(() => null) : null;
      await message?.react(emoji).catch(() => null);

      await interaction.reply({ embeds: [successEmbed(`Entry added: ${emoji} → ${role}`)] });
      return;
    }

    if (sub === "list") {
      const messages = listReactionRoleMessages(guildId);
      if (!messages.length) return void interaction.reply({ embeds: [infoEmbed("No reaction-role messages configured.")] });
      const lines = messages.map((m) => `\`#${m.id}\` <#${m.channelId}> (${m.mode}) - ${m.entries.length} entries`);
      await interaction.reply({ embeds: [infoEmbed(lines.join("\n"))] });
      return;
    }

    if (sub === "delete") {
      const ok = deleteReactionRoleMessage(guildId, interaction.options.getInteger("id", true));
      await interaction.reply({ embeds: [ok ? successEmbed("Deleted.") : errorEmbed("Not found.")] });
      return;
    }
  },
};

export default command;
