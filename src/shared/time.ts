const UNIT_MS: Record<string, number> = {
  s: 1000,
  sec: 1000,
  secs: 1000,
  second: 1000,
  seconds: 1000,
  m: 60_000,
  min: 60_000,
  mins: 60_000,
  minute: 60_000,
  minutes: 60_000,
  h: 3_600_000,
  hr: 3_600_000,
  hrs: 3_600_000,
  hour: 3_600_000,
  hours: 3_600_000,
  d: 86_400_000,
  day: 86_400_000,
  days: 86_400_000,
  w: 604_800_000,
  week: 604_800_000,
  weeks: 604_800_000,
  mo: 2_629_800_000,
  month: 2_629_800_000,
  months: 2_629_800_000,
  y: 31_557_600_000,
  year: 31_557_600_000,
  years: 31_557_600_000,
};

const DURATION_RE = /(\d{1,15}(?:\.\d{1,15})?)\s{0,10}([a-zA-Z]{1,20})/g;

/** Parses free-form durations like "1d2h30m" or "10 minutes" into milliseconds. Returns null if unparsable. */
export function parseDuration(input: string): number | null {
  if (!input) return null;
  const trimmed = input.trim().toLowerCase();
  if (trimmed === "permanent" || trimmed === "perm" || trimmed === "forever") return null;

  let total = 0;
  let matched = false;
  for (const match of trimmed.matchAll(DURATION_RE)) {
    const amount = Number(match[1]);
    const unit = UNIT_MS[match[2]];
    if (!unit || Number.isNaN(amount)) continue;
    total += amount * unit;
    matched = true;
  }
  return matched ? Math.round(total) : null;
}

export function formatDurationMs(ms: number): string {
  if (ms <= 0) return "0s";
  const units: [string, number][] = [
    ["y", 31_557_600_000],
    ["mo", 2_629_800_000],
    ["w", 604_800_000],
    ["d", 86_400_000],
    ["h", 3_600_000],
    ["m", 60_000],
    ["s", 1000],
  ];
  const parts: string[] = [];
  let remaining = ms;
  for (const [label, unitMs] of units) {
    const value = Math.floor(remaining / unitMs);
    if (value > 0) {
      parts.push(`${value}${label}`);
      remaining -= value * unitMs;
    }
    if (parts.length >= 2) break;
  }
  return parts.length ? parts.join(" ") : "0s";
}

const PAD = (n: number) => String(n).padStart(2, "0");

/**
 * Formats a Date using a lightweight custom-token format string
 * (DD, MM, YYYY, HH, mm, ss, dddd, A) instead of pulling in a full date library,
 * matching Sapphire's dashboard "date format" setting semantics.
 */
export function formatDate(date: Date, format: string, locale = "en"): string {
  const weekday = date.toLocaleDateString(locale, { weekday: "long" });
  const hours24 = date.getHours();
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const tokens: Record<string, string> = {
    dddd: weekday,
    YYYY: String(date.getFullYear()),
    MM: PAD(date.getMonth() + 1),
    DD: PAD(date.getDate()),
    HH: PAD(hours24),
    hh: PAD(hours12),
    mm: PAD(date.getMinutes()),
    ss: PAD(date.getSeconds()),
    A: hours24 >= 12 ? "PM" : "AM",
  };
  return format.replace(/dddd|YYYY|MM|DD|HH|hh|mm|ss|A/g, (token) => tokens[token] ?? token);
}
