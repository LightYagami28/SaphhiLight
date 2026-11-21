import { db } from "@database/db";

export interface DashboardUser {
  discordId: string;
  username: string;
  avatarUrl: string | null;
  accessToken: string;
  refreshToken: string;
  tokenExpiresAt: string;
}

export function upsertDashboardUser(user: DashboardUser): void {
  db.prepare(
    `INSERT INTO dashboard_users (discord_id, username, avatar_url, access_token, refresh_token, token_expires_at, updated_at)
     VALUES (@discordId, @username, @avatarUrl, @accessToken, @refreshToken, @tokenExpiresAt, datetime('now'))
     ON CONFLICT(discord_id) DO UPDATE SET username=excluded.username, avatar_url=excluded.avatar_url,
       access_token=excluded.access_token, refresh_token=excluded.refresh_token,
       token_expires_at=excluded.token_expires_at, updated_at=datetime('now')`,
  ).run(user);
}

interface DashboardUserRow {
  discord_id: string;
  username: string;
  avatar_url: string | null;
  access_token: string;
  refresh_token: string;
  token_expires_at: string;
}

export function getDashboardUser(discordId: string): DashboardUser | null {
  const row = db
    .prepare<unknown[], DashboardUserRow>("SELECT * FROM dashboard_users WHERE discord_id = ?")
    .get(discordId);
  if (!row) return null;
  return {
    discordId: row.discord_id,
    username: row.username,
    avatarUrl: row.avatar_url,
    accessToken: row.access_token,
    refreshToken: row.refresh_token,
    tokenExpiresAt: row.token_expires_at,
  };
}
