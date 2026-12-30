import { ref } from "vue";
import { en, type MessageKey } from "./en";
import { ko } from "./ko";

export type Locale = "ko" | "en";
export type { MessageKey };

const LOCALE_STORAGE_KEY = "paraph:locale";
const catalogs: Record<Locale, Record<MessageKey, string>> = { ko, en };

function parseLocale(raw: string | null | undefined): Locale | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "ko" || normalized.startsWith("ko-")) return "ko";
  if (normalized === "en" || normalized.startsWith("en-")) return "en";
  return null;
}

function loadInitialLocale(): Locale {
  if (typeof window !== "undefined") {
    try {
      const fromQuery = parseLocale(new URLSearchParams(window.location.search).get("lang"));
      if (fromQuery) return fromQuery;
    } catch {
      // Ignore malformed location in non-browser environments.
    }
    try {
      const stored = parseLocale(window.localStorage.getItem(LOCALE_STORAGE_KEY));
      if (stored) return stored;
    } catch {
      // Ignore storage unavailability in restricted contexts.
    }
  }
  return "ko";
}

function applyLocaleToDocument(next: Locale): void {
  if (typeof document !== "undefined") {
    document.documentElement.lang = next;
  }
}

export const locale = ref<Locale>(loadInitialLocale());
applyLocaleToDocument(locale.value);

export function setLocale(next: Locale): void {
  locale.value = next;
  applyLocaleToDocument(next);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // Ignore storage unavailability.
    }
  }
}

export function toggleLocale(): void {
  setLocale(locale.value === "ko" ? "en" : "ko");
}

export function intlLocale(): string {
  return locale.value === "ko" ? "ko-KR" : "en-US";
}

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const template = catalogs[locale.value][key];
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : match,
  );
}

export function formatLocalizedDate(
  iso: string,
  options: Intl.DateTimeFormatOptions,
): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return new Intl.DateTimeFormat(intlLocale(), options).format(new Date(parsed));
}

export function roleLabel(role: "owner" | "edit" | "suggest" | "comment" | "view"): string {
  return t(`role.${role}`);
}

export function memberCountLabel(count: number): string {
  return count === 1 ? t("review.memberCountOne") : t("review.memberCountMany", { count });
}
