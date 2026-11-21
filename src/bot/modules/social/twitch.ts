import { request } from "undici";
import { env } from "@shared/env";

let cachedToken: { token: string; expiresAt: number } | null = null;

async function getAppAccessToken(): Promise<string | null> {
  if (!env.twitchClientId || !env.twitchClientSecret) return null;
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.token;

  const res = await request("https://id.twitch.tv/oauth2/token", {
    method: "POST",
    query: {
      client_id: env.twitchClientId,
      client_secret: env.twitchClientSecret,
      grant_type: "client_credentials",
    },
  });
  if (res.statusCode !== 200) return null;
  const data = (await res.body.json()) as { access_token: string; expires_in: number };
  cachedToken = { token: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
  return cachedToken.token;
}

interface TwitchStreamPayload {
  id: string;
  title: string;
  game_name: string;
  thumbnail_url: string;
  started_at: string;
  user_name: string;
}

export interface TwitchStreamInfo {
  isLive: boolean;
  streamId?: string;
  title?: string;
  gameName?: string;
  thumbnailUrl?: string;
  startedAt?: string;
  userName?: string;
}

export async function fetchTwitchStreamStatus(userLogin: string): Promise<TwitchStreamInfo> {
  const token = await getAppAccessToken();
  if (!token) return { isLive: false };

  const res = await request("https://api.twitch.tv/helix/streams", {
    query: { user_login: userLogin },
    headers: { "Client-Id": env.twitchClientId, Authorization: `Bearer ${token}` },
  });
  if (res.statusCode !== 200) return { isLive: false };
  const data = (await res.body.json()) as { data: TwitchStreamPayload[] };
  const stream = data.data[0];
  if (!stream) return { isLive: false };
  return {
    isLive: true,
    streamId: stream.id,
    title: stream.title,
    gameName: stream.game_name,
    thumbnailUrl: stream.thumbnail_url.replace("{width}", "1280").replace("{height}", "720"),
    startedAt: stream.started_at,
    userName: stream.user_name,
  };
}
