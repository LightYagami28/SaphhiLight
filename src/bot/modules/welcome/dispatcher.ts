import { GuildMember, Role, TextChannel } from "discord.js";
import { inSequence } from "@shared/async";
import { listWelcomeMessages, pickWeighted, WelcomeMessage } from "@database/repositories/welcome";
import { hasBoostedBefore, recordFirstBoost } from "@database/repositories/boostHistory";
import { WelcomeMessageType } from "@shared/constants";
import { applyVariables } from "@shared/variables";

function groupMessages(messages: WelcomeMessage[]): WelcomeMessage[] {
  const grouped = new Map<string, WelcomeMessage[]>();
  const singles: WelcomeMessage[] = [];
  for (const m of messages) {
    if (!m.enabled) continue;
    if (m.groupId) {
      const arr = grouped.get(m.groupId) ?? [];
      arr.push(m);
      grouped.set(m.groupId, arr);
    } else {
      singles.push(m);
    }
  }
  const picked = [...grouped.values()].map((group) => pickWeighted(group)).filter((m): m is WelcomeMessage => !!m);
  return [...singles, ...picked];
}

async function deliver(member: GuildMember, message: WelcomeMessage, role?: Role): Promise<void> {
  const vars = {
    user: {
      id: member.id,
      username: member.user.username,
      displayName: member.displayName,
      mention: `<@${member.id}>`,
      avatarUrl: member.user.displayAvatarURL(),
      accountCreatedAt: member.user.createdAt,
    },
    guild: {
      id: member.guild.id,
      name: member.guild.name,
      memberCount: member.guild.memberCount,
      iconUrl: member.guild.iconURL() ?? "",
      boostCount: member.guild.premiumSubscriptionCount ?? 0,
    },
    role: role ? { id: role.id, name: role.name, mention: `<@&${role.id}>` } : undefined,
  };

  const text = message.content.text ? applyVariables(message.content.text, vars) : undefined;
  const payload = { content: text, embeds: (message.content.embeds as any[]) ?? [] };

  const settings = message.settings;
  const send = async () => {
    if (message.isDm || !message.channelId) {
      await member.send(payload).catch(() => null);
      return;
    }
    const channel = await member.guild.channels.fetch(message.channelId).catch(() => null);
    if (!channel?.isTextBased()) return;
    const sent = await (channel as TextChannel).send(payload).catch(() => null);
    if (sent && settings.deleteAfterSeconds) {
      setTimeout(() => sent.delete().catch(() => null), settings.deleteAfterSeconds * 1000);
    }
  };

  if (settings.sendAfterSeconds) setTimeout(send, settings.sendAfterSeconds * 1000);
  else await send();
}

function isSkipped(member: GuildMember, type: WelcomeMessageType, settings: WelcomeMessage["settings"]): boolean {
  if (settings.ignoreBots && member.user.bot) return true;
  if (settings.ignoreUsers?.includes(member.id)) return true;
  if (type === "join" && settings.waitForRulesScreening && member.pending) return true;
  if (type === "boost" && settings.onlyFirstTimeBoost) {
    if (hasBoostedBefore(member.guild.id, member.id)) return true;
    recordFirstBoost(member.guild.id, member.id);
  }
  if (type === "leave" && settings.requireMembershipDurationMs) {
    return Date.now() - (member.joinedTimestamp ?? 0) < settings.requireMembershipDurationMs;
  }
  return false;
}

export async function sendWelcomeMessage(member: GuildMember, type: WelcomeMessageType, extra?: { role?: Role }): Promise<void> {
  const candidates = groupMessages(listWelcomeMessages(member.guild.id, type));
  await inSequence(candidates, async (message) => {
    if (!isSkipped(member, type, message.settings)) await deliver(member, message, extra?.role);
  });
}
