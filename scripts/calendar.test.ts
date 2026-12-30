import { describe, expect, test } from "bun:test";
import type { DocRecord } from "../web/src/api/client";
import {
  buildJournalDraft,
  buildMonthGrid,
  chipTitle,
  extractDateFromExcerpt,
  extractDateFromText,
  groupDocsByDate,
  resolveDocumentDate,
  isJournalDoc,
  shiftDateKey,
  shiftMonth,
} from "../web/src/utils/calendar";
import { CALENDAR_PAGE_SIZE, loadCalendarDocs } from "../web/src/utils/calendar-docs";
import { normalizeLinkHref } from "../web/src/utils/links";

function makeDoc(overrides: Partial<DocRecord>): DocRecord {
  return {
    id: overrides.id ?? "doc-1",
    slug: overrides.slug ?? "doc-1",
    title: overrides.title ?? "Untitled",
    tags: overrides.tags ?? [],
    reviewStatus: "draft",
    restoreEpoch: 0,
    openSuggestionsCount: 0,
    openCommentsCount: 0,
    excerpt: overrides.excerpt ?? "",
    teamId: overrides.teamId ?? null,
    folderId: null,
    teamSlug: null,
    teamName: null,
    ownerName: "Owner",
    ownerColorIndex: 0,
    createdAt: overrides.createdAt ?? "2026-12-10T09:00:00Z",
    updatedAt: overrides.updatedAt ?? "2026-12-12T10:00:00Z",
    trashedAt: overrides.trashedAt ?? null,
  };
}

describe("calendar date extraction", () => {
  test("extracts ISO, slash, dot, Korean, and compact dates", () => {
    expect(extractDateFromText("2026-12-30 일지")).toBe("2026-12-30");
    expect(extractDateFromText("daily/2026/3/5-notes")).toBe("2026-03-05");
    expect(extractDateFromText("2026.07.09 주간 회고")).toBe("2026-07-09");
    expect(extractDateFromText("2026년 4월 8일 업무 일지")).toBe("2026-04-08");
    expect(extractDateFromText("20261201_회의록")).toBe("2026-12-01");
  });

  test("rejects invalid calendar dates and non-date numbers", () => {
    expect(extractDateFromText("2026-02-30 invalid")).toBeNull();
    expect(extractDateFromText("2026-13-01 invalid")).toBeNull();
    expect(extractDateFromText("Issue #12345678")).toBeNull();
    expect(extractDateFromText("Ordinary architecture RFC")).toBeNull();
  });

  test("extracts frontmatter-style dates from excerpt", () => {
    expect(extractDateFromExcerpt("---\ndate: 2026-11-15\n---\nSummary")).toBe("2026-11-15");
    expect(extractDateFromExcerpt("날짜: 2026년 11월 3일\n오늘 작업 내용")).toBe("2026-11-03");
    expect(extractDateFromExcerpt("No metadata date here")).toBeNull();
  });
});

describe("document date matching priority", () => {
  test("prioritizes title > slug > frontmatter > created/updated fallback", () => {
    const titleWins = resolveDocumentDate(makeDoc({
      title: "2026-12-25 성탄절 일지",
      slug: "2026-12-20-note",
      excerpt: "date: 2026-12-18",
      createdAt: "2026-12-10T09:00:00Z",
    }));
    expect(titleWins).toEqual({ dateKey: "2026-12-25", source: "title", isExplicitJournal: true });

    const slugWins = resolveDocumentDate(makeDoc({
      title: "주간 회고",
      slug: "2026-12-20-weekly",
      excerpt: "date: 2026-12-18",
      createdAt: "2026-12-10T09:00:00Z",
    }));
    expect(slugWins).toEqual({ dateKey: "2026-12-20", source: "slug", isExplicitJournal: true });

    const fmWins = resolveDocumentDate(makeDoc({
      title: "배포 메모",
      slug: "deploy-note",
      excerpt: "date: 2026-12-18\n본문",
      createdAt: "2026-12-10T09:00:00Z",
    }));
    expect(fmWins).toEqual({ dateKey: "2026-12-18", source: "frontmatter", isExplicitJournal: false });

    const createdFallback = resolveDocumentDate(makeDoc({
      title: "일반 설계 문서",
      slug: "design-doc",
      createdAt: "2026-12-10T12:00:00Z",
      updatedAt: "2026-12-14T12:00:00Z",
    }), "created");
    expect(createdFallback?.source).toBe("created");
    expect(createdFallback?.isExplicitJournal).toBe(false);

    const updatedFallback = resolveDocumentDate(makeDoc({
      title: "일반 설계 문서",
      slug: "design-doc",
      createdAt: "2026-12-10T12:00:00Z",
      updatedAt: "2026-12-14T12:00:00Z",
    }), "updated");
    expect(updatedFallback?.source).toBe("updated");
    expect(updatedFallback?.isExplicitJournal).toBe(false);
  });

  test("groups docs by date, excludes trashed, supports journal filter, and prioritizes journals first", () => {
    const docs = [
      makeDoc({ id: "trashed", title: "2026-12-30 삭제됨", trashedAt: "2026-12-30T10:00:00Z" }),
      makeDoc({ id: "regular", title: "일반 메모", createdAt: "2026-12-30T12:00:00Z", updatedAt: "2026-12-30T15:00:00Z" }),
      makeDoc({ id: "journal", title: "2026-12-30 일지", createdAt: "2026-12-30T08:00:00Z", updatedAt: "2026-12-30T09:00:00Z" }),
    ];

    const allGrouped = groupDocsByDate(docs, { filter: "all" });
    const dec30 = allGrouped.get("2026-12-30") ?? [];
    expect(dec30.map((item) => item.doc.id)).toEqual(["journal", "regular"]);

    const journalsOnly = groupDocsByDate(docs, { filter: "journals" });
    expect((journalsOnly.get("2026-12-30") ?? []).map((item) => item.doc.id)).toEqual(["journal"]);
  });
});

describe("calendar month grid and journal drafts", () => {
  test("builds Sunday-to-Saturday grid and handles leap years and month shifts", () => {
    const dec2026 = buildMonthGrid(2026, 11, "2026-12-30");
    expect(dec2026.length % 7).toBe(0);
    expect(dec2026[0]?.weekday).toBe(0);
    expect(dec2026.at(-1)?.weekday).toBe(6);
    const todayCell = dec2026.find((cell) => cell.dateKey === "2026-12-30");
    expect(todayCell?.isToday).toBe(true);
    expect(todayCell?.inCurrentMonth).toBe(true);

    const feb2024 = buildMonthGrid(2024, 1, "2024-02-29");
    expect(feb2024.some((cell) => cell.dateKey === "2024-02-29" && cell.inCurrentMonth)).toBe(true);

    expect(shiftMonth(2026, 11, 1)).toEqual({ year: 2027, month: 0 });
    expect(shiftMonth(2026, 0, -1)).toEqual({ year: 2025, month: 11 });
  });

  test("builds localized journal drafts without duplicate H1", () => {
    const koDraft = buildJournalDraft("2026-12-30", "ko");
    expect(koDraft.title).toBe("2026-12-30 일지");
    expect(koDraft.tags).toEqual(["일지"]);
    expect(koDraft.markdown).toContain("## 오늘의 기록");
    expect(koDraft.markdown).not.toContain("# 2026-12-30 일지");

    const enDraft = buildJournalDraft("2026-12-30", "en");
    expect(enDraft.title).toBe("2026-12-30 Journal");
    expect(enDraft.tags).toEqual(["journal"]);
    expect(enDraft.markdown).toContain("## Notes");
    expect(enDraft.markdown).not.toContain("# 2026-12-30 Journal");
  });
});

test("a date in a title does not make a document a journal", () => {
  for (const title of ["20261210 배포 노트", "2026.12.15 분기 결산 회의록", "Catalog 2026-12-10"]) {
    expect(isJournalDoc(makeDoc({ title }))).toBe(false);
  }
  for (const title of ["2026-12-30 일지", "2026-12-30", "2026년 12월 24일 회고", "Daily 2026-12-10"]) {
    expect(isJournalDoc(makeDoc({ title }))).toBe(true);
  }
  expect(isJournalDoc(makeDoc({ title: "2026-12-10 기록", tags: ["일지"] }))).toBe(true);
});

test("day chips leave out the date the cell already shows", () => {
  const chip = (title: string) => chipTitle([...groupDocsByDate([makeDoc({ title })]).values()][0]![0]!);
  expect(chip("2026-12-29 저녁 회고")).toBe("저녁 회고");
  expect(chip("2026년 12월 24일 기록")).toBe("기록");
  expect(chip("2026-12-29")).toBe("2026-12-29");
  expect(chip("API 설계")).toBe("API 설계");
});

test("moving by month keeps the day inside the target month", () => {
  expect(shiftDateKey("2026-12-30", 2)).toBe("2027-02-28");
  expect(shiftDateKey("2027-03-31", -1)).toBe("2027-02-28");
  expect(shiftDateKey("2026-12-15", 1)).toBe("2027-01-15");
});

describe("calendar loading", () => {
  const all = Array.from({ length: 1534 }, (_, i) => makeDoc({ id: `d${i}`, slug: `d${i}` }));
  const page = (docs: DocRecord[], offset: number, total = docs.length) =>
    Promise.resolve({ items: docs.slice(offset, offset + CALENDAR_PAGE_SIZE), total, availableTags: [] });
  const options = { isCurrent: () => true, onProgress: () => undefined };

  test("loads past 1,000 documents", async () => {
    const load = await loadCalendarDocs((offset) => page(all, offset), options);
    expect(load?.docs.length).toBe(1534);
    expect(load?.complete).toBe(true);
  });

  test("reloads when a deletion shifts the pages, and reports a result that stays short", async () => {
    let calls = 0;
    const shifted = await loadCalendarDocs((offset) => {
      calls += 1;
      return page(calls === 1 ? all : all.slice(1), offset);
    }, options);
    expect(shifted?.complete).toBe(true);
    expect(shifted?.docs.some((doc) => doc.id === "d100")).toBe(true);

    const short = await loadCalendarDocs((offset) => page(all, offset, 1600), options);
    expect(short).toMatchObject({ total: 1600, complete: false });
  });

  test("stops when a newer load replaces it", async () => {
    expect(await loadCalendarDocs((offset) => page(all, offset), { ...options, isCurrent: () => false })).toBeNull();
  });
});

test("link addresses are completed or rejected", () => {
  expect(normalizeLinkHref("example.com")).toBe("https://example.com");
  expect(normalizeLinkHref(" example.com:8080/a?b=1 ")).toBe("https://example.com:8080/a?b=1");
  expect(normalizeLinkHref("한글.kr/문서")).toBe("https://한글.kr/문서");
  expect(normalizeLinkHref("http://localhost:3000")).toBe("http://localhost:3000");
  expect(normalizeLinkHref("me@example.com")).toBe("mailto:me@example.com");
  expect(normalizeLinkHref("/d/spec")).toBe("/d/spec");
  expect(normalizeLinkHref("not a link")).toBeNull();
  expect(normalizeLinkHref("hello")).toBeNull();
});
