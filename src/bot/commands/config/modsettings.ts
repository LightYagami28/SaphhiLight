import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { getModSettings, updateModSettings, addImmuneRole, removeImmuneRole, listImmuneRoles } from "@database/repositories/moderation";
import { parseDuration, formatDurationMs } from "@shared/time";
import { IMMUNITY_SCOPES } from "@shared/constants";
import { successEmbed, infoEmbed, errorEmbed } from "@bot/utils/embeds";

const command: SlashOnlyCommand = {
  kind: "slash",
  category: "config",
  data: new SlashCommandBuilder()
    .setName("modsettings")
    .setDescription("Configure moderation behavior")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub
        .setName("update")
        .setDescription("Update moderation settings")
        .addBooleanOption((o) => o.setName("dmonpunish").setDescription("DM users when punished"))
        .addBooleanOption((o) => o.setName("dmonunpunish").setDescription("DM users when unpunished"))
        .addBooleanOption((o) => o.setName("mandatoryreason").setDescription("Require a reason for every punishment"))
        .addStringOption((o) => o.setName("defaultmuteduration").setDescription("e.g. 1h, 30m"))
        .addChannelOption((o) => o.setName("modlogchannel").setDescription("Mod log channel"))
        .addChannelOption((o) => o.setName("reportchannel").setDescription("Report channel")),
    )
    .addSubcommandGroup((group) =>
      group
        .setName("immune")
        .setDescription("Roles immune to punishments")
        .addSubcommand((sub) =>
          sub
            .setName("add")
            .setDescription("Add an immune role")
            .addRoleOption((o) => o.setName("role").setDescription("Role").setRequired(true))
            .addStringOption((o) => {
              o.setName("scope").setDescription("Immunity scope").setRequired(true);
              for (const s of IMMUNITY_SCOPES) o.addChoices({ name: s, value: s });
              return o;
            }),
        )
        .addSubcommand((sub) =>
          sub
            .setName("remove")
            .setDescription("Remove an immune role")
            .addRoleOption((o) => o.setName("role").setDescription("Role").setRequired(true))
            .addStringOption((o) => {
              o.setName("scope").setDescription("Immunity scope").setRequired(true);
              for (const s of IMMUNITY_SCOPES) o.addChoices({ name: s, value: s });
              return o;
            }),
        )
        .addSubcommand((sub) => sub.setName("list").setDescription("List immune roles")),
    ),
  async execute(interaction) {
    const guildId = interaction.guildId;
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();

    if (!group && sub === "update") {
      const patch: any = {};
      const dmOnPunish = interaction.options.getBoolean("dmonpunish");
      const dmOnUnpunish = interaction.options.getBoolean("dmonunpunish");
      const mandatoryReason = interaction.options.getBoolean("mandatoryreason");
      const durationInput = interaction.options.getString("defaultmuteduration");
      const modLog = interaction.options.getChannel("modlogchannel");
      const report = interaction.options.getChannel("reportchannel");

      if (dmOnPunish !== null) patch.dmOnPunish = dmOnPunish;
      if (dmOnUnpunish !== null) patch.dmOnUnpunish = dmOnUnpunish;
      if (mandatoryReason !== null) patch.mandatoryReason = mandatoryReason;
      if (durationInput) {
        const ms = parseDuration(durationInput);
        if (!ms) return void interaction.reply({ embeds: [errorEmbed("Could not parse that duration.")], ephemeral: true });
        patch.defaultMuteDurationMs = ms;
      }
      if (modLog) patch.modLogChannelId = modLog.id;
      if (report) patch.reportChannelId = report.id;

      const updated = updateModSettings(guildId, patch);
      await interaction.reply({ embeds: [successEmbed(`Settings updated. Default mute duration: ${formatDurationMs(updated.defaultMuteDurationMs)}.`)] });
      return;
    }

    if (group === "immune") {
      if (sub === "add") {
        addImmuneRole(guildId, interaction.options.getRole("role", true).id, interaction.options.getString("scope", true) as any);
        await interaction.reply({ embeds: [successEmbed("Immune role added.")] });
      } else if (sub === "remove") {
        removeImmuneRole(guildId, interaction.options.getRole("role", true).id, interaction.options.getString("scope", true) as any);
        await interaction.reply({ embeds: [successEmbed("Immune role removed.")] });
      } else if (sub === "list") {
        const roles = listImmuneRoles(guildId);
        if (!roles.length) return void interaction.reply({ embeds: [infoEmbed("No immune roles configured.")] });
        await interaction.reply({ embeds: [infoEmbed(roles.map((r) => `<@&${r.roleId}> - ${r.scope}`).join("\n"))] });
      }
      return;
    }
  },
};

export default command;
