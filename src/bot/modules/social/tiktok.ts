import { request } from "undici";

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

export interface TikTokVideo {
  videoId: string;
  description: string;
  link: string;
  createTime: number;
}

/**
 * BEST-EFFORT / UNOFFICIAL: TikTok has no public API for listing a user's uploads without a
 * paid partnership. This scrapes the public profile page's embedded JSON payload, which TikTok
 * can change or block at any time - treat failures as "no new videos" rather than a hard error.
 */
export async function fetchLatestTikTokVideos(username: string): Promise<TikTokVideo[]> {
  try {
    const res = await request(`https://www.tiktok.com/@${encodeURIComponent(username)}`, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
      },
      headersTimeout: 10_000,
    });
    if (res.statusCode !== 200) return [];
    const html = await res.body.text();
    const match = html.match(
      /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/,
    );
    if (!match) return [];
    const json: unknown = JSON.parse(match[1]);
    const scope = asRecord(asRecord(json)?.["__DEFAULT_SCOPE__"]);
    const detail = asRecord(scope?.["webapp.user-detail"]);
    const itemModule = detail?.itemList ?? asRecord(detail?.userInfo)?.itemList ?? [];
    const items = Array.isArray(itemModule) ? itemModule : Object.values(asRecord(itemModule) ?? {});
    return items
      .map((item: unknown) => {
        const entry = asRecord(item);
        const video = asRecord(entry?.video);
        const videoId = entry?.id ?? video?.id;
        return {
          videoId,
          description: typeof entry?.desc === "string" ? entry.desc : "",
          link: `https://www.tiktok.com/@${username}/video/${String(videoId ?? "")}`,
          createTime: Number(entry?.createTime ?? 0),
        };
      })
      .filter((v): v is TikTokVideo => typeof v.videoId === "string")
      .sort((a, b) => b.createTime - a.createTime);
  } catch {
    return [];
  }
}
