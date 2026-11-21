import { listAutomodRules, createAutomodRule, deleteAutomodRule, updateAutomodRule } from "@database/repositories/automod";
import { listJoinRoles, addJoinRole, removeJoinRole, JoinRole } from "@database/repositories/joinRoles";
import { listWelcomeMessages, createWelcomeMessage, deleteWelcomeMessage, updateWelcomeMessage, WelcomeMessage } from "@database/repositories/welcome";
import { listRoleConnections, createRoleConnection, deleteRoleConnection, updateRoleConnection, RoleConnection, RoleConnectionCondition } from "@database/repositories/roleConnections";
import { listSubscriptions, addSubscription, removeSubscription, SocialSubscription } from "@database/repositories/social";
import { listCustomCommands, upsertCustomCommand, deleteCustomCommand, CustomCommand } from "@database/repositories/commands";
import {
  AUTOMOD_ACTIONS,
  AUTOMOD_RULE_TYPES,
  LOG_CATEGORIES,
  ROLE_CONNECTION_LOGIC,
  SOCIAL_PLATFORMS,
  WELCOME_MESSAGE_TYPES,
  AutomodAction,
  AutomodRuleType,
  RoleConnectionLogic,
  SocialPlatform,
  WelcomeMessageType,
  parseChoice,
} from "@shared/constants";

export interface ModuleField {
  name: string;
  label: string;
  type: "text" | "textarea" | "number" | "checkbox" | "channel" | "role" | "select";
  options?: { label: string; value: string }[];
  placeholder?: string;
}

export interface ModuleColumn {
  key: string;
  label: string;
}

export interface ModuleDefinition {
  key: string;
  title: string;
  description: string;
  columns: ModuleColumn[];
  createFields: ModuleField[];
  supportsToggle: boolean;
  list(guildId: string): unknown[];
  create(guildId: string, body: Record<string, string>): unknown;
  remove(guildId: string, id: number): boolean;
  toggle?(guildId: string, id: number, enabled: boolean): unknown;
  toRow(item: unknown): Record<string, string>;
}

function csvToArray(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function automodRuleConfig(body: Record<string, string>): Record<string, unknown> {
  if (body.type === "keyword") return { words: csvToArray(body.words) };
  if (body.type === "ai") return { sensitivity: body.sensitivity || "medium" };
  return { messageThreshold: Number(body.threshold ?? 5), mentionThreshold: Number(body.threshold ?? 5) };
}

function parseAutomodActions(values: string[]): AutomodAction[] {
  return values.filter((value): value is AutomodAction => (AUTOMOD_ACTIONS as readonly string[]).includes(value));
}

export const MODULES: Record<string, ModuleDefinition> = {
  automod: {
    key: "automod",
    title: "Auto Moderation",
    description: "Keyword, spam, mention-spam, invite-link, generic link, and AI-based filters.",
    columns: [
      { key: "id", label: "ID" },
      { key: "name", label: "Name" },
      { key: "type", label: "Type" },
      { key: "actions", label: "Actions" },
      { key: "enabled", label: "Enabled" },
    ],
    createFields: [
      { name: "name", label: "Rule name", type: "text" },
      {
        name: "type",
        label: "Type",
        type: "select",
        options: ["keyword", "spam", "mention_spam", "invite_link", "link", "ai"].map((t) => ({ label: t, value: t })),
      },
      { name: "words", label: "Words (keyword type, comma-separated)", type: "text" },
      { name: "threshold", label: "Threshold (spam/mention_spam)", type: "number" },
      { name: "sensitivity", label: "Sensitivity (ai type: low/medium/high)", type: "select", options: ["low", "medium", "high"].map((s) => ({ label: s, value: s })) },
      { name: "actions", label: "Actions (comma-separated: delete,warn,mute,kick,ban,report,message)", type: "text" },
    ],
    supportsToggle: true,
    list: (guildId) => listAutomodRules(guildId),
    create: (guildId, body) => {
      const config = automodRuleConfig(body);
      return createAutomodRule({
        guildId,
        name: body.name,
        type: parseChoice<AutomodRuleType>(AUTOMOD_RULE_TYPES, body.type, "Tipo regola automod"),
        enabled: true,
        config,
        actions: parseAutomodActions(csvToArray(body.actions)),
        includeRoles: [],
        excludeRoles: [],
        includeChannels: [],
        excludeChannels: [],
      });
    },
    remove: (guildId, id) => deleteAutomodRule(guildId, id),
    toggle: (guildId, id, enabled) => updateAutomodRule(guildId, id, { enabled }),
    toRow: (r: ReturnType<typeof listAutomodRules>[number]) => ({ id: String(r.id), name: r.name, type: r.type, actions: r.actions.join(", "), enabled: r.enabled ? "Yes" : "No" }),
  },

  joinroles: {
    key: "joinroles",
    title: "Join Roles",
    description: "Roles automatically assigned to new members.",
    columns: [
      { key: "id", label: "ID" },
      { key: "roleId", label: "Role" },
      { key: "delaySeconds", label: "Delay (s)" },
      { key: "isBotRole", label: "Bots only" },
    ],
    createFields: [
      { name: "roleId", label: "Role", type: "role" },
      { name: "delaySeconds", label: "Delay (seconds)", type: "number" },
      { name: "isBotRole", label: "Bots only", type: "checkbox" },
      { name: "requiresRulesScreening", label: "Wait for rules screening", type: "checkbox" },
    ],
    supportsToggle: false,
    list: (guildId) => listJoinRoles(guildId),
    create: (guildId, body) =>
      addJoinRole({
        guildId,
        roleId: body.roleId,
        delaySeconds: Number(body.delaySeconds ?? 0),
        isBotRole: body.isBotRole === "on" || body.isBotRole === "true",
        requiresRulesScreening: body.requiresRulesScreening === "on" || body.requiresRulesScreening === "true",
        userId: null,
      }),
    remove: (guildId, id) => removeJoinRole(guildId, id),
    toRow: (r: JoinRole) => ({ id: String(r.id), roleId: r.roleId, delaySeconds: String(r.delaySeconds), isBotRole: r.isBotRole ? "Yes" : "No" }),
  },

  welcome: {
    key: "welcome",
    title: "Welcome Messages",
    description: "Join/leave/boost/role messages with ${user}, ${server}, ${membercount} placeholders.",
    columns: [
      { key: "id", label: "ID" },
      { key: "type", label: "Type" },
      { key: "channelId", label: "Channel" },
      { key: "enabled", label: "Enabled" },
    ],
    createFields: [
      { name: "type", label: "Trigger", type: "select", options: ["join", "leave", "boost", "role"].map((t) => ({ label: t, value: t })) },
      { name: "channelId", label: "Channel", type: "channel" },
      { name: "text", label: "Message text", type: "textarea" },
    ],
    supportsToggle: true,
    list: (guildId) => listWelcomeMessages(guildId),
    create: (guildId, body) =>
      createWelcomeMessage({
        guildId,
        type: parseChoice<WelcomeMessageType>(WELCOME_MESSAGE_TYPES, body.type, "Tipo messaggio di benvenuto"),
        channelId: body.channelId || null,
        isDm: !body.channelId,
        content: { text: body.text },
        groupId: null,
        weight: 1,
        settings: {},
        enabled: true,
      }),
    remove: (guildId, id) => deleteWelcomeMessage(guildId, id),
    toggle: (guildId, id, enabled) => updateWelcomeMessage(guildId, id, { enabled }),
    toRow: (m: WelcomeMessage) => ({ id: String(m.id), type: m.type, channelId: m.isDm ? "DM" : m.channelId ?? "", enabled: m.enabled ? "Yes" : "No" }),
  },

  roleconnections: {
    key: "roleconnections",
    title: "Role Connections",
    description: "Automatically assign/remove a main role based on other roles (AND/OR conditions).",
    columns: [
      { key: "id", label: "ID" },
      { key: "mainRoleId", label: "Main role" },
      { key: "logic", label: "Logic" },
      { key: "conditions", label: "Conditions" },
      { key: "enabled", label: "Enabled" },
    ],
    createFields: [
      { name: "mainRoleId", label: "Main role", type: "role" },
      { name: "logic", label: "Logic", type: "select", options: [{ label: "AND", value: "AND" }, { label: "OR", value: "OR" }] },
      { name: "conditions", label: "Conditions (+roleId for has, -roleId for not-has, comma separated)", type: "text" },
    ],
    supportsToggle: true,
    list: (guildId) => listRoleConnections(guildId),
    create: (guildId, body) =>
      createRoleConnection({
        guildId,
        mainRoleId: body.mainRoleId,
        logic: parseChoice<RoleConnectionLogic>(ROLE_CONNECTION_LOGIC, body.logic, "Logica role connection"),
        conditions: csvToArray(body.conditions).map((t) => ({ has: t.startsWith("+"), roleId: t.slice(1) })),
        enabled: true,
      }),
    remove: (guildId, id) => deleteRoleConnection(guildId, id),
    toggle: (guildId, id, enabled) => updateRoleConnection(guildId, id, { enabled }),
    toRow: (c: RoleConnection) => ({ id: String(c.id), mainRoleId: c.mainRoleId, logic: c.logic, conditions: c.conditions.map((cond: RoleConnectionCondition) => `${cond.has ? "+" : "-"}${cond.roleId}`).join(" "), enabled: c.enabled ? "Yes" : "No" }),
  },

  social: {
    key: "social",
    title: "Social Notifications",
    description: "YouTube, Twitch and TikTok upload/live notifications.",
    columns: [
      { key: "id", label: "ID" },
      { key: "platform", label: "Platform" },
      { key: "externalId", label: "Account" },
      { key: "channelId", label: "Channel" },
    ],
    createFields: [
      { name: "platform", label: "Platform", type: "select", options: ["youtube", "twitch", "tiktok"].map((p) => ({ label: p, value: p })) },
      { name: "externalId", label: "YouTube channel ID / Twitch login / TikTok username", type: "text" },
      { name: "channelId", label: "Discord channel", type: "channel" },
      { name: "displayName", label: "Display name (for ${channel} variable)", type: "text" },
    ],
    supportsToggle: false,
    list: (guildId) => listSubscriptions(guildId),
    create: (guildId, body) =>
      addSubscription({
        guildId,
        platform: parseChoice<SocialPlatform>(SOCIAL_PLATFORMS, body.platform, "Piattaforma social"),
        externalId: body.externalId,
        displayName: body.displayName || null,
        channelId: body.channelId,
        webhookUrl: null,
        messageTemplate: null,
        pingRoleId: null,
        autoPublish: false,
        deleteWhenOffline: false,
      }),
    remove: (guildId, id) => removeSubscription(guildId, id),
    toRow: (s: SocialSubscription) => ({ id: String(s.id), platform: s.platform, externalId: s.externalId, channelId: s.channelId }),
  },

  customcommands: {
    key: "customcommands",
    title: "Custom Commands",
    description: "Simple auto-responder commands. Use /customcommand in Discord to add actions.",
    columns: [
      { key: "name", label: "Name" },
      { key: "actions", label: "Actions" },
      { key: "prefixEnabled", label: "Prefix" },
    ],
    createFields: [{ name: "name", label: "Command name", type: "text" }],
    supportsToggle: false,
    list: (guildId) => listCustomCommands(guildId),
    create: (guildId, body) => upsertCustomCommand(guildId, body.name, {}),
    remove: (guildId, id) => {
      const cmd = listCustomCommands(guildId).find((c) => c.id === id);
      return cmd ? deleteCustomCommand(guildId, cmd.name) : false;
    },
    toRow: (c: CustomCommand) => ({ id: String(c.id), name: c.name, actions: String(c.actions.length), prefixEnabled: c.prefixEnabled ? "Yes" : "No" }),
  },
};

export function getLoggingCategories() {
  return LOG_CATEGORIES;
}
