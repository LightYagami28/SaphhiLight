import test from "node:test";
import assert from "node:assert/strict";
import { parseYoutubeFeed } from "../src/bot/modules/social/youtubeFeed";

const feed = `<?xml version="1.0"?><feed xmlns:yt="x"><title>Canale</title><author><name>Chan &amp; Co</name></author>
<entry><id>a</id><yt:videoId>abc123</yt:videoId><title>Ciao &lt;mondo&gt; &#39;x&#39;</title>
<link rel="alternate" href="https://www.youtube.com/watch?v=abc123&amp;t=1"/><author><name>Chan</name></author><published>2026-01-01T00:00:00+00:00</published></entry>
<entry><yt:videoId>def456</yt:videoId><title><![CDATA[Due]]></title><published>2026-01-02T00:00:00+00:00</published></entry></feed>`;

test("youtube feed is parsed into entries", () => {
  const e = parseYoutubeFeed(feed);
  assert.equal(e.length, 2);
  assert.deepEqual(e[0], {
    videoId: "abc123",
    title: "Ciao <mondo> 'x'",
    link: "https://www.youtube.com/watch?v=abc123&t=1",
    publishedAt: "2026-01-01T00:00:00+00:00",
    channelTitle: "Chan",
  });
  assert.equal(e[1].title, "Due");
  assert.equal(e[1].link, "https://www.youtube.com/watch?v=def456");
  assert.equal(e[1].channelTitle, "Chan & Co");
  assert.deepEqual(parseYoutubeFeed("<html/>"), []);
});

test("youtube feed decodes numeric hex entities", () => {
  const e = parseYoutubeFeed(`<entry><yt:videoId>x</yt:videoId><title>a&#x41;b</title></entry>`);
  assert.equal(e[0].title, "aAb");
});
