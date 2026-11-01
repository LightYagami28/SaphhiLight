import "./helpers/setup";
import test from "node:test";
import assert from "node:assert/strict";
import { MockAgent, setGlobalDispatcher, getGlobalDispatcher } from "undici";
import { ButtonStyle } from "discord.js";
import { env } from "../src/shared/env";
import { checkAiModeration, sensitivityThreshold } from "../src/bot/modules/automod/aiModeration";
import { buildTemplateMessage } from "../src/bot/modules/templates";
import { checkCooldown } from "../src/bot/utils/cooldowns";

const original = getGlobalDispatcher();
const agent = new MockAgent();
agent.disableNetConnect();
setGlobalDispatcher(agent);
const pool = agent.get("https://api.openai.com");
const clean = { flagged: false, categories: [], maxScore: 0 };

test.after(() => setGlobalDispatcher(original));

test("AI moderation is disabled without an API key and warns only once", async () => {
  const mutable = env as { openaiApiKey: string };
  mutable.openaiApiKey = "";
  const warnings: unknown[] = [];
  const warn = console.warn;
  console.warn = (m: unknown) => void warnings.push(m);
  try {
    assert.deepEqual(await checkAiModeration("hello"), clean);
    assert.deepEqual(await checkAiModeration("hello"), clean);
  } finally {
    console.warn = warn;
  }
  assert.equal(warnings.length, 1);
});

test("AI moderation ignores blank content and non-200 answers", async () => {
  (env as { openaiApiKey: string }).openaiApiKey = "key";
  assert.deepEqual(await checkAiModeration("   "), clean);
  pool.intercept({ path: "/v1/moderations", method: "POST" }).reply(500, {});
  assert.deepEqual(await checkAiModeration("hi"), clean);
});

test("AI moderation reports flagged categories and the highest score", async () => {
  (env as { openaiApiKey: string }).openaiApiKey = "key";
  pool.intercept({ path: "/v1/moderations", method: "POST" }).reply(200, {
    results: [{ flagged: true, categories: { harassment: true, violence: false }, category_scores: { harassment: 0.9, violence: 0.1 } }],
  });
  assert.deepEqual(await checkAiModeration("bad"), { flagged: true, categories: ["harassment"], maxScore: 0.9 });
});

test("AI moderation handles an empty result list and request errors", async () => {
  (env as { openaiApiKey: string }).openaiApiKey = "key";
  pool.intercept({ path: "/v1/moderations", method: "POST" }).reply(200, { results: [] });
  assert.deepEqual(await checkAiModeration("x"), clean);
  pool.intercept({ path: "/v1/moderations", method: "POST" }).replyWithError(new Error("down"));
  const errors: unknown[] = [];
  const error = console.error;
  console.error = (...args: unknown[]) => void errors.push(args);
  try {
    assert.deepEqual(await checkAiModeration("x"), clean);
  } finally {
    console.error = error;
  }
  assert.equal(errors.length, 1);
});

test("sensitivity labels map to thresholds", () => {
  assert.equal(sensitivityThreshold("low"), 0.85);
  assert.equal(sensitivityThreshold("medium"), 0.6);
  assert.equal(sensitivityThreshold("high"), 0.35);
});

const action = { type: "send_channel" } as never;

test("template without components renders text and embeds only", () => {
  const payload = buildTemplateMessage({ id: 1, guildId: "g", name: "n", content: {}, sticky: false, scheduledAt: null });
  assert.equal(payload.content, undefined);
  assert.deepEqual(payload.embeds, []);
  assert.equal(payload.components, undefined);
  const withText = buildTemplateMessage({ id: 1, guildId: "g", name: "n", content: { text: "hi", embeds: [{ title: "t" }] }, sticky: false, scheduledAt: null });
  assert.equal(withText.content, "hi");
  assert.deepEqual(withText.embeds, [{ title: "t" }]);
});

test("template buttons are capped at five and unknown styles fall back to secondary", () => {
  const buttons = Array.from({ length: 7 }, (_, i) => ({ id: `b${i}`, label: `L${i}`, style: i === 0 ? "Danger" : "Weird", action }));
  const payload = buildTemplateMessage({ id: 4, guildId: "g", name: "n", content: { buttons }, sticky: false, scheduledAt: null });
  const row = (payload.components![0] as any).toJSON();
  assert.equal(row.components.length, 5);
  assert.equal(row.components[0].custom_id, "tplbtn:4:b0");
  assert.equal(row.components[0].style, ButtonStyle.Danger);
  assert.equal(row.components[1].style, ButtonStyle.Secondary);
});

test("template select menu uses the placeholder or a default and caps options at 25", () => {
  const options = Array.from({ length: 30 }, (_, i) => ({ id: `o${i}`, label: `Option ${i}`, action }));
  const withPlaceholder = buildTemplateMessage({ id: 2, guildId: "g", name: "n", content: { selectMenu: { id: "m", placeholder: "Pick", options } }, sticky: false, scheduledAt: null });
  const menu = (withPlaceholder.components![0] as any).toJSON().components[0];
  assert.equal(menu.custom_id, "tplsel:2:m");
  assert.equal(menu.placeholder, "Pick");
  assert.equal(menu.options.length, 25);
  const without = buildTemplateMessage({ id: 2, guildId: "g", name: "n", content: { selectMenu: { id: "m", placeholder: "", options } }, sticky: false, scheduledAt: null });
  assert.equal((without.components![0] as any).toJSON().components[0].placeholder, "Select an option");
});

test("cooldowns allow the first use, block repeats and ignore zero seconds", () => {
  const client = { cooldowns: new Map() } as never;
  assert.equal(checkCooldown(client, "k", "u", 0), 0);
  assert.equal(checkCooldown(client, "k", "u", 10), 0);
  const remaining = checkCooldown(client, "k", "u", 10);
  assert.ok(remaining > 0 && remaining <= 10);
  assert.equal(checkCooldown(client, "k", "other", 10), 0);
});
