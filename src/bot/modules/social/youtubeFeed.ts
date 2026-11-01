export interface FeedEntry {
  videoId: string;
  title: string;
  link: string;
  publishedAt: string;
  channelTitle: string;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decode(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|(amp|lt|gt|quot|apos));/gi, (_m, dec, hex, name) => {
      if (name) return ENTITIES[name.toLowerCase()];
      return String.fromCodePoint(dec ? Number(dec) : Number.parseInt(hex, 16));
    })
    .trim();
}

function tag(xml: string, name: string): string | undefined {
  const m = new RegExp(String.raw`<${name}(?:\s[^>]*)?>([\s\S]*?)</${name}>`).exec(xml);
  return m ? decode(m[1]) : undefined;
}

/** Minimal parser for YouTube's Atom channel feed (`<entry>` list); not a general XML parser. */
export function parseYoutubeFeed(xml: string): FeedEntry[] {
  const feedHead = xml.split(/<entry[\s>]/)[0] ?? "";
  const feedAuthor = tag(feedHead.replace(/^[\s\S]*?<author>/, "<author>"), "name") ?? "";
  const entries: FeedEntry[] = [];
  for (const m of xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/g)) {
    const body = m[1];
    const videoId = tag(body, "yt:videoId");
    if (!videoId) continue;
    const href = /<link\b[^>]*\bhref="([^"]*)"/.exec(body)?.[1];
    entries.push({
      videoId,
      title: tag(body, "title") ?? "",
      link: href ? decode(href) : `https://www.youtube.com/watch?v=${videoId}`,
      publishedAt: tag(body, "published") ?? "",
      channelTitle: tag(body.replace(/^[\s\S]*?<author>/, "<author>"), "name") ?? feedAuthor,
    });
  }
  return entries;
}
