import { describe, expect, test } from "bun:test";
import type { DocRecord } from "../web/src/api/client";
import {
  buildJournalDraft,
  buildMonthGrid,
  extractDateFromExcerpt,
  extractDateFromText,
  groupDocsByDate,
  resolveDocumentDate,
  shiftMonth,
} from "../web/src/utils/calendar";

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
    expect(fmWins).toEqual({ dateKey: "2026-12-18", source: "frontmatter", isExplicitJournal: true });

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
