import { request } from "undici";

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
    const json = JSON.parse(match[1]);
    const itemModule =
      json?.["__DEFAULT_SCOPE__"]?.["webapp.user-detail"]?.itemList ??
      json?.["__DEFAULT_SCOPE__"]?.["webapp.user-detail"]?.userInfo?.itemList ??
      [];
    const items = Array.isArray(itemModule) ? itemModule : Object.values(itemModule ?? {});
    return (items as any[])
      .map((item) => ({
        videoId: item.id ?? item.video?.id,
        description: item.desc ?? "",
        link: `https://www.tiktok.com/@${username}/video/${item.id ?? item.video?.id}`,
        createTime: Number(item.createTime ?? 0),
      }))
      .filter((v) => v.videoId)
      .sort((a, b) => b.createTime - a.createTime);
  } catch {
    return [];
  }
}
