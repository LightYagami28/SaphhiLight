import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { updateModSettings, addImmuneRole, removeImmuneRole, listImmuneRoles } from "@database/repositories/moderation";
import { parseDuration, formatDurationMs } from "@shared/time";
import { IMMUNITY_SCOPES, parseChoice } from "@shared/constants";
import { successEmbed, infoEmbed, errorEmbed } from "@bot/utils/embeds";

type Interaction = Parameters<SlashOnlyCommand["execute"]>[0];

function collectSettingsPatch(interaction: Interaction): Record<string, unknown> {
  const o = interaction.options;
  const patch: Record<string, unknown> = {};
  const flags = { dmOnPunish: "dmonpunish", dmOnUnpunish: "dmonunpunish", mandatoryReason: "mandatoryreason" };
  for (const [key, option] of Object.entries(flags)) {
    const value = o.getBoolean(option);
    if (value !== null) patch[key] = value;
  }
  const modLog = o.getChannel("modlogchannel");
  const report = o.getChannel("reportchannel");
  if (modLog) patch.modLogChannelId = modLog.id;
  if (report) patch.reportChannelId = report.id;
  return patch;
}

async function update(interaction: Interaction): Promise<void> {
  const patch = collectSettingsPatch(interaction);
  const durationInput = interaction.options.getString("defaultmuteduration");
  if (durationInput) {
    const ms = parseDuration(durationInput);
    if (!ms) {
      await interaction.reply({ embeds: [errorEmbed("Could not parse that duration.")], ephemeral: true });
      return;
    }
    patch.defaultMuteDurationMs = ms;
  }
  const updated = updateModSettings(interaction.guildId, patch);
  await interaction.reply({ embeds: [successEmbed(`Settings updated. Default mute duration: ${formatDurationMs(updated.defaultMuteDurationMs)}.`)] });
}

async function immuneAdd(interaction: Interaction): Promise<void> {
  addImmuneRole(interaction.guildId, interaction.options.getRole("role", true).id, parseChoice(IMMUNITY_SCOPES, interaction.options.getString("scope", true), "Ambito immunità"));
  await interaction.reply({ embeds: [successEmbed("Immune role added.")] });
}

async function immuneRemove(interaction: Interaction): Promise<void> {
  removeImmuneRole(interaction.guildId, interaction.options.getRole("role", true).id, parseChoice(IMMUNITY_SCOPES, interaction.options.getString("scope", true), "Ambito immunità"));
  await interaction.reply({ embeds: [successEmbed("Immune role removed.")] });
}

async function immuneList(interaction: Interaction): Promise<void> {
  const roles = listImmuneRoles(interaction.guildId);
  const text = roles.length ? roles.map((r) => `<@&${r.roleId}> - ${r.scope}`).join("\n") : "No immune roles configured.";
  await interaction.reply({ embeds: [infoEmbed(text)] });
}

const handlers: Record<string, (interaction: Interaction) => Promise<void>> = {
  "null:update": update,
  "immune:add": immuneAdd,
  "immune:remove": immuneRemove,
  "immune:list": immuneList,
};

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
    const key = `${interaction.options.getSubcommandGroup(false)}:${interaction.options.getSubcommand()}`;
    await handlers[key]?.(interaction);
  },
};

export default command;
