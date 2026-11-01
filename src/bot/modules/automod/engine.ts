import { Message } from "discord.js";
import { listAutomodRules } from "@database/repositories/automod";
import { isRoleImmune, getModSettings } from "@database/repositories/moderation";
import { firstMatch, inSequence } from "@shared/async";
import { AutomodAction, AutomodRuleType } from "@shared/constants";
import { warnMember, muteMember, kickMember, banMember } from "@bot/modules/moderation/caseManager";
import { checkAiModeration, sensitivityThreshold } from "./aiModeration";

const INVITE_RE = /(discord\.gg|discord(?:app)?\.com\/invite)\/[a-z0-9-]+/i;
const LINK_RE = /https?:\/\/[^\s]+/i;

interface RecentMessageEntry {
  timestamps: number[];
  lastContent: string;
  repeatCount: number;
}

const recentMessages = new Map<string, RecentMessageEntry>();

function recentKeyFor(guildId: string, userId: string): string {
  return `${guildId}:${userId}`;
}

function trackMessage(guildId: string, userId: string, content: string): RecentMessageEntry {
  const key = recentKeyFor(guildId, userId);
  const now = Date.now();
  let entry = recentMessages.get(key);
  if (!entry) {
    entry = { timestamps: [], lastContent: "", repeatCount: 0 };
    recentMessages.set(key, entry);
  }
  entry.timestamps = entry.timestamps.filter((t) => now - t < 10_000);
  entry.timestamps.push(now);
  entry.repeatCount = content && content === entry.lastContent ? entry.repeatCount + 1 : 0;
  entry.lastContent = content;
  return entry;
}

async function reportAction(message: Message<true>, ruleName: string): Promise<void> {
  const settings = getModSettings(message.guild.id);
  if (!settings.reportChannelId) return;
  const channel = await message.guild.channels.fetch(settings.reportChannelId).catch(() => null);
  if (channel?.isTextBased()) {
    await channel.send(`⚠️ Auto-moderation triggered by <@${message.author.id}> (\`${ruleName}\`) in <#${message.channelId}>.`);
  }
}

async function applyAction(action: AutomodAction, message: Message<true>, ruleName: string): Promise<void> {
  const guild = message.guild;
  const bot = guild.members.me!.user;
  const reason = `Auto-moderation: ${ruleName}`;
  switch (action) {
    case "delete":
      await message.delete().catch(() => null);
      break;
    case "warn":
      await warnMember(guild, message.author, bot, reason);
      break;
    case "mute":
      await muteMember(guild, message.author, bot, 10 * 60 * 1000, reason);
      break;
    case "kick":
      await kickMember(guild, message.author, bot, reason);
      break;
    case "ban":
      await banMember(guild, message.author, bot, reason);
      break;
    case "report":
      await reportAction(message, ruleName);
      break;
    case "message":
      await message.channel.send(`${message.author}, please follow the server rules.`).catch(() => null);
      break;
  }
}

async function applyActions(message: Message<true>, actions: AutomodAction[], ruleName: string): Promise<void> {
  if (!message.member) return;
  await inSequence(actions, (action) => applyAction(action, message, ruleName));
}

function ruleApplies(rule: { includeRoles: string[]; excludeRoles: string[]; includeChannels: string[]; excludeChannels: string[] }, message: Message<true>): boolean {
  const roleIds = new Set(message.member?.roles.cache.keys() ?? []);
  if (rule.excludeRoles.some((r) => roleIds.has(r))) return false;
  if (rule.includeRoles.length && !rule.includeRoles.some((r) => roleIds.has(r))) return false;
  if (rule.excludeChannels.includes(message.channelId)) return false;
  if (rule.includeChannels.length && !rule.includeChannels.includes(message.channelId)) return false;
  return true;
}

function checkKeyword(config: Record<string, unknown>, content: string): boolean {
  const words = (config.words as string[] | undefined) ?? [];
  const useRegex = !!config.regex;
  return words.some((w) => {
    try {
      return useRegex ? new RegExp(w, "i").test(content) : content.toLowerCase().includes(w.toLowerCase());
    } catch {
      return false;
    }
  });
}

type Rule = ReturnType<typeof listAutomodRules>[number];

async function isTriggered(rule: Rule, message: Message<true>, entry: RecentMessageEntry): Promise<boolean> {
  const config = rule.config;
  switch (rule.type as AutomodRuleType) {
    case "keyword":
      return checkKeyword(config, message.content);
    case "invite_link":
      return INVITE_RE.test(message.content);
    case "link":
      return LINK_RE.test(message.content);
    case "spam":
      return entry.timestamps.length >= Number(config.messageThreshold ?? 5);
    case "mention_spam":
      return message.mentions.users.size + message.mentions.roles.size >= Number(config.mentionThreshold ?? 5);
    case "advanced": {
      const operator = (config.operator as string) ?? "=";
      const threshold = Number(config.repeatThreshold ?? 3);
      return operator === ">=" ? entry.repeatCount >= threshold : entry.repeatCount === threshold;
    }
    case "ai": {
      const sensitivity = (config.sensitivity as "low" | "medium" | "high") ?? "medium";
      const result = await checkAiModeration(message.content);
      return result.flagged && result.maxScore >= sensitivityThreshold(sensitivity);
    }
    default:
      return false;
  }
}

export async function scanMessage(message: Message<true>): Promise<void> {
  if (message.author.bot) return;
  if (isRoleImmune(message.guildId, [...(message.member?.roles.cache.keys() ?? [])], "global")) return;

  const rules = listAutomodRules(message.guildId, true);
  const entry = trackMessage(message.guildId, message.author.id, message.content);

  const hit = await firstMatch(rules, (rule) => ruleApplies(rule, message) && isTriggered(rule, message, entry));
  if (hit) await applyActions(message, hit.actions, hit.name);
}
