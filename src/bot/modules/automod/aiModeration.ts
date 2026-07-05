import { request } from "undici";
import { env } from "@shared/env";

let warnedMissingKey = false;

export interface AiModerationResult {
  flagged: boolean;
  categories: string[];
  maxScore: number;
}

/**
 * Uses OpenAI's moderation endpoint (free/cheap classification, not a chat completion) to flag
 * insults/threats/harassment beyond what a keyword list can catch. No-ops if OPENAI_API_KEY is
 * unset, so AI AutoMod degrades to "disabled" rather than throwing on every message.
 */
export async function checkAiModeration(content: string): Promise<AiModerationResult> {
  if (!env.openaiApiKey) {
    if (!warnedMissingKey) {
      console.warn("[automod:ai] OPENAI_API_KEY is not set - AI AutoMod rules will never trigger.");
      warnedMissingKey = true;
    }
    return { flagged: false, categories: [], maxScore: 0 };
  }
  if (!content.trim()) return { flagged: false, categories: [], maxScore: 0 };

  try {
    const res = await request("https://api.openai.com/v1/moderations", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.openaiApiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "omni-moderation-latest", input: content }),
      headersTimeout: 8000,
    });
    if (res.statusCode !== 200) return { flagged: false, categories: [], maxScore: 0 };

    const data = (await res.body.json()) as { results: { flagged: boolean; categories: Record<string, boolean>; category_scores: Record<string, number> }[] };
    const result = data.results[0];
    if (!result) return { flagged: false, categories: [], maxScore: 0 };

    const categories = Object.entries(result.categories).filter(([, v]) => v).map(([k]) => k);
    const maxScore = Math.max(0, ...Object.values(result.category_scores));
    return { flagged: result.flagged, categories, maxScore };
  } catch (err) {
    console.error("[automod:ai] moderation request failed", err);
    return { flagged: false, categories: [], maxScore: 0 };
  }
}

/** Maps Sapphire-style sensitivity labels to a minimum category score. */
export function sensitivityThreshold(sensitivity: "low" | "medium" | "high"): number {
  return { low: 0.85, medium: 0.6, high: 0.35 }[sensitivity];
}
