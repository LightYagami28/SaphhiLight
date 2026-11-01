import { request } from "undici";
import { parseYoutubeFeed } from "./youtubeFeed";

export interface YoutubeEntry {
  videoId: string;
  title: string;
  link: string;
  publishedAt: string;
  isShort: boolean;
  channelTitle: string;
}

/**
 * Reads YouTube's public channel RSS feed (no API key needed). `channelId` must be the
 * `UC...` channel id - YouTube does not expose this feed by custom handle/username.
 */
export async function fetchLatestYoutubeVideos(channelId: string): Promise<YoutubeEntry[]> {
  const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
  const res = await request(url, { headersTimeout: 10_000 });
  if (res.statusCode !== 200) return [];
  const body = await res.body.text();
  // The public RSS feed doesn't flag Shorts explicitly, so everything is surfaced as a regular upload (documented limitation).
  return parseYoutubeFeed(body).map((entry) => ({ ...entry, isShort: false }));
}
