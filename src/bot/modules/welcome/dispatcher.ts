import { GuildMember, Role, TextChannel } from "discord.js";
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

export async function sendWelcomeMessage(member: GuildMember, type: WelcomeMessageType, extra?: { role?: Role }): Promise<void> {
  const all = listWelcomeMessages(member.guild.id, type);
  const candidates = groupMessages(all);

  for (const message of candidates) {
    const settings = message.settings;
    if (settings.ignoreBots && member.user.bot) continue;
    if (settings.ignoreUsers?.includes(member.id)) continue;

    if (type === "join" && settings.waitForRulesScreening && member.pending) continue;

    if (type === "boost" && settings.onlyFirstTimeBoost) {
      if (hasBoostedBefore(member.guild.id, member.id)) continue;
      recordFirstBoost(member.guild.id, member.id);
    }

    if (type === "leave" && settings.requireMembershipDurationMs) {
      const joinedAt = member.joinedTimestamp ?? 0;
      if (Date.now() - joinedAt < settings.requireMembershipDurationMs) continue;
    }

    await deliver(member, message, extra?.role);
  }
}
