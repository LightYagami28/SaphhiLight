import { PermissionFlagsBits, SlashCommandBuilder, SlashCommandStringOption } from "discord.js";
import { SlashOnlyCommand } from "@bot/structures/command";
import { createAutomodRule, listAutomodRules, updateAutomodRule, deleteAutomodRule, getJoinGuardConfig, updateJoinGuardConfig, JoinGuardConfig } from "@database/repositories/automod";
import { AutomodAction, AutomodRuleType } from "@shared/constants";
import { successEmbed, infoEmbed, errorEmbed } from "@bot/utils/embeds";

function parseActions(input: string): AutomodAction[] {
  return input
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is AutomodAction => ["delete", "warn", "mute", "kick", "ban", "report", "message"].includes(s));
}

const actionsOption = (o: SlashCommandStringOption) => o.setName("actions").setDescription("Comma-separated: delete,warn,mute,kick,ban,report,message").setRequired(true);

type Interaction = Parameters<SlashOnlyCommand["execute"]>[0];

function isJoinGuardAction(value: string): value is JoinGuardConfig["action"] {
  return value === "kick" || value === "ban" || value === "quarantine_role" || value === "log_only";
}

function buildRuleSpec(interaction: Interaction, sub: string): { type: AutomodRuleType; config: Record<string, unknown> } {
  const o = interaction.options;
  switch (sub) {
    case "addkeyword":
      return { type: "keyword", config: { words: o.getString("words", true).split(","), regex: o.getBoolean("regex") ?? false } };
    case "addspam":
      return { type: "spam", config: { messageThreshold: o.getInteger("threshold", true) } };
    case "addmentionspam":
      return { type: "mention_spam", config: { mentionThreshold: o.getInteger("threshold", true) } };
    case "addinvite":
      return { type: "invite_link", config: {} };
    case "addlink":
      return { type: "link", config: {} };
    default:
      return { type: "ai", config: { sensitivity: o.getString("sensitivity", true) } };
  }
}

async function addRule(interaction: Interaction, sub: string): Promise<void> {
  const name = interaction.options.getString("name", true);
  const actions = parseActions(interaction.options.getString("actions", true));
  if (!actions.length) {
    await interaction.reply({ embeds: [errorEmbed("No valid actions provided.")], ephemeral: true });
    return;
  }
  const { type, config } = buildRuleSpec(interaction, sub);
  const rule = createAutomodRule({
    guildId: interaction.guildId,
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
}

function describeRule(r: ReturnType<typeof listAutomodRules>[number]): string {
  const state = r.enabled ? "enabled" : "disabled";
  return `\`#${r.id}\` **${r.name}** (${r.type}) - ${state} - actions: ${r.actions.join(", ")}`;
}

async function listRules(interaction: Interaction): Promise<void> {
  const rules = listAutomodRules(interaction.guildId);
  if (!rules.length) {
    await interaction.reply({ embeds: [infoEmbed("No automod rules configured.")] });
    return;
  }
  await interaction.reply({ embeds: [infoEmbed(rules.map(describeRule).join("\n"))] });
}

async function removeRule(interaction: Interaction): Promise<void> {
  const ok = deleteAutomodRule(interaction.guildId, interaction.options.getInteger("id", true));
  await interaction.reply({ embeds: [ok ? successEmbed("Rule deleted.") : errorEmbed("Rule not found.")] });
}

async function toggleRule(interaction: Interaction): Promise<void> {
  const enabled = interaction.options.getBoolean("enabled", true);
  const updated = updateAutomodRule(interaction.guildId, interaction.options.getInteger("id", true), { enabled });
  const state = updated?.enabled ? "enabled" : "disabled";
  await interaction.reply({ embeds: [updated ? successEmbed(`Rule ${state}.`) : errorEmbed("Rule not found.")] });
}

async function configureJoinGuard(interaction: Interaction): Promise<void> {
  const o = interaction.options;
  const patch: Partial<Omit<JoinGuardConfig, "guildId">> = {};
  const enabled = o.getBoolean("enabled");
  const minAge = o.getInteger("minaccountagehours");
  const blockAvatar = o.getBoolean("blockdefaultavatar");
  const action = o.getString("action");
  const logChannel = o.getChannel("logchannel");
  if (enabled !== null) patch.enabled = enabled;
  if (minAge !== null) patch.minAccountAgeHours = minAge;
  if (blockAvatar !== null) patch.blockDefaultAvatar = blockAvatar;
  if (action && isJoinGuardAction(action)) patch.action = action;
  if (logChannel) patch.logChannelId = logChannel.id;
  const updated = updateJoinGuardConfig(interaction.guildId, patch);
  const state = updated.enabled ? "enabled" : "disabled";
  await interaction.reply({ embeds: [successEmbed(`Join Guard ${state}. Min age: ${updated.minAccountAgeHours}h, action: ${updated.action}.`)] });
}

async function joinGuardStatus(interaction: Interaction): Promise<void> {
  const c = getJoinGuardConfig(interaction.guildId);
  const logChannel = c.logChannelId ? `<#${c.logChannelId}>` : "None";
  const text = `**Enabled:** ${c.enabled}\n**Min account age:** ${c.minAccountAgeHours}h\n**Block default avatar:** ${c.blockDefaultAvatar}\n**Action:** ${c.action}\n**Log channel:** ${logChannel}`;
  await interaction.reply({ embeds: [infoEmbed(text)] });
}

const handlers: Record<string, (interaction: Interaction, sub: string) => Promise<void>> = {
  "rule:list": listRules,
  "rule:remove": removeRule,
  "rule:toggle": toggleRule,
  "joinguard:configure": configureJoinGuard,
  "joinguard:status": joinGuardStatus,
};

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
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();
    if (group === "rule" && sub.startsWith("add")) return addRule(interaction, sub);
    await handlers[`${group}:${sub}`]?.(interaction, sub);
  },
};

export default command;
