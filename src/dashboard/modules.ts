import * as GuildRepo from "@database/repositories/guildConfig";
import * as ModRepo from "@database/repositories/moderation";
import * as AutomodRepo from "@database/repositories/automod";
import * as JoinRoleRepo from "@database/repositories/joinRoles";
import * as WelcomeRepo from "@database/repositories/welcome";
import * as RoleConnRepo from "@database/repositories/roleConnections";
import * as LoggingRepo from "@database/repositories/logging";
import * as SocialRepo from "@database/repositories/social";
import * as CommandsRepo from "@database/repositories/commands";
import { LOG_CATEGORIES } from "@shared/constants";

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
  list(guildId: string): any[];
  create(guildId: string, body: Record<string, string>): any;
  remove(guildId: string, id: number): boolean;
  toggle?(guildId: string, id: number, enabled: boolean): any;
  toRow(item: any): Record<string, string>;
}

function csvToArray(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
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
    list: (guildId) => AutomodRepo.listAutomodRules(guildId),
    create: (guildId, body) => {
      const config =
        body.type === "keyword"
          ? { words: csvToArray(body.words) }
          : body.type === "ai"
            ? { sensitivity: body.sensitivity || "medium" }
            : { messageThreshold: Number(body.threshold ?? 5), mentionThreshold: Number(body.threshold ?? 5) };
      return AutomodRepo.createAutomodRule({
        guildId,
        name: body.name,
        type: body.type as any,
        enabled: true,
        config,
        actions: csvToArray(body.actions) as any,
        includeRoles: [],
        excludeRoles: [],
        includeChannels: [],
        excludeChannels: [],
      });
    },
    remove: (guildId, id) => AutomodRepo.deleteAutomodRule(guildId, id),
    toggle: (guildId, id, enabled) => AutomodRepo.updateAutomodRule(guildId, id, { enabled }),
    toRow: (r) => ({ id: String(r.id), name: r.name, type: r.type, actions: r.actions.join(", "), enabled: r.enabled ? "Yes" : "No" }),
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
    list: (guildId) => JoinRoleRepo.listJoinRoles(guildId),
    create: (guildId, body) =>
      JoinRoleRepo.addJoinRole({
        guildId,
        roleId: body.roleId,
        delaySeconds: Number(body.delaySeconds ?? 0),
        isBotRole: body.isBotRole === "on" || body.isBotRole === "true",
        requiresRulesScreening: body.requiresRulesScreening === "on" || body.requiresRulesScreening === "true",
        userId: null,
      }),
    remove: (guildId, id) => JoinRoleRepo.removeJoinRole(guildId, id),
    toRow: (r) => ({ id: String(r.id), roleId: r.roleId, delaySeconds: String(r.delaySeconds), isBotRole: r.isBotRole ? "Yes" : "No" }),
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
    list: (guildId) => WelcomeRepo.listWelcomeMessages(guildId),
    create: (guildId, body) =>
      WelcomeRepo.createWelcomeMessage({
        guildId,
        type: body.type as any,
        channelId: body.channelId || null,
        isDm: !body.channelId,
        content: { text: body.text },
        groupId: null,
        weight: 1,
        settings: {},
        enabled: true,
      }),
    remove: (guildId, id) => WelcomeRepo.deleteWelcomeMessage(guildId, id),
    toggle: (guildId, id, enabled) => WelcomeRepo.updateWelcomeMessage(guildId, id, { enabled }),
    toRow: (m) => ({ id: String(m.id), type: m.type, channelId: m.isDm ? "DM" : m.channelId ?? "", enabled: m.enabled ? "Yes" : "No" }),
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
    list: (guildId) => RoleConnRepo.listRoleConnections(guildId),
    create: (guildId, body) =>
      RoleConnRepo.createRoleConnection({
        guildId,
        mainRoleId: body.mainRoleId,
        logic: body.logic as any,
        conditions: csvToArray(body.conditions).map((t) => ({ has: t.startsWith("+"), roleId: t.slice(1) })),
        enabled: true,
      }),
    remove: (guildId, id) => RoleConnRepo.deleteRoleConnection(guildId, id),
    toggle: (guildId, id, enabled) => RoleConnRepo.updateRoleConnection(guildId, id, { enabled }),
    toRow: (c) => ({ id: String(c.id), mainRoleId: c.mainRoleId, logic: c.logic, conditions: c.conditions.map((cond: any) => `${cond.has ? "+" : "-"}${cond.roleId}`).join(" "), enabled: c.enabled ? "Yes" : "No" }),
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
    list: (guildId) => SocialRepo.listSubscriptions(guildId),
    create: (guildId, body) =>
      SocialRepo.addSubscription({
        guildId,
        platform: body.platform as any,
        externalId: body.externalId,
        displayName: body.displayName || null,
        channelId: body.channelId,
        webhookUrl: null,
        messageTemplate: null,
        pingRoleId: null,
        autoPublish: false,
        deleteWhenOffline: false,
      }),
    remove: (guildId, id) => SocialRepo.removeSubscription(guildId, id),
    toRow: (s) => ({ id: String(s.id), platform: s.platform, externalId: s.externalId, channelId: s.channelId }),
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
    list: (guildId) => CommandsRepo.listCustomCommands(guildId),
    create: (guildId, body) => CommandsRepo.upsertCustomCommand(guildId, body.name, {}),
    remove: (guildId, id) => {
      const cmd = CommandsRepo.listCustomCommands(guildId).find((c) => c.id === id);
      return cmd ? CommandsRepo.deleteCustomCommand(guildId, cmd.name) : false;
    },
    toRow: (c) => ({ id: String(c.id), name: c.name, actions: String(c.actions.length), prefixEnabled: c.prefixEnabled ? "Yes" : "No" }),
  },
};

export function getLoggingCategories() {
  return LOG_CATEGORIES;
}
