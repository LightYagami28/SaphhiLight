import { Message } from "discord.js";
import { listAutomodRules } from "@database/repositories/automod";
import { isRoleImmune } from "@database/repositories/moderation";
import { AutomodAction, AutomodRuleType } from "@shared/constants";
import { warnMember, muteMember, kickMember, banMember } from "@bot/modules/moderation/caseManager";
import { getModSettings } from "@database/repositories/moderation";
import { checkAiModeration, sensitivityThreshold } from "./aiModeration";

const INVITE_RE = /(discord\.gg|discord(?:app)?\.com\/invite)\/[a-z0-9-]+/i;
const LINK_RE = /https?:\/\/[^\s]+/gi;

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

async function applyActions(message: Message<true>, actions: AutomodAction[], ruleName: string): Promise<void> {
  const guild = message.guild;
  const member = message.member;
  if (!member) return;
  const bot = guild.members.me!.user;

  for (const action of actions) {
    switch (action) {
      case "delete":
        await message.delete().catch(() => null);
        break;
      case "warn":
        await warnMember(guild, message.author, bot, `Auto-moderation: ${ruleName}`);
        break;
      case "mute":
        await muteMember(guild, message.author, bot, 10 * 60 * 1000, `Auto-moderation: ${ruleName}`);
        break;
      case "kick":
        await kickMember(guild, message.author, bot, `Auto-moderation: ${ruleName}`);
        break;
      case "ban":
        await banMember(guild, message.author, bot, `Auto-moderation: ${ruleName}`);
        break;
      case "report": {
        const settings = getModSettings(guild.id);
        if (settings.reportChannelId) {
          const channel = await guild.channels.fetch(settings.reportChannelId).catch(() => null);
          if (channel?.isTextBased()) {
            await channel.send(`⚠️ Auto-moderation triggered by <@${message.author.id}> (\`${ruleName}\`) in <#${message.channelId}>.`);
          }
        }
        break;
      }
      case "message":
        await message.channel.send(`${message.author}, please follow the server rules.`).catch(() => null);
        break;
    }
  }
}

function ruleApplies(rule: { includeRoles: string[]; excludeRoles: string[]; includeChannels: string[]; excludeChannels: string[] }, message: Message<true>): boolean {
  const roleIds = [...(message.member?.roles.cache.keys() ?? [])];
  if (rule.excludeRoles.some((r) => roleIds.includes(r))) return false;
  if (rule.includeRoles.length && !rule.includeRoles.some((r) => roleIds.includes(r))) return false;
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

export async function scanMessage(message: Message<true>): Promise<void> {
  if (message.author.bot) return;
  if (isRoleImmune(message.guildId, [...(message.member?.roles.cache.keys() ?? [])], "global")) return;

  const rules = listAutomodRules(message.guildId, true);
  const entry = trackMessage(message.guildId, message.author.id, message.content);

  for (const rule of rules) {
    if (!ruleApplies(rule, message)) continue;

    let triggered = false;
    switch (rule.type as AutomodRuleType) {
      case "keyword":
        triggered = checkKeyword(rule.config, message.content);
        break;
      case "invite_link":
        triggered = INVITE_RE.test(message.content);
        break;
      case "link":
        triggered = LINK_RE.test(message.content);
        break;
      case "spam": {
        const threshold = Number(rule.config.messageThreshold ?? 5);
        triggered = entry.timestamps.length >= threshold;
        break;
      }
      case "mention_spam": {
        const threshold = Number(rule.config.mentionThreshold ?? 5);
        triggered = message.mentions.users.size + message.mentions.roles.size >= threshold;
        break;
      }
      case "advanced": {
        const operator = (rule.config.operator as string) ?? "=";
        const threshold = Number(rule.config.repeatThreshold ?? 3);
        triggered = operator === ">=" ? entry.repeatCount >= threshold : entry.repeatCount === threshold;
        break;
      }
      case "ai": {
        const sensitivity = (rule.config.sensitivity as "low" | "medium" | "high") ?? "medium";
        const result = await checkAiModeration(message.content);
        triggered = result.flagged && result.maxScore >= sensitivityThreshold(sensitivity);
        break;
      }
    }

    if (triggered) {
      await applyActions(message, rule.actions, rule.name);
      return;
    }
  }
}
