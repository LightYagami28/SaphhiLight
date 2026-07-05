import { XMLParser } from "fast-xml-parser";
import { request } from "undici";

export interface YoutubeEntry {
  videoId: string;
  title: string;
  link: string;
  publishedAt: string;
  isShort: boolean;
  channelTitle: string;
}

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_" });

/**
 * Reads YouTube's public channel RSS feed (no API key needed). `channelId` must be the
 * `UC...` channel id - YouTube does not expose this feed by custom handle/username.
 */
export async function fetchLatestYoutubeVideos(channelId: string): Promise<YoutubeEntry[]> {
  const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
  const res = await request(url, { headersTimeout: 10_000 });
  if (res.statusCode !== 200) return [];
  const body = await res.body.text();
  const parsed = parser.parse(body);
  const feed = parsed?.feed;
  if (!feed) return [];
  const entries = Array.isArray(feed.entry) ? feed.entry : feed.entry ? [feed.entry] : [];
  return entries.map((entry: any) => ({
    videoId: entry["yt:videoId"],
    title: entry.title,
    link: entry.link?.["@_href"] ?? `https://www.youtube.com/watch?v=${entry["yt:videoId"]}`,
    publishedAt: entry.published,
    // The public RSS feed doesn't flag Shorts explicitly; a >58s-eligible heuristic isn't available
    // without the Data API, so we surface everything as a regular upload (documented limitation).
    isShort: false,
    channelTitle: feed.author?.name ?? entry.author?.name ?? "",
  }));
}
