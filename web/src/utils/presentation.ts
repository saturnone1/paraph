import { intlLocale, t } from "../i18n";

/** Avatars have room for two Latin letters but only one Hangul, Han, or kana character. */
export function initialsFor(name: string): string {
  const initials = fullInitials(name);
  const [first = ""] = initials;
  return /[\p{sc=Hangul}\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]/u.test(initials) ? first : initials;
}

function fullInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return "?";
  }
  if (parts.length === 1) {
    return (parts[0] ?? "?").slice(0, 2).toUpperCase();
  }
  const first = parts[0]?.[0] ?? "";
  const last = parts[parts.length - 1]?.[0] ?? "";
  return `${first}${last}`.toUpperCase();
}

export function slotClass(colorIndex: number): string {
  const normalized = ((Math.trunc(colorIndex) % 8) + 8) % 8;
  return `a${normalized + 1}`;
}

export function formatRelativeTime(iso: string, compact = false): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) {
    return "";
  }
  const diffSec = Math.max(0, Math.floor((Date.now() - parsed) / 1000));
  if (diffSec < 60) {
    return t("time.justNow");
  }
  if (diffSec < 3600) {
    const count = Math.floor(diffSec / 60);
    return t(compact ? "time.minutesCompact" : "time.minutesAgo", { count });
  }
  if (diffSec < 86400) {
    const count = Math.floor(diffSec / 3600);
    return t(compact ? "time.hoursCompact" : "time.hoursAgo", { count });
  }
  if (diffSec < 172800) {
    return t("time.yesterday");
  }
  if (diffSec < 604800) {
    const count = Math.floor(diffSec / 86400);
    return t(compact ? "time.daysCompact" : "time.daysAgo", { count });
  }
  return new Intl.DateTimeFormat(intlLocale(), {
    month: "short",
    day: "numeric",
  }).format(new Date(parsed));
}

export function authorSlotFromId(authorId: string): string {
  let hash = 0;
  for (let i = 0; i < authorId.length; i += 1) {
    hash = (hash * 31 + authorId.charCodeAt(i)) >>> 0;
  }
  return `a${(hash % 8) + 1}`;
}

export function ownerActorKey(key: string): string {
  const token = key.indexOf("/token:");
  return key.startsWith("user:") && token !== -1 ? key.slice(0, token) : key;
}

export function isAgentActor(key: string): boolean {
  return ownerActorKey(key) !== key;
}

export function authorAttribution(name: string, agent: boolean) {
  if (!agent) return { person: name, tool: "", label: name };
  const separator = " · via ";
  const split = name.lastIndexOf(separator);
  const person = split < 0 ? "" : name.slice(split + separator.length).trim();
  const tool = split < 0 ? name : name.slice(0, split).trim();
  const label = person && tool ? `${person} via ${tool}` : person || tool;
  return { person, tool, label };
}
