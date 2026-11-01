import "./helpers/setup";
import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { ChannelType, WebhookClient } from "discord.js";
import { addSubscription, listAllSubscriptions, listSubscriptions, removeSubscription, updateSubscriptionState } from "../src/database/repositories/social";
import { env } from "../src/shared/env";
import { flush, makeChannel, quiet, snow, spy, each } from "./helpers/botFakes";

// The platform fetchers are replaced before the scheduler is loaded, so no network is ever touched.
const fake = {
  youtube: (async () => []) as (id: string) => Promise<any[]>,
  twitch: (async () => ({ isLive: false })) as (id: string) => Promise<any>,
  tiktok: (async () => []) as (id: string) => Promise<any[]>,
};

function stubModule(relative: string, exports: Record<string, unknown>): void {
  const file = require.resolve(relative);
  require.cache[file] = { id: file, filename: file, loaded: true, exports, children: [], paths: [], path: "" } as any;
}

stubModule("../src/bot/modules/social/youtube", { fetchLatestYoutubeVideos: (id: string) => fake.youtube(id) });
stubModule("../src/bot/modules/social/twitch", { fetchTwitchStreamStatus: (id: string) => fake.twitch(id) });
stubModule("../src/bot/modules/social/tiktok", { fetchLatestTikTokVideos: (id: string) => fake.tiktok(id) });

const { startSocialScheduler } = require("../src/bot/modules/social/scheduler") as typeof import("../src/bot/modules/social/scheduler");
const undici: any = require("undici");

const TOKEN = "a".repeat(68);
const WEBHOOK = `https://discord.com/api/webhooks/123456789012345678/${TOKEN}`;

type Platform = "youtube" | "twitch" | "tiktok";

function reset(): void {
  for (const platform of ["youtube", "twitch", "tiktok"] as Platform[]) {
    for (const sub of listAllSubscriptions(platform)) removeSubscription(sub.guildId, sub.id);
  }
  fake.youtube = async () => [];
  fake.twitch = async () => ({ isLive: false });
  fake.tiktok = async () => [];
}

function subscribe(platform: Platform, over: any = {}) {
  return addSubscription({
    guildId: over.guildId ?? snow(),
    platform,
    externalId: over.externalId ?? "channel-ext",
    displayName: over.displayName ?? null,
    channelId: over.channelId ?? snow(),
    webhookUrl: over.webhookUrl ?? null,
    messageTemplate: over.messageTemplate ?? null,
    pingRoleId: over.pingRoleId ?? null,
    autoPublish: over.autoPublish ?? false,
    deleteWhenOffline: over.deleteWhenOffline ?? false,
  });
}

/** A bot client that serves `guildId` and resolves `channel` for it. */
function clientFor(guildId: string, channel?: any, over: any = {}) {
  return {
    guilds: { cache: { has: (id: string) => id === guildId } },
    ownsGuild: () => over.owns ?? true,
    channels: {
      fetch: async (id: string) => {
        if (!channel || channel.id !== id) throw new Error("Unknown Channel");
        return channel;
      },
    },
  } as any;
}

function postedChannel(guildId: string, over: any = {}) {
  const msg = { id: over.msgId ?? "posted-1", crosspost: over.crosspost ?? spy(async () => undefined) };
  const channel = makeChannel({ guildId, id: over.id, type: over.type, textBased: over.textBased, noGuild: over.noGuild, send: over.send ?? spy(async () => msg) });
  if (over.guildId !== undefined) channel.guildId = over.guildId;
  return { channel, msg };
}

/** Starts the scheduler with timers faked and fires only the given platform's poll. */
async function poll(platform: Platform, clients: any[] = []): Promise<void> {
  env.youtubePollIntervalSeconds = platform === "youtube" ? 1 : 100_000;
  env.twitchPollIntervalSeconds = platform === "twitch" ? 1 : 100_000;
  env.tiktokPollIntervalSeconds = platform === "tiktok" ? 1 : 100_000;
  mock.timers.enable({ apis: ["setInterval"] });
  try {
    startSocialScheduler(() => clients);
    mock.timers.tick(1000);
    await each(Array.from({ length: 30 }), flush);
  } finally {
    mock.timers.reset();
  }
}

const state = (guildId: string) => listSubscriptions(guildId)[0];
const video = (id: string, over: any = {}) => ({ videoId: id, title: `Title ${id}`, link: `https://youtu.be/${id}`, channelTitle: "Chan Title", ...over });

// ---------- YouTube ----------

test("youtube polling ignores empty feeds and failing fetches", async () => {
  reset();
  const sub = subscribe("youtube");
  await poll("youtube");
  fake.youtube = async () => {
    throw new Error("feed down");
  };
  await poll("youtube");
  assert.equal(state(sub.guildId).lastSeenId, null);
});

test("youtube polling only records the newest video on first sight and when nothing changed", async () => {
  reset();
  const sub = subscribe("youtube");
  const { channel } = postedChannel(sub.guildId, { id: sub.channelId });
  fake.youtube = async () => [video("v1"), video("v0")];
  await poll("youtube", [clientFor(sub.guildId, channel)]);
  assert.equal(state(sub.guildId).lastSeenId, "v1");
  assert.equal(channel.send.mock.callCount(), 0);
  await poll("youtube", [clientFor(sub.guildId, channel)]);
  assert.equal(channel.send.mock.callCount(), 0);
});

test("youtube polling announces new uploads with the default template and role ping", async () => {
  reset();
  const sub = subscribe("youtube", { pingRoleId: "ping-role" });
  updateSubscriptionState(sub.id, { lastSeenId: "v1" });
  const { channel } = postedChannel(sub.guildId, { id: sub.channelId });
  fake.youtube = async () => [video("v2")];
  await poll("youtube", [clientFor(sub.guildId, channel)]);
  assert.deepEqual(channel.send.mock.calls[0].arguments[0], {
    content: "<@&ping-role> 📺 Chan Title just uploaded: **Title v2**\nhttps://youtu.be/v2",
    embeds: [],
  });
  assert.equal(state(sub.guildId).lastSeenId, "v2");
});

test("youtube polling honours custom templates and display names", async () => {
  reset();
  const sub = subscribe("youtube", { displayName: "Nice Name", messageTemplate: "${channel}: ${title} ${link} ${pingroles}" });
  updateSubscriptionState(sub.id, { lastSeenId: "v1" });
  const { channel } = postedChannel(sub.guildId, { id: sub.channelId });
  fake.youtube = async () => [video("v2")];
  await poll("youtube", [clientFor(sub.guildId, channel)]);
  assert.equal(channel.send.mock.calls[0].arguments[0].content, "Nice Name: Title v2 https://youtu.be/v2 ");
});

test("youtube polling advances even when nobody can deliver the announcement", async () => {
  reset();
  const sub = subscribe("youtube");
  updateSubscriptionState(sub.id, { lastSeenId: "v1" });
  fake.youtube = async () => [video("v2")];
  await poll("youtube", [clientFor("some-other-guild")]);
  assert.equal(state(sub.guildId).lastSeenId, "v2");
});

test("youtube polling reports unexpected delivery errors", async () => {
  reset();
  const errors = quiet("error");
  const sub = subscribe("youtube");
  updateSubscriptionState(sub.id, { lastSeenId: "v1" });
  fake.youtube = async () => [video("v2")];
  const broken = { guilds: { cache: { has: () => { throw new Error("cache exploded"); } } }, ownsGuild: () => true } as any;
  await poll("youtube", [broken]);
  assert.equal(errors.mock.calls[0].arguments[0], "[social:youtube]");
  assert.equal(state(sub.guildId).lastSeenId, "v1");
  errors.mock.restore();
});

// ---------- delivery through the bot client ----------

async function announce(sub: any, clients: any[]): Promise<void> {
  updateSubscriptionState(sub.id, { lastSeenId: "old" });
  fake.youtube = async () => [video("new")];
  await poll("youtube", clients);
}

test("delivery skips channels that are missing, not text based or from another guild", async () => {
  reset();
  const sub = subscribe("youtube");
  const missing = clientFor(sub.guildId);
  await announce(sub, [missing]);

  const voice = postedChannel(sub.guildId, { id: sub.channelId, textBased: false });
  await announce(sub, [clientFor(sub.guildId, voice.channel)]);
  const foreign = postedChannel("another-guild", { id: sub.channelId });
  await announce(sub, [clientFor(sub.guildId, foreign.channel)]);
  const guildless = postedChannel(sub.guildId, { id: sub.channelId, noGuild: true });
  await announce(sub, [clientFor(sub.guildId, guildless.channel)]);
  assert.equal(voice.channel.send.mock.callCount() + foreign.channel.send.mock.callCount() + guildless.channel.send.mock.callCount(), 0);
});

test("delivery skips clients that do not own the guild", async () => {
  reset();
  const sub = subscribe("youtube");
  const { channel } = postedChannel(sub.guildId, { id: sub.channelId });
  await announce(sub, [clientFor(sub.guildId, channel, { owns: false })]);
  assert.equal(channel.send.mock.callCount(), 0);
});

test("delivery tolerates a failing send and crossposts announcement channels when asked", async () => {
  reset();
  const failing = subscribe("youtube");
  const broken = postedChannel(failing.guildId, { id: failing.channelId, send: spy(async () => { throw new Error("no access"); }) });
  await announce(failing, [clientFor(failing.guildId, broken.channel)]);
  assert.equal(broken.channel.send.mock.callCount(), 1);

  const news = subscribe("youtube", { autoPublish: true });
  const published = postedChannel(news.guildId, { id: news.channelId, type: ChannelType.GuildAnnouncement });
  await announce(news, [clientFor(news.guildId, published.channel)]);
  assert.equal(published.msg.crosspost.mock.callCount(), 1);

  const stubborn = subscribe("youtube", { autoPublish: true });
  const refusing = postedChannel(stubborn.guildId, { id: stubborn.channelId, type: ChannelType.GuildAnnouncement, crosspost: spy(async () => { throw new Error("already published"); }) });
  await announce(stubborn, [clientFor(stubborn.guildId, refusing.channel)]);
  assert.equal(refusing.msg.crosspost.mock.callCount(), 1);

  const plain = subscribe("youtube", { autoPublish: true });
  const text = postedChannel(plain.guildId, { id: plain.channelId });
  await announce(plain, [clientFor(plain.guildId, text.channel)]);
  assert.equal(text.msg.crosspost.mock.callCount(), 0);

  const manual = subscribe("youtube", { autoPublish: false });
  const manualNews = postedChannel(manual.guildId, { id: manual.channelId, type: ChannelType.GuildAnnouncement });
  await announce(manual, [clientFor(manual.guildId, manualNews.channel)]);
  assert.equal(manualNews.msg.crosspost.mock.callCount(), 0);
});

// ---------- delivery through webhooks ----------

function fakeDiscordWebhook(guildId: string | null | undefined, status = 200, jsonFails = false) {
  return mock.method(undici, "request", async () => ({
    statusCode: status,
    body: {
      json: async () => {
        if (jsonFails) throw new Error("bad json");
        return { guild_id: guildId };
      },
    },
  }));
}

test("webhook delivery posts through the webhook after verifying it belongs to the guild", async () => {
  reset();
  const sub = subscribe("youtube", { webhookUrl: WEBHOOK, pingRoleId: "ping" });
  const check = fakeDiscordWebhook(sub.guildId);
  const send = mock.method(WebhookClient.prototype, "send", async () => ({ id: "wh-1" }) as any);
  await announce(sub, []);
  assert.equal(check.mock.calls[0].arguments[0], `https://discord.com/api/v10/webhooks/123456789012345678/${TOKEN}`);
  const payload = send.mock.calls[0]?.arguments[0] as { content: string };
  assert.match(payload.content, /^<@&ping> 📺/);
  assert.equal(state(sub.guildId).lastSeenId, "new");
  send.mock.restore();
  check.mock.restore();
});

test("webhook delivery refuses invalid urls, foreign guilds, error statuses and broken responses", async () => {
  reset();
  const send = mock.method(WebhookClient.prototype, "send", async () => ({ id: "wh-1" }) as any);
  const invalid = subscribe("youtube", { webhookUrl: "https://evil.example/hook" });
  await announce(invalid, []);

  const scenarios: [string | null | undefined, number, boolean][] = [["other-guild", 200, false], [undefined, 200, false], ["same", 500, false], ["same", 200, true]];
  await each(scenarios, async ([guild, status, jsonFails]) => {
    const sub = subscribe("youtube", { webhookUrl: WEBHOOK });
    const check = fakeDiscordWebhook(guild === "same" ? sub.guildId : guild, status, jsonFails);
    await announce(sub, []);
    check.mock.restore();
  });
  assert.equal(send.mock.callCount(), 0);
  send.mock.restore();
});

test("webhook delivery survives request and send failures", async () => {
  reset();
  const sub = subscribe("youtube", { webhookUrl: WEBHOOK });
  const failingRequest = mock.method(undici, "request", async () => {
    throw new Error("network down");
  });
  await announce(sub, []);
  failingRequest.mock.restore();

  const check = fakeDiscordWebhook(sub.guildId);
  const failingSend = mock.method(WebhookClient.prototype, "send", async () => {
    throw new Error("webhook deleted");
  });
  await announce(sub, []);
  assert.equal(failingSend.mock.callCount(), 1);
  failingSend.mock.restore();

  const silent = mock.method(WebhookClient.prototype, "send", async () => undefined as any);
  await announce(sub, []);
  assert.equal(silent.mock.callCount(), 1);
  silent.mock.restore();
  check.mock.restore();
});

// ---------- Twitch ----------

test("twitch polling announces a stream going live with an embed and remembers the message", async () => {
  reset();
  const sub = subscribe("twitch", { externalId: "streamer", pingRoleId: "ping" });
  const { channel } = postedChannel(sub.guildId, { id: sub.channelId, msgId: "live-msg" });
  fake.twitch = async () => ({ isLive: true, title: "Speedruns", gameName: "Zelda", thumbnailUrl: "https://img/x.png" });
  await poll("twitch", [clientFor(sub.guildId, channel)]);
  const payload = channel.send.mock.calls[0].arguments[0];
  assert.equal(payload.content, "<@&ping> 🔴 **streamer** is now live on Twitch: **Speedruns**\nhttps://twitch.tv/streamer");
  const embed = payload.embeds[0].data;
  assert.deepEqual([embed.title, embed.url, embed.image?.url, embed.fields[0].value], ["Speedruns", "https://twitch.tv/streamer", "https://img/x.png", "Zelda"]);
  assert.equal(state(sub.guildId).isLive, true);
  assert.equal(state(sub.guildId).liveMessageId, "live-msg");
});

test("twitch polling falls back to generic text for untitled streams and custom templates", async () => {
  reset();
  const sub = subscribe("twitch", { externalId: "streamer", displayName: "The Streamer", messageTemplate: "${channel} live: [${title}]" });
  const { channel } = postedChannel(sub.guildId, { id: sub.channelId });
  fake.twitch = async () => ({ isLive: true });
  await poll("twitch", [clientFor(sub.guildId, channel)]);
  const payload = channel.send.mock.calls[0].arguments[0];
  assert.equal(payload.content, "The Streamer live: []");
  assert.deepEqual([payload.embeds[0].data.title, payload.embeds[0].data.fields[0].value, payload.embeds[0].data.image], ["Live on Twitch", "N/A", undefined]);
});

test("twitch polling marks the stream live even if the announcement could not be delivered", async () => {
  reset();
  const sub = subscribe("twitch");
  fake.twitch = async () => ({ isLive: true, title: "t" });
  await poll("twitch", []);
  assert.equal(state(sub.guildId).isLive, true);
  assert.equal(state(sub.guildId).liveMessageId, null);
});

test("twitch polling does nothing while the live state is unchanged", async () => {
  reset();
  const stillLive = subscribe("twitch");
  updateSubscriptionState(stillLive.id, { isLive: true });
  const stillOff = subscribe("twitch", { externalId: "other" });
  const quietChannel = postedChannel(stillLive.guildId, { id: stillLive.channelId });
  fake.twitch = async (id) => ({ isLive: id === "channel-ext" });
  await poll("twitch", [clientFor(stillLive.guildId, quietChannel.channel)]);
  assert.equal(quietChannel.channel.send.mock.callCount(), 0);
  assert.equal(state(stillOff.guildId).isLive, false);
});

test("twitch polling treats a failing status lookup as offline and clears the live flag", async () => {
  reset();
  const sub = subscribe("twitch");
  updateSubscriptionState(sub.id, { isLive: true });
  fake.twitch = async () => {
    throw new Error("helix down");
  };
  await poll("twitch");
  assert.equal(state(sub.guildId).isLive, false);
});

test("twitch polling deletes the live message when the stream ends and the option is on", async () => {
  reset();
  const sub = subscribe("twitch", { deleteWhenOffline: true });
  updateSubscriptionState(sub.id, { isLive: true, liveMessageId: "live-msg" });
  const { channel } = postedChannel(sub.guildId, { id: sub.channelId });
  await poll("twitch", [clientFor(sub.guildId, channel)]);
  assert.deepEqual(channel.messages.delete.mock.calls[0].arguments, ["live-msg"]);
  assert.equal(state(sub.guildId).isLive, false);
});

test("twitch polling keeps going when the live message cannot be deleted", async () => {
  reset();
  const scenarios: any[] = [
    { name: "no client", client: () => undefined },
    { name: "unknown channel", client: (s: any) => clientFor(s.guildId) },
    { name: "voice channel", client: (s: any) => clientFor(s.guildId, postedChannel(s.guildId, { id: s.channelId, textBased: false }).channel) },
    { name: "foreign channel", client: (s: any) => clientFor(s.guildId, postedChannel("elsewhere", { id: s.channelId }).channel) },
    { name: "channel without guild", client: (s: any) => clientFor(s.guildId, postedChannel(s.guildId, { id: s.channelId, noGuild: true }).channel) },
    {
      name: "delete rejects",
      client: (s: any) => clientFor(s.guildId, makeChannel({ id: s.channelId, guildId: s.guildId, deleteMessage: spy(async () => { throw new Error("gone"); }) })),
    },
  ];
  await each(scenarios, async (scenario) => {
    const sub = subscribe("twitch", { deleteWhenOffline: true });
    updateSubscriptionState(sub.id, { isLive: true, liveMessageId: "live-msg" });
    const client = scenario.client(sub);
    await poll("twitch", client ? [client] : []);
    assert.equal(state(sub.guildId).isLive, false, scenario.name);
  });
});

test("twitch polling leaves the message alone when deletion is off or there is no message", async () => {
  reset();
  const keep = subscribe("twitch", { deleteWhenOffline: false });
  updateSubscriptionState(keep.id, { isLive: true, liveMessageId: "live-msg" });
  const none = subscribe("twitch", { deleteWhenOffline: true });
  updateSubscriptionState(none.id, { isLive: true });
  const { channel } = postedChannel(keep.guildId, { id: keep.channelId });
  await poll("twitch", [clientFor(keep.guildId, channel), clientFor(none.guildId, channel)]);
  assert.equal(channel.messages.delete.mock.callCount(), 0);
  assert.equal(state(keep.guildId).isLive, false);
  assert.equal(state(none.guildId).isLive, false);
});

// ---------- TikTok ----------

const clip = (id: string) => ({ videoId: id, description: "d", link: `https://tiktok.com/v/${id}`, createTime: 1 });

test("tiktok polling ignores empty results and unchanged videos", async () => {
  reset();
  const sub = subscribe("tiktok");
  await poll("tiktok");
  assert.equal(state(sub.guildId).lastSeenId, null);
  updateSubscriptionState(sub.id, { lastSeenId: "t1" });
  const { channel } = postedChannel(sub.guildId, { id: sub.channelId });
  fake.tiktok = async () => [clip("t1")];
  await poll("tiktok", [clientFor(sub.guildId, channel)]);
  assert.equal(channel.send.mock.callCount(), 0);
});

test("tiktok polling records the first video silently and announces later ones", async () => {
  reset();
  const sub = subscribe("tiktok", { externalId: "dancer", pingRoleId: "ping" });
  const { channel } = postedChannel(sub.guildId, { id: sub.channelId });
  const client = clientFor(sub.guildId, channel);
  fake.tiktok = async () => [clip("t1")];
  await poll("tiktok", [client]);
  assert.equal(channel.send.mock.callCount(), 0);
  assert.equal(state(sub.guildId).lastSeenId, "t1");
  fake.tiktok = async () => [clip("t2"), clip("t1")];
  await poll("tiktok", [client]);
  assert.equal(channel.send.mock.calls[0].arguments[0].content, "<@&ping> 🎵 **dancer** posted a new TikTok!\nhttps://tiktok.com/v/t2");
  assert.equal(state(sub.guildId).lastSeenId, "t2");
});

test("tiktok polling supports custom templates and display names", async () => {
  reset();
  const sub = subscribe("tiktok", { displayName: "Dancer", messageTemplate: "${channel} -> ${link}" });
  updateSubscriptionState(sub.id, { lastSeenId: "t1" });
  const { channel } = postedChannel(sub.guildId, { id: sub.channelId });
  fake.tiktok = async () => [clip("t2")];
  await poll("tiktok", [clientFor(sub.guildId, channel)]);
  assert.equal(channel.send.mock.calls[0].arguments[0].content, "Dancer -> https://tiktok.com/v/t2");
});

test("tiktok polling reports fetch failures", async () => {
  reset();
  const errors = quiet("error");
  subscribe("tiktok");
  fake.tiktok = async () => {
    throw new Error("blocked");
  };
  await poll("tiktok");
  assert.equal(errors.mock.calls[0].arguments[0], "[social:tiktok]");
  errors.mock.restore();
});

test("twitch polling reports unexpected failures", async () => {
  reset();
  const errors = quiet("error");
  const sub = subscribe("twitch");
  fake.twitch = async () => ({ isLive: true });
  const broken = { guilds: { cache: { has: () => { throw new Error("cache exploded"); } } }, ownsGuild: () => true } as any;
  await poll("twitch", [broken]);
  assert.equal(errors.mock.calls[0].arguments[0], "[social:twitch]");
  assert.equal(state(sub.guildId).isLive, false);
  errors.mock.restore();
});
