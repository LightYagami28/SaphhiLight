import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { createAutomodRule, listAutomodRules, updateAutomodRule, deleteAutomodRule, getJoinGuardConfig, updateJoinGuardConfig } from "@database/repositories/automod";
import { AutomodAction } from "@shared/constants";
import { successEmbed, infoEmbed, errorEmbed } from "@bot/utils/embeds";

function parseActions(input: string): AutomodAction[] {
  return input
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is AutomodAction => ["delete", "warn", "mute", "kick", "ban", "report", "message"].includes(s));
}

const actionsOption = (o: any) => o.setName("actions").setDescription("Comma-separated: delete,warn,mute,kick,ban,report,message").setRequired(true);

const command: SlashOnlyCommand = {
  kind: "slash",
  category: "config",
  data: new SlashCommandBuilder()
    .setName("automod")
    .setDescription("Configure auto-moderation")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommandGroup((group) =>
      group
        .setName("rule")
        .setDescription("Manage automod rules")
        .addSubcommand((sub) =>
          sub
            .setName("addkeyword")
            .setDescription("Add a keyword/regex filter rule")
            .addStringOption((o) => o.setName("name").setDescription("Rule name").setRequired(true))
            .addStringOption((o) => o.setName("words").setDescription("Comma-separated words or regex patterns").setRequired(true))
            .addStringOption(actionsOption)
            .addBooleanOption((o) => o.setName("regex").setDescription("Treat words as regex patterns")),
        )
        .addSubcommand((sub) =>
          sub
            .setName("addspam")
            .setDescription("Add a message-spam rule")
            .addStringOption((o) => o.setName("name").setDescription("Rule name").setRequired(true))
            .addIntegerOption((o) => o.setName("threshold").setDescription("Messages within 10s to trigger").setRequired(true))
            .addStringOption(actionsOption),
        )
        .addSubcommand((sub) =>
          sub
            .setName("addmentionspam")
            .setDescription("Add a mention-spam rule")
            .addStringOption((o) => o.setName("name").setDescription("Rule name").setRequired(true))
            .addIntegerOption((o) => o.setName("threshold").setDescription("Mentions in one message to trigger").setRequired(true))
            .addStringOption(actionsOption),
        )
        .addSubcommand((sub) =>
          sub
            .setName("addai")
            .setDescription("Add an AI-based content filter (requires OPENAI_API_KEY on the host)")
            .addStringOption((o) => o.setName("name").setDescription("Rule name").setRequired(true))
            .addStringOption((o) =>
              o
                .setName("sensitivity")
                .setDescription("Sensitivity")
                .setRequired(true)
                .addChoices({ name: "low", value: "low" }, { name: "medium", value: "medium" }, { name: "high", value: "high" }),
            )
            .addStringOption(actionsOption),
        )
        .addSubcommand((sub) =>
          sub
            .setName("addinvite")
            .setDescription("Add a Discord invite link filter")
            .addStringOption((o) => o.setName("name").setDescription("Rule name").setRequired(true))
            .addStringOption(actionsOption),
        )
        .addSubcommand((sub) =>
          sub
            .setName("addlink")
            .setDescription("Add a generic link filter")
            .addStringOption((o) => o.setName("name").setDescription("Rule name").setRequired(true))
            .addStringOption(actionsOption),
        )
        .addSubcommand((sub) => sub.setName("list").setDescription("List all rules"))
        .addSubcommand((sub) => sub.setName("remove").setDescription("Delete a rule").addIntegerOption((o) => o.setName("id").setDescription("Rule ID").setRequired(true)))
        .addSubcommand((sub) =>
          sub
            .setName("toggle")
            .setDescription("Enable/disable a rule")
            .addIntegerOption((o) => o.setName("id").setDescription("Rule ID").setRequired(true))
            .addBooleanOption((o) => o.setName("enabled").setDescription("Enabled?").setRequired(true)),
        ),
    )
    .addSubcommandGroup((group) =>
      group
        .setName("joinguard")
        .setDescription("Raid protection for new joins")
        .addSubcommand((sub) =>
          sub
            .setName("configure")
            .setDescription("Configure Join Guard")
            .addBooleanOption((o) => o.setName("enabled").setDescription("Enable Join Guard"))
            .addIntegerOption((o) => o.setName("minaccountagehours").setDescription("Minimum account age in hours"))
            .addBooleanOption((o) => o.setName("blockdefaultavatar").setDescription("Block accounts with default avatars"))
            .addStringOption((o) =>
              o
                .setName("action")
                .setDescription("Action to take")
                .addChoices({ name: "kick", value: "kick" }, { name: "ban", value: "ban" }, { name: "log_only", value: "log_only" }),
            )
            .addChannelOption((o) => o.setName("logchannel").setDescription("Channel to log flagged joins")),
        )
        .addSubcommand((sub) => sub.setName("status").setDescription("View current Join Guard configuration")),
    ),
  async execute(interaction) {
    const guildId = interaction.guildId;
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();

    if (group === "rule") {
      if (sub.startsWith("add")) {
        const name = interaction.options.getString("name", true);
        const actions = parseActions(interaction.options.getString("actions", true));
        if (!actions.length) return void interaction.reply({ embeds: [errorEmbed("No valid actions provided.")], ephemeral: true });

        let type: any;
        let config: Record<string, unknown> = {};
        if (sub === "addkeyword") {
          type = "keyword";
          config = { words: interaction.options.getString("words", true).split(","), regex: interaction.options.getBoolean("regex") ?? false };
        } else if (sub === "addspam") {
          type = "spam";
          config = { messageThreshold: interaction.options.getInteger("threshold", true) };
        } else if (sub === "addmentionspam") {
          type = "mention_spam";
          config = { mentionThreshold: interaction.options.getInteger("threshold", true) };
        } else if (sub === "addinvite") {
          type = "invite_link";
        } else if (sub === "addlink") {
          type = "link";
        } else if (sub === "addai") {
          type = "ai";
          config = { sensitivity: interaction.options.getString("sensitivity", true) };
        }

        const rule = createAutomodRule({
          guildId,
          name,
          type,
          enabled: true,
          config,
          actions,
          includeRoles: [],
          excludeRoles: [],
          includeChannels: [],
          excludeChannels: [],
        });
        await interaction.reply({ embeds: [successEmbed(`Rule **${rule.name}** created (ID \`${rule.id}\`).`)] });
        return;
      }

      if (sub === "list") {
        const rules = listAutomodRules(guildId);
        if (!rules.length) return void interaction.reply({ embeds: [infoEmbed("No automod rules configured.")] });
        await interaction.reply({
          embeds: [infoEmbed(rules.map((r) => `\`#${r.id}\` **${r.name}** (${r.type}) - ${r.enabled ? "enabled" : "disabled"} - actions: ${r.actions.join(", ")}`).join("\n"))],
        });
        return;
      }

      if (sub === "remove") {
        const ok = deleteAutomodRule(guildId, interaction.options.getInteger("id", true));
        await interaction.reply({ embeds: [ok ? successEmbed("Rule deleted.") : errorEmbed("Rule not found.")] });
        return;
      }

      if (sub === "toggle") {
        const updated = updateAutomodRule(guildId, interaction.options.getInteger("id", true), { enabled: interaction.options.getBoolean("enabled", true) });
        await interaction.reply({ embeds: [updated ? successEmbed(`Rule ${updated.enabled ? "enabled" : "disabled"}.`) : errorEmbed("Rule not found.")] });
        return;
      }
    }

    if (group === "joinguard") {
      if (sub === "configure") {
        const patch: any = {};
        const enabled = interaction.options.getBoolean("enabled");
        const minAge = interaction.options.getInteger("minaccountagehours");
        const blockAvatar = interaction.options.getBoolean("blockdefaultavatar");
        const action = interaction.options.getString("action");
        const logChannel = interaction.options.getChannel("logchannel");
        if (enabled !== null) patch.enabled = enabled;
        if (minAge !== null) patch.minAccountAgeHours = minAge;
        if (blockAvatar !== null) patch.blockDefaultAvatar = blockAvatar;
        if (action) patch.action = action;
        if (logChannel) patch.logChannelId = logChannel.id;
        const updated = updateJoinGuardConfig(guildId, patch);
        await interaction.reply({ embeds: [successEmbed(`Join Guard ${updated.enabled ? "enabled" : "disabled"}. Min age: ${updated.minAccountAgeHours}h, action: ${updated.action}.`)] });
        return;
      }
      if (sub === "status") {
        const c = getJoinGuardConfig(guildId);
        await interaction.reply({
          embeds: [
            infoEmbed(
              `**Enabled:** ${c.enabled}\n**Min account age:** ${c.minAccountAgeHours}h\n**Block default avatar:** ${c.blockDefaultAvatar}\n**Action:** ${c.action}\n**Log channel:** ${c.logChannelId ? `<#${c.logChannelId}>` : "None"}`,
            ),
          ],
        });
        return;
      }
    }
  },
};

export default command;
