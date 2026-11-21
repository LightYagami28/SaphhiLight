import { request } from "undici";
import { env } from "@shared/env";

const DISCORD_API = "https://discord.com/api/v10";

export interface SimpleChannel {
  id: string;
  name: string;
  type: number;
}

export interface SimpleRole {
  id: string;
  name: string;
  color: number;
  position: number;
}

interface DiscordChannelPayload {
  id: string;
  name: string;
  type: number;
}

interface DiscordRolePayload {
  id: string;
  name: string;
  color: number;
  position: number;
}

interface DiscordGuildSummaryPayload {
  id: string;
  name: string;
  icon: string | null;
  approximate_member_count?: number;
}

async function botGet<T>(path: string): Promise<T | null> {
  const res = await request(`${DISCORD_API}${path}`, {
    headers: { Authorization: `Bot ${env.discordToken}` },
  });
  if (res.statusCode !== 200) return null;
  return (await res.body.json()) as T;
}

const TEXTABLE_TYPES = new Set([0, 5, 15]); // GuildText, GuildAnnouncement, GuildForum

export async function fetchGuildChannels(guildId: string): Promise<SimpleChannel[]> {
  const channels = (await botGet<DiscordChannelPayload[]>(`/guilds/${guildId}/channels`)) ?? [];
  return channels.filter((c) => TEXTABLE_TYPES.has(c.type)).map((c) => ({ id: c.id, name: c.name, type: c.type }));
}

export async function fetchGuildRoles(guildId: string): Promise<SimpleRole[]> {
  const roles = (await botGet<DiscordRolePayload[]>(`/guilds/${guildId}/roles`)) ?? [];
  return roles.filter((r) => r.name !== "@everyone").sort((a, b) => b.position - a.position).map((r) => ({ id: r.id, name: r.name, color: r.color, position: r.position }));
}

export interface ApiRoleRecord {
  id: string;
  position: number;
  managed: boolean;
  permissions: bigint;
}

let cachedBotUserId: string | null = null;

export async function fetchBotUserId(): Promise<string | null> {
  if (cachedBotUserId) return cachedBotUserId;
  const me = await botGet<{ id: string }>("/users/@me");
  if (!me?.id) return null;
  cachedBotUserId = me.id;
  return cachedBotUserId;
}

export async function fetchGuildRoleRecords(guildId: string): Promise<ApiRoleRecord[] | null> {
  const roles = await botGet<{ id: string; position: number; managed?: boolean; permissions: string }[]>(`/guilds/${guildId}/roles`);
  if (!roles) return null;
  try {
    return roles.map((role) => ({
      id: role.id,
      position: role.position,
      managed: !!role.managed,
      permissions: BigInt(role.permissions),
    }));
  } catch {
    return null;
  }
}

export async function fetchMemberRoleIds(guildId: string, userId: string): Promise<string[] | null> {
  const member = await botGet<{ roles?: string[] }>(`/guilds/${guildId}/members/${userId}`);
  if (!member || !Array.isArray(member.roles)) return null;
  return member.roles;
}

export async function fetchGuildOwnerId(guildId: string): Promise<string | null> {
  const guild = await botGet<{ owner_id?: string }>(`/guilds/${guildId}`);
  return guild?.owner_id ?? null;
}

/** Channel lookup used to prove a social subscription target belongs to the guild being edited. */
export async function fetchChannelGuild(channelId: string): Promise<{ guildId: string | null; type: number } | null> {
  const channel = await botGet<{ guild_id?: string | null; type?: number }>(`/channels/${channelId}`);
  if (!channel || typeof channel.type !== "number") return null;
  return { guildId: channel.guild_id ?? null, type: channel.type };
}

export async function fetchGuildSummary(guildId: string): Promise<{ id: string; name: string; iconUrl: string | null; memberCount: number } | null> {
  const guild = await botGet<DiscordGuildSummaryPayload>(`/guilds/${guildId}?with_counts=true`);
  if (!guild) return null;
  return {
    id: guild.id,
    name: guild.name,
    iconUrl: guild.icon ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png` : null,
    memberCount: guild.approximate_member_count ?? 0,
  };
}
