import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { addSubscription, listSubscriptions, removeSubscription } from "@database/repositories/social";
import { SOCIAL_PLATFORMS, parseChoice } from "@shared/constants";
import { successEmbed, infoEmbed, errorEmbed } from "@bot/utils/embeds";

const command: SlashOnlyCommand = {
  kind: "slash",
  category: "config",
  data: new SlashCommandBuilder()
    .setName("social")
    .setDescription("Configure YouTube/Twitch/TikTok notifications")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub
        .setName("add")
        .setDescription("Add a social notification subscription")
        .addStringOption((o) => {
          o.setName("platform").setDescription("Platform").setRequired(true);
          for (const p of SOCIAL_PLATFORMS) o.addChoices({ name: p, value: p });
          return o;
        })
        .addStringOption((o) => o.setName("externalid").setDescription("YouTube channel ID (UC...) / Twitch login / TikTok username").setRequired(true))
        .addChannelOption((o) => o.setName("channel").setDescription("Channel to post in").setRequired(true))
        .addStringOption((o) => o.setName("displayname").setDescription("Friendly name for ${channel} variable"))
        .addRoleOption((o) => o.setName("pingrole").setDescription("Role to ping"))
        .addStringOption((o) => o.setName("message").setDescription("Custom message template"))
        .addBooleanOption((o) => o.setName("autopublish").setDescription("Auto-publish in announcement channels")),
    )
    .addSubcommand((sub) => sub.setName("list").setDescription("List social subscriptions").addStringOption((o) => {
      o.setName("platform").setDescription("Filter by platform");
      for (const p of SOCIAL_PLATFORMS) o.addChoices({ name: p, value: p });
      return o;
    }))
    .addSubcommand((sub) => sub.setName("remove").setDescription("Remove a subscription").addIntegerOption((o) => o.setName("id").setDescription("Subscription ID").setRequired(true))),
  async execute(interaction) {
    const guildId = interaction.guildId;
    const sub = interaction.options.getSubcommand();

    if (sub === "add") {
      const platform = parseChoice(SOCIAL_PLATFORMS, interaction.options.getString("platform", true), "Piattaforma");
      const externalId = interaction.options.getString("externalid", true);
      const channel = interaction.options.getChannel("channel", true);
      if (channel.guildId !== guildId || !channel.isTextBased()) {
        return void interaction.reply({ embeds: [errorEmbed("Pick a text channel in this server.")], ephemeral: true });
      }
      const pingRole = interaction.options.getRole("pingrole");

      const created = addSubscription({
        guildId,
        platform,
        externalId,
        displayName: interaction.options.getString("displayname"),
        channelId: channel.id,
        webhookUrl: null,
        messageTemplate: interaction.options.getString("message"),
        pingRoleId: pingRole?.id ?? null,
        autoPublish: interaction.options.getBoolean("autopublish") ?? false,
        deleteWhenOffline: false,
      });
      const note = platform === "tiktok" ? "\n⚠️ TikTok has no official API - this uses best-effort page scraping and may occasionally miss uploads." : "";
      await interaction.reply({ embeds: [successEmbed(`Subscription added (ID \`${created.id}\`) for **${platform}**: \`${externalId}\` → ${channel}.${note}`)] });
      return;
    }

    if (sub === "list") {
      const rawPlatform = interaction.options.getString("platform");
      const platform = rawPlatform ? parseChoice(SOCIAL_PLATFORMS, rawPlatform, "Piattaforma") : undefined;
      const subs = listSubscriptions(guildId, platform);
      if (!subs.length) return void interaction.reply({ embeds: [infoEmbed("No subscriptions configured.")] });
      await interaction.reply({ embeds: [infoEmbed(subs.map((s) => `\`#${s.id}\` [${s.platform}] ${s.externalId} → <#${s.channelId}>`).join("\n"))] });
      return;
    }

    if (sub === "remove") {
      const ok = removeSubscription(guildId, interaction.options.getInteger("id", true));
      await interaction.reply({ embeds: [ok ? successEmbed("Removed.") : errorEmbed("Not found.")] });
    }
  },
};

export default command;
