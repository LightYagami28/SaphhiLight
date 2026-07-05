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

async function botGet<T>(path: string): Promise<T | null> {
  const res = await request(`${DISCORD_API}${path}`, {
    headers: { Authorization: `Bot ${env.discordToken}` },
  });
  if (res.statusCode !== 200) return null;
  return (await res.body.json()) as T;
}

const TEXTABLE_TYPES = new Set([0, 5, 15]); // GuildText, GuildAnnouncement, GuildForum

export async function fetchGuildChannels(guildId: string): Promise<SimpleChannel[]> {
  const channels = (await botGet<any[]>(`/guilds/${guildId}/channels`)) ?? [];
  return channels.filter((c) => TEXTABLE_TYPES.has(c.type)).map((c) => ({ id: c.id, name: c.name, type: c.type }));
}

export async function fetchGuildRoles(guildId: string): Promise<SimpleRole[]> {
  const roles = (await botGet<any[]>(`/guilds/${guildId}/roles`)) ?? [];
  return roles.filter((r) => r.name !== "@everyone").sort((a, b) => b.position - a.position).map((r) => ({ id: r.id, name: r.name, color: r.color, position: r.position }));
}

export async function fetchGuildSummary(guildId: string): Promise<{ id: string; name: string; iconUrl: string | null; memberCount: number } | null> {
  const guild = await botGet<any>(`/guilds/${guildId}?with_counts=true`);
  if (!guild) return null;
  return {
    id: guild.id,
    name: guild.name,
    iconUrl: guild.icon ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png` : null,
    memberCount: guild.approximate_member_count ?? 0,
  };
}
