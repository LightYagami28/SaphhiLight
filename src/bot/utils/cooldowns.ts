import { BotClient } from "@bot/structures/botClient";

/** Returns remaining seconds if the user is still on cooldown for `key`, otherwise records a fresh cooldown and returns 0. */
export function checkCooldown(client: BotClient, key: string, userId: string, seconds: number): number {
  if (seconds <= 0) return 0;
  let bucket = client.cooldowns.get(key);
  if (!bucket) {
    bucket = new Map();
    client.cooldowns.set(key, bucket);
  }
  const now = Date.now();
  const entry = bucket.get(userId);
  if (entry && entry.expiresAt > now) {
    return Math.ceil((entry.expiresAt - now) / 1000);
  }
  bucket.set(userId, { expiresAt: now + seconds * 1000 });
  return 0;
}
