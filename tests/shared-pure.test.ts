import test from "node:test";
import assert from "node:assert/strict";
import { inSequence, firstMatch } from "../src/shared/async";
import {
  APPEAL_STATUSES,
  AUTOMOD_ACTIONS,
  AUTOMOD_RULE_TYPES,
  BRANDING_TIERS,
  DEFAULT_PREFIX,
  IMMUNITY_SCOPES,
  LOG_CATEGORIES,
  PUNISHMENT_TYPES,
  REACTION_ROLE_MODES,
  ROLE_CONNECTION_LOGIC,
  SOCIAL_PLATFORMS,
  WELCOME_MESSAGE_TYPES,
} from "../src/shared/constants";
import { formatDate, formatDurationMs, parseDuration } from "../src/shared/time";
import { applyVariables } from "../src/shared/variables";
import { moderationHierarchyDenial } from "../src/shared/guildSafety";
import { parseYoutubeFeed } from "../src/bot/modules/social/youtubeFeed";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("inSequence runs the callbacks one at a time in order", async () => {
  const log: string[] = [];
  await inSequence([1, 2, 3], async (n) => {
    log.push(`start${n}`);
    await sleep(5 - n);
    log.push(`end${n}`);
  });
  assert.deepEqual(log, ["start1", "end1", "start2", "end2", "start3", "end3"]);
});

test("inSequence resolves immediately for an empty list", async () => {
  let calls = 0;
  await inSequence([], async () => {
    calls++;
  });
  assert.equal(calls, 0);
});

test("firstMatch returns the first matching item and stops evaluating afterwards", async () => {
  const seen: number[] = [];
  const found = await firstMatch([1, 2, 3, 4], async (n) => {
    seen.push(n);
    return n % 2 === 0;
  });
  assert.equal(found, 2);
  assert.deepEqual(seen, [1, 2]);
});

test("firstMatch returns undefined when nothing matches", async () => {
  assert.equal(await firstMatch([1, 3], (n) => n % 2 === 0), undefined);
});

test("constants expose the expected vocabularies", () => {
  assert.equal(DEFAULT_PREFIX, "s!");
  assert.deepEqual([...PUNISHMENT_TYPES], ["warn", "mute", "kick", "ban"]);
  assert.deepEqual([...IMMUNITY_SCOPES], ["global", "ban", "kick", "mute", "warn"]);
  assert.ok(AUTOMOD_RULE_TYPES.includes("ai"));
  assert.ok(AUTOMOD_ACTIONS.includes("report"));
  assert.ok(LOG_CATEGORIES.includes("sticky_message"));
  assert.deepEqual([...WELCOME_MESSAGE_TYPES], ["join", "leave", "boost", "role"]);
  assert.deepEqual([...SOCIAL_PLATFORMS], ["youtube", "twitch", "tiktok"]);
  assert.deepEqual([...REACTION_ROLE_MODES], ["normal", "reversed"]);
  assert.deepEqual([...ROLE_CONNECTION_LOGIC], ["AND", "OR"]);
  assert.deepEqual([...APPEAL_STATUSES], ["pending", "accepted", "rejected"]);
  assert.deepEqual(BRANDING_TIERS.map((t) => t.key), ["small", "medium", "large", "xlarge"]);
  assert.equal(BRANDING_TIERS[3].maxMembers, null);
});

test("parseDuration sums compound durations", () => {
  assert.equal(parseDuration("1d2h30m"), 86_400_000 + 7_200_000 + 1_800_000);
  assert.equal(parseDuration(" 10 Minutes "), 600_000);
  assert.equal(parseDuration("1.5h"), 5_400_000);
});

test("parseDuration returns null for empty input", () => {
  assert.equal(parseDuration(""), null);
});

test("parseDuration returns null for permanent keywords", () => {
  for (const word of ["permanent", "PERM", "forever"]) assert.equal(parseDuration(word), null);
});

test("parseDuration returns null when no unit is recognised", () => {
  assert.equal(parseDuration("5 bananas"), null);
  assert.equal(parseDuration("hello"), null);
});

test("parseDuration ignores unknown units but keeps valid ones", () => {
  assert.equal(parseDuration("5 bananas 2m"), 120_000);
});

test("formatDurationMs returns 0s for zero or negative values", () => {
  assert.equal(formatDurationMs(0), "0s");
  assert.equal(formatDurationMs(-5), "0s");
});

test("formatDurationMs returns 0s for sub-second values", () => {
  assert.equal(formatDurationMs(500), "0s");
});

test("formatDurationMs shows only the two largest units", () => {
  assert.equal(formatDurationMs(86_400_000 + 3_600_000 + 60_000), "1d 1h");
  assert.equal(formatDurationMs(90_000), "1m 30s");
  assert.equal(formatDurationMs(5000), "5s");
});

test("formatDate replaces every supported token in the afternoon", () => {
  const d = new Date(2026, 0, 5, 15, 7, 9);
  assert.equal(formatDate(d, "DD/MM/YYYY HH:mm:ss"), "05/01/2026 15:07:09");
  assert.equal(formatDate(d, "hh:mm A"), "03:07 PM");
  assert.equal(formatDate(d, "dddd", "en"), d.toLocaleDateString("en", { weekday: "long" }));
});

test("formatDate renders midnight as 12 AM and noon as 12 PM", () => {
  assert.equal(formatDate(new Date(2026, 0, 5, 0, 0, 0), "hh A"), "12 AM");
  assert.equal(formatDate(new Date(2026, 0, 5, 12, 0, 0), "hh A"), "12 PM");
});

test("formatDate honours the locale for the weekday name", () => {
  const d = new Date(2026, 0, 5, 10, 0, 0);
  assert.equal(formatDate(d, "dddd", "it"), d.toLocaleDateString("it", { weekday: "long" }));
});

test("applyVariables replaces every built-in placeholder", () => {
  const out = applyVariables(
    "${user}|${username}|${displayname}|${userid}|${useravatar}|${usercreated}|${server}|${servericon}|${membercount}|${boostcount}|${channel}|${channelname}|${role}|${rolename}|${pingroles}",
    {
      user: { id: "1", username: "u", displayName: "D", mention: "<@1>", avatarUrl: "av", accountCreatedAt: new Date(0) },
      guild: { id: "g", name: "G", memberCount: 42, iconUrl: "ic", boostCount: 3 },
      channel: { id: "c", name: "chan", mention: "<#c>" },
      role: { id: "r", name: "Role", mention: "<@&r>" },
      pingRoles: ["5", "6"],
    },
  );
  assert.equal(out, "<@1>|u|D|1|av|1970-01-01T00:00:00.000Z|G|ic|42|3|<#c>|chan|<@&r>|Role|<@&5> <@&6>");
});

test("applyVariables blanks every placeholder when the context is empty", () => {
  assert.equal(applyVariables("[${user}${server}${membercount}${boostcount}${channel}${role}${pingroles}]", {}), "[]");
});

test("applyVariables blanks the creation date when the user has none", () => {
  const user = { id: "1", username: "u", displayName: "D", mention: "m", avatarUrl: "a" } as never;
  assert.equal(applyVariables("${usercreated}", { user }), "");
});

test("applyVariables supports extra variables and replaces repeated tokens", () => {
  assert.equal(applyVariables("${video} ${video} ${other}", { extra: { video: "V" } }), "V V ${other}");
});

test("moderationHierarchyDenial allows actions when the target is not in the guild", () => {
  const actor = { id: "a", isOwner: false, highestRolePosition: 5, isBot: false };
  assert.equal(moderationHierarchyDenial(actor, null), null);
});

test("moderationHierarchyDenial skips the check for the bot", () => {
  const bot = { id: "b", isOwner: false, highestRolePosition: 1, isBot: true };
  const target = { id: "t", isOwner: true, highestRolePosition: 9, isBot: false };
  assert.equal(moderationHierarchyDenial(bot, target), null);
});

test("moderationHierarchyDenial refuses self-moderation", () => {
  const actor = { id: "a", isOwner: false, highestRolePosition: 5, isBot: false };
  assert.equal(moderationHierarchyDenial(actor, { ...actor }), "You cannot moderate yourself.");
});

test("moderationHierarchyDenial refuses to moderate the owner", () => {
  const actor = { id: "a", isOwner: false, highestRolePosition: 5, isBot: false };
  const owner = { id: "o", isOwner: true, highestRolePosition: 1, isBot: false };
  assert.equal(moderationHierarchyDenial(actor, owner), "You cannot moderate the server owner.");
});

test("moderationHierarchyDenial lets the owner moderate anyone else", () => {
  const owner = { id: "o", isOwner: true, highestRolePosition: 1, isBot: false };
  const target = { id: "t", isOwner: false, highestRolePosition: 9, isBot: false };
  assert.equal(moderationHierarchyDenial(owner, target), null);
});

test("moderationHierarchyDenial requires a strictly higher role", () => {
  const actor = { id: "a", isOwner: false, highestRolePosition: 5, isBot: false };
  const equal = { id: "t", isOwner: false, highestRolePosition: 5, isBot: false };
  const lower = { id: "t", isOwner: false, highestRolePosition: 4, isBot: false };
  assert.match(moderationHierarchyDenial(actor, equal) ?? "", /equal or higher/);
  assert.equal(moderationHierarchyDenial(actor, lower), null);
});

test("parseYoutubeFeed falls back to empty strings when optional tags are missing", () => {
  const [e] = parseYoutubeFeed("<feed><entry><yt:videoId>v1</yt:videoId></entry></feed>");
  assert.deepEqual(e, {
    videoId: "v1",
    title: "",
    link: "https://www.youtube.com/watch?v=v1",
    publishedAt: "",
    channelTitle: "",
  });
});

test("parseYoutubeFeed skips entries without a video id", () => {
  assert.deepEqual(parseYoutubeFeed("<feed><entry><title>x</title></entry></feed>"), []);
});

test("parseYoutubeFeed decodes named entities case-insensitively", () => {
  const [e] = parseYoutubeFeed("<entry><yt:videoId>v</yt:videoId><title>a &AMP; b &Lt;</title></entry>");
  assert.equal(e.title, "a & b <");
});
