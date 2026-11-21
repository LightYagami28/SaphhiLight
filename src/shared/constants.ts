export function parseChoice<T extends string>(values: readonly T[], value: string, label: string): T {
  const found = values.find((candidate) => candidate === value);
  if (!found) throw new Error(`${label} non valido: ${value}`);
  return found;
}

export const DEFAULT_PREFIX = "s!";

export const PUNISHMENT_TYPES = ["warn", "mute", "kick", "ban"] as const;
export type PunishmentType = (typeof PUNISHMENT_TYPES)[number];

export const IMMUNITY_SCOPES = ["global", "ban", "kick", "mute", "warn"] as const;
export type ImmunityScope = (typeof IMMUNITY_SCOPES)[number];

export const AUTOMOD_RULE_TYPES = [
  "keyword",
  "spam",
  "mention_spam",
  "invite_link",
  "link",
  "advanced",
  "ai",
] as const;
export type AutomodRuleType = (typeof AUTOMOD_RULE_TYPES)[number];

export const AUTOMOD_ACTIONS = [
  "delete",
  "warn",
  "mute",
  "kick",
  "ban",
  "report",
  "message",
] as const;
export type AutomodAction = (typeof AUTOMOD_ACTIONS)[number];

export const LOG_CATEGORIES = [
  "message_delete",
  "message_edit",
  "member_join",
  "member_leave",
  "member_update",
  "ban_add",
  "ban_remove",
  "kick",
  "role_create",
  "role_delete",
  "role_update",
  "channel_create",
  "channel_delete",
  "channel_update",
  "voice_state",
  "case_create",
  "poll_delete",
  "sticky_message",
] as const;
export type LogCategory = (typeof LOG_CATEGORIES)[number];

export const WELCOME_MESSAGE_TYPES = ["join", "leave", "boost", "role"] as const;
export type WelcomeMessageType = (typeof WELCOME_MESSAGE_TYPES)[number];

export const SOCIAL_PLATFORMS = ["youtube", "twitch", "tiktok"] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export const REACTION_ROLE_MODES = ["normal", "reversed"] as const;
export type ReactionRoleMode = (typeof REACTION_ROLE_MODES)[number];

export const ROLE_CONNECTION_LOGIC = ["AND", "OR"] as const;
export type RoleConnectionLogic = (typeof ROLE_CONNECTION_LOGIC)[number];

export interface BrandingTierDefinition {
  key: "small" | "medium" | "large" | "xlarge";
  label: string;
  maxMembers: number | null;
  monthlyEUR: number;
  yearlyEUR: number;
}

export const BRANDING_TIERS: BrandingTierDefinition[] = [
  { key: "small", label: "Under 1,000 members", maxMembers: 1000, monthlyEUR: 5, yearlyEUR: 55 },
  { key: "medium", label: "1,000-30,000 members", maxMembers: 30000, monthlyEUR: 8, yearlyEUR: 88 },
  { key: "large", label: "30,000-100,000 members", maxMembers: 100000, monthlyEUR: 12, yearlyEUR: 132 },
  { key: "xlarge", label: "Over 100,000 members", maxMembers: null, monthlyEUR: 15, yearlyEUR: 165 },
];

export const APPEAL_STATUSES = ["pending", "accepted", "rejected"] as const;
export type AppealStatus = (typeof APPEAL_STATUSES)[number];
