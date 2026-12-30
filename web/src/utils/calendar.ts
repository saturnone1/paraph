import type { DocRecord } from "../api/client";
import type { Locale } from "../i18n";

export type CalendarDateSource = "title" | "slug" | "frontmatter" | "created" | "updated";
export type CalendarFallbackBasis = "created" | "updated";
export type CalendarFilterMode = "all" | "journals";

export interface CalendarDocEntry {
  doc: DocRecord;
  dateKey: string;
  source: CalendarDateSource;
  isExplicitJournal: boolean;
}

export interface CalendarDayCell {
  dateKey: string;
  year: number;
  month: number; // 0-based (0..11)
  day: number;
  weekday: number; // 0 (Sun) .. 6 (Sat)
  inCurrentMonth: boolean;
  isToday: boolean;
}

const ISO_OR_SEP_DATE_RE = /(?:^|[^0-9])(19\d{2}|20\d{2}|21\d{2})[-/.](0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])(?=$|[^0-9])/;
const KOREAN_DATE_RE = /(19\d{2}|20\d{2}|21\d{2})\s*년\s*(0?[1-9]|1[0-2])\s*월\s*(0?[1-9]|[12]\d|3[01])\s*일/;
const COMPACT_DATE_RE = /(?:^|[^0-9])(199\d|20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?=$|[^0-9])/;
const FRONTMATTER_DATE_RE = /(?:^|[\r\n])\s*(?:date|journal_date|day|날짜|일지\s*날짜)\s*:\s*["']?([^\r\n"']+)["']?/i;
const JOURNAL_TAG_SET = new Set(["일지", "데일리", "일기", "회고", "journal", "daily", "diary", "log", "daily-note"]);

export function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function isValidCalendarDate(year: number, month1Based: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month1Based) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2199 || month1Based < 1 || month1Based > 12 || day < 1 || day > 31) return false;
  const probe = new Date(year, month1Based - 1, day);
  return (
    probe.getFullYear() === year &&
    probe.getMonth() === month1Based - 1 &&
    probe.getDate() === day
  );
}

export function formatDateKey(year: number, month0Based: number, day: number): string {
  return `${year}-${pad2(month0Based + 1)}-${pad2(day)}`;
}

export function parseDateKey(dateKey: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month1 = Number(match[2]);
  const day = Number(match[3]);
  if (!isValidCalendarDate(year, month1, day)) return null;
  return { year, month: month1 - 1, day };
}

export function localDateKeyFromDate(date: Date): string {
  return formatDateKey(date.getFullYear(), date.getMonth(), date.getDate());
}

export function localDateKeyFromIso(iso: string): string | null {
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) return null;
  return localDateKeyFromDate(new Date(timestamp));
}

export function extractDateFromText(text: string): string | null {
  if (!text) return null;
  for (const regex of [ISO_OR_SEP_DATE_RE, KOREAN_DATE_RE, COMPACT_DATE_RE]) {
    const match = regex.exec(text);
    if (!match) continue;
    const year = Number(match[1]);
    const month1 = Number(match[2]);
    const day = Number(match[3]);
    if (isValidCalendarDate(year, month1, day)) {
      return `${year}-${pad2(month1)}-${pad2(day)}`;
    }
  }
  return null;
}

export function extractDateFromExcerpt(excerpt: string): string | null {
  if (!excerpt) return null;
  const fieldMatch = FRONTMATTER_DATE_RE.exec(excerpt);
  if (!fieldMatch || !fieldMatch[1]) return null;
  return extractDateFromText(fieldMatch[1]);
}

const JOURNAL_WORD_RE = /일지|일기|데일리|회고|(?:^|[^a-z])(?:journal|diary|daily)(?![a-z])/i;

/** A dated title alone is not a journal: "2026.12.15 분기 결산 회의록" is a dated document. */
export function isJournalDoc(doc: Pick<DocRecord, "title" | "slug" | "tags">): boolean {
  return hasJournalTag(doc.tags) || JOURNAL_WORD_RE.test(doc.title) || JOURNAL_WORD_RE.test(doc.slug) ||
    (extractDateFromText(doc.title) !== null && stripDate(doc.title) === "");
}

function stripDate(title: string): string {
  let rest = title;
  for (const regex of [ISO_OR_SEP_DATE_RE, KOREAN_DATE_RE, COMPACT_DATE_RE]) {
    const match = regex.exec(rest);
    if (!match) continue;
    rest = rest.slice(0, match.index) + " " + rest.slice(match.index + match[0].length);
    break;
  }
  return rest.replace(/^[\s\-–—_:·.,()[\]]+|[\s\-–—_:·.,()[\]]+$/g, "");
}

/** The day cell already shows the date, so its chips leave a date in the title out. */
export function chipTitle(entry: CalendarDocEntry): string {
  return (entry.source === "title" && stripDate(entry.doc.title)) || entry.doc.title;
}

export function hasJournalTag(tags: readonly string[]): boolean {
  return tags.some((tag) => JOURNAL_TAG_SET.has(tag.trim().toLowerCase()));
}

/**
 * Resolves the calendar date for a document using the explicit journal-first priority:
 * 1. Explicit date in title (YYYY-MM-DD, YYYY.MM.DD, YYYY/MM/DD, YYYY년 M월 D일, YYYYMMDD)
 * 2. Explicit date in slug / filename
 * 3. Explicit frontmatter/header date line in excerpt (`date:` / `날짜:`)
 * 4. Fallback to document `createdAt` or `updatedAt` (configurable)
 */
export function resolveDocumentDate(
  doc: Pick<DocRecord, "title" | "slug" | "excerpt" | "tags" | "createdAt" | "updatedAt">,
  fallback: CalendarFallbackBasis = "created",
): { dateKey: string; source: CalendarDateSource; isExplicitJournal: boolean } | null {
  const isExplicitJournal = isJournalDoc(doc);
  const fromTitle = extractDateFromText(doc.title);
  if (fromTitle) {
    return { dateKey: fromTitle, source: "title", isExplicitJournal };
  }

  const fromSlug = extractDateFromText(doc.slug);
  if (fromSlug) {
    return { dateKey: fromSlug, source: "slug", isExplicitJournal };
  }

  const fromFrontmatter = extractDateFromExcerpt(doc.excerpt);
  if (fromFrontmatter) {
    return { dateKey: fromFrontmatter, source: "frontmatter", isExplicitJournal };
  }

  const primaryIso = fallback === "updated" ? doc.updatedAt : doc.createdAt;
  const secondaryIso = fallback === "updated" ? doc.createdAt : doc.updatedAt;
  const primaryKey = localDateKeyFromIso(primaryIso);
  if (primaryKey) {
    return {
      dateKey: primaryKey,
      source: fallback,
      isExplicitJournal,
    };
  }

  const secondaryKey = localDateKeyFromIso(secondaryIso);
  if (secondaryKey) {
    return {
      dateKey: secondaryKey,
      source: fallback === "updated" ? "created" : "updated",
      isExplicitJournal,
    };
  }

  return null;
}

export function groupDocsByDate(
  docs: readonly DocRecord[],
  options?: { fallback?: CalendarFallbackBasis; filter?: CalendarFilterMode },
): Map<string, CalendarDocEntry[]> {
  const fallback = options?.fallback ?? "created";
  const filter = options?.filter ?? "all";
  const grouped = new Map<string, CalendarDocEntry[]>();

  for (const doc of docs) {
    if (doc.trashedAt !== null) continue;
    const resolved = resolveDocumentDate(doc, fallback);
    if (!resolved) continue;
    if (filter === "journals" && !resolved.isExplicitJournal) continue;
    const bucket = grouped.get(resolved.dateKey);
    const entry: CalendarDocEntry = {
      doc,
      dateKey: resolved.dateKey,
      source: resolved.source,
      isExplicitJournal: resolved.isExplicitJournal,
    };
    if (bucket) bucket.push(entry);
    else grouped.set(resolved.dateKey, [entry]);
  }

  for (const entries of grouped.values()) {
    entries.sort((a, b) => {
      if (a.isExplicitJournal !== b.isExplicitJournal) {
        return a.isExplicitJournal ? -1 : 1;
      }
      return Date.parse(b.doc.updatedAt) - Date.parse(a.doc.updatedAt);
    });
  }

  return grouped;
}

export function buildMonthGrid(
  year: number,
  month0Based: number,
  todayKey: string,
): CalendarDayCell[] {
  const firstOfMonth = new Date(year, month0Based, 1);
  const startWeekday = firstOfMonth.getDay(); // 0 (Sun) .. 6 (Sat)
  const daysInMonth = new Date(year, month0Based + 1, 0).getDate();
  const totalCells = Math.ceil((startWeekday + daysInMonth) / 7) * 7;
  const cells: CalendarDayCell[] = [];

  for (let i = 0; i < totalCells; i += 1) {
    const cellDate = new Date(year, month0Based, 1 - startWeekday + i);
    const cellYear = cellDate.getFullYear();
    const cellMonth = cellDate.getMonth();
    const cellDay = cellDate.getDate();
    const dateKey = formatDateKey(cellYear, cellMonth, cellDay);
    cells.push({
      dateKey,
      year: cellYear,
      month: cellMonth,
      day: cellDay,
      weekday: cellDate.getDay(),
      inCurrentMonth: cellYear === year && cellMonth === month0Based,
      isToday: dateKey === todayKey,
    });
  }

  return cells;
}

export function shiftMonth(
  year: number,
  month0Based: number,
  deltaMonths: number,
): { year: number; month: number } {
  const shifted = new Date(year, month0Based + deltaMonths, 1);
  return { year: shifted.getFullYear(), month: shifted.getMonth() };
}

/** Moves a date by whole months and keeps the day, or uses the last day of a shorter month. */
export function shiftDateKey(dateKey: string, deltaMonths: number): string {
  const { year, month, day } = parseDateKey(dateKey)!;
  const next = shiftMonth(year, month, deltaMonths);
  const lastDay = new Date(next.year, next.month + 1, 0).getDate();
  return formatDateKey(next.year, next.month, Math.min(day, lastDay));
}

/** Headings only: guidance written as body text would have to be deleted first. */
export function buildJournalDraft(
  dateKey: string,
  currentLocale: Locale,
): { title: string; tags: string[]; markdown: string } {
  const ko = currentLocale === "ko";
  const [notes, tasks, memo] = ko ? ["오늘의 기록", "할 일", "메모"] : ["Notes", "Tasks", "Reflections"];
  return {
    title: ko ? `${dateKey} 일지` : `${dateKey} Journal`,
    tags: [ko ? "일지" : "journal"],
    markdown: `## ${notes}\n\n- \n\n## ${tasks}\n\n- [ ] \n\n## ${memo}\n`,
  };
}
