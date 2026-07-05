import { request } from "undici";
import crypto from "node:crypto";
import { env } from "@shared/env";
import { encryptSecret, decryptSecret } from "@shared/crypto";
import { upsertDashboardUser, getDashboardUser } from "@database/repositories/dashboardUsers";

const DISCORD_API = "https://discord.com/api/v10";
const SCOPES = "identify guilds";

export function buildAuthorizeUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: env.clientId,
    redirect_uri: env.oauthRedirectUri,
    response_type: "code",
    scope: SCOPES,
    state,
    prompt: "consent",
  });
  return `https://discord.com/oauth2/authorize?${params.toString()}`;
}

export function generateState(): string {
  return crypto.randomBytes(24).toString("hex");
}

interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
}

async function exchangeCode(code: string): Promise<TokenResponse> {
  const res = await request(`${DISCORD_API}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.clientId,
      client_secret: env.clientSecret,
      grant_type: "authorization_code",
      code,
      redirect_uri: env.oauthRedirectUri,
    }).toString(),
  });
  if (res.statusCode !== 200) throw new Error(`Discord token exchange failed (${res.statusCode})`);
  return (await res.body.json()) as TokenResponse;
}

async function refreshAccessToken(refreshToken: string): Promise<TokenResponse> {
  const res = await request(`${DISCORD_API}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.clientId,
      client_secret: env.clientSecret,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }).toString(),
  });
  if (res.statusCode !== 200) throw new Error(`Discord token refresh failed (${res.statusCode})`);
  return (await res.body.json()) as TokenResponse;
}

export interface DiscordUser {
  id: string;
  username: string;
  avatar: string | null;
}

export interface DiscordGuildSummary {
  id: string;
  name: string;
  icon: string | null;
  owner: boolean;
  permissions: string;
}

/** Completes the OAuth2 code exchange, persists the (encrypted) tokens, and returns the logged-in user's id. */
export async function completeLogin(code: string): Promise<string> {
  const tokens = await exchangeCode(code);
  const userRes = await request(`${DISCORD_API}/users/@me`, {
    headers: { Authorization: `${tokens.token_type} ${tokens.access_token}` },
  });
  if (userRes.statusCode !== 200) throw new Error("Failed to fetch Discord profile");
  const user = (await userRes.body.json()) as DiscordUser;

  upsertDashboardUser({
    discordId: user.id,
    username: user.username,
    avatarUrl: user.avatar ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png` : null,
    accessToken: encryptSecret(tokens.access_token),
    refreshToken: encryptSecret(tokens.refresh_token),
    tokenExpiresAt: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
  });

  return user.id;
}

async function getValidAccessToken(discordId: string): Promise<string> {
  const record = getDashboardUser(discordId);
  if (!record) throw new Error("Not logged in");

  if (new Date(record.tokenExpiresAt).getTime() > Date.now() + 30_000) {
    return decryptSecret(record.accessToken);
  }

  const refreshed = await refreshAccessToken(decryptSecret(record.refreshToken));
  upsertDashboardUser({
    ...record,
    accessToken: encryptSecret(refreshed.access_token),
    refreshToken: encryptSecret(refreshed.refresh_token),
    tokenExpiresAt: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
  });
  return refreshed.access_token;
}

/** Fetches the user's guild list fresh from Discord every call - never trust a client-submitted permission claim. */
export async function fetchManagedGuilds(discordId: string): Promise<DiscordGuildSummary[]> {
  const token = await getValidAccessToken(discordId);
  const res = await request(`${DISCORD_API}/users/@me/guilds`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.statusCode !== 200) throw new Error("Failed to fetch guilds");
  const guilds = (await res.body.json()) as DiscordGuildSummary[];
  const MANAGE_GUILD = 0x20n;
  const ADMINISTRATOR = 0x8n;
  return guilds.filter((g) => g.owner || (BigInt(g.permissions) & (MANAGE_GUILD | ADMINISTRATOR)) !== 0n);
}

/** Server-side authorization check: is this Discord user currently allowed to manage this specific guild? Always call before any guild-scoped read/write. */
export async function userCanManageGuild(discordId: string, guildId: string): Promise<boolean> {
  const guilds = await fetchManagedGuilds(discordId);
  return guilds.some((g) => g.id === guildId);
}
