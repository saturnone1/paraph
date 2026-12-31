import { afterEach, expect, test } from "bun:test";
import { en, type MessageKey } from "../web/src/i18n/en";
import { ko } from "../web/src/i18n/ko";
import { locale, setLocale, t } from "../web/src/i18n";
import {
  localizeApiError,
  localizeAuditAction,
  localizeBlockEditError,
  localizeBlockType,
  localizeBuiltinTemplate,
  localizeMarkdownWarnings,
  localizeSuggestionConflict,
  localizeSuggestionSummary,
  localizeSystemName,
} from "../web/src/i18n/translate-server";
import { mentionNames } from "../web/src/editor/comment-markdown";
import { teamLabel } from "../web/src/utils/teams";
import { formatRelativeTime } from "../web/src/utils/presentation";

afterEach(() => {
  setLocale("ko");
});

test("ko and en catalogs have identical keys and placeholders", () => {
  const enKeys = Object.keys(en).sort() as MessageKey[];
  const koKeys = Object.keys(ko).sort() as MessageKey[];
  expect(koKeys).toEqual(enKeys);

  const placeholders = (text: string) =>
    [...text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]!).sort();

  for (const key of enKeys) {
    expect(ko[key].length).toBeGreaterThanOrEqual(0);
    expect(placeholders(ko[key])).toEqual(placeholders(en[key]));
  }
});

test("default locale is ko and supports interpolation and switching", () => {
  expect(locale.value).toBe("ko");
  expect(t("common.documents")).toBe("문서");
  expect(t("home.countMany", { count: 5 })).toBe("문서 5개");

  setLocale("en");
  expect(t("common.documents")).toBe("Documents");
  expect(t("home.countMany", { count: 5 })).toBe("5 documents");
});

test("formatRelativeTime renders Korean by default and English when switched", () => {
  const now = Date.now();
  expect(formatRelativeTime(new Date(now - 5_000).toISOString())).toBe("방금 전");
  expect(formatRelativeTime(new Date(now - 10 * 60_000).toISOString())).toBe("10분 전");
  expect(formatRelativeTime(new Date(now - 10 * 60_000).toISOString(), true)).toBe("10분");
  expect(formatRelativeTime(new Date(now - 3 * 3600_000).toISOString())).toBe("3시간 전");
  expect(formatRelativeTime(new Date(now - 30 * 3600_000).toISOString())).toBe("어제");
  expect(formatRelativeTime(new Date(now - 3 * 86400_000).toISOString())).toBe("3일 전");

  setLocale("en");
  expect(formatRelativeTime(new Date(now - 5_000).toISOString())).toBe("Just now");
  expect(formatRelativeTime(new Date(now - 10 * 60_000).toISOString())).toBe("10m ago");
  expect(formatRelativeTime(new Date(now - 30 * 3600_000).toISOString())).toBe("Yesterday");
});

test("server API errors and WASM messages localize to Korean", () => {
  expect(localizeApiError("INVALID_CREDENTIALS", 401, "Invalid email or password")).toBe(
    "이메일 또는 비밀번호가 올바르지 않습니다.",
  );
  expect(localizeApiError("DOC_TRASHED", 410, "Document is in trash")).toContain("휴지통");
  expect(localizeApiError("UNKNOWN_CODE", 500, "boom")).toBe("서버 오류가 발생했습니다 (HTTP 500).");

  expect(localizeApiError("INVALID_SLUG", 400, "slug must be 1..=128 characters")).toContain("슬러그");
  expect(localizeApiError("NEW_CODE", 400, "raw English")).toBe("요청을 처리할 수 없습니다 (NEW_CODE).");

  expect(localizeSuggestionSummary('Replace: "old" -> "new"', "replace")).toEqual({
    label: "교체:",
    deleted: '"old"',
    inserted: '"new"',
    detail: undefined,
    fullText: '교체: "old" → "new"',
  });
  expect(localizeSuggestionSummary('Add: "hello"', "insert")).toEqual({
    label: "추가:",
    inserted: '"hello"',
    detail: undefined,
    fullText: '추가: "hello"',
  });
  expect(localizeSuggestionSummary("Format: Heading 2 (was Paragraph)", "block_attr")).toEqual({
    label: "서식:",
    detail: "제목 2 (기존: 문단)",
    fullText: "서식: 제목 2 (기존: 문단)",
  });
  expect(localizeSuggestionSummary("Format: bold off → on, Link no link → https://a.test", "format")).toEqual({
    label: "서식:",
    detail: "굵게 해제 → 적용, 링크 추가 (https://a.test)",
    fullText: "서식: 굵게 해제 → 적용, 링크 추가 (https://a.test)",
  });
  expect(localizeSuggestionSummary("Insert 3 blocks", "multi_block").label).toBe("블록 3개 삽입");
  for (const [text, kind, expected] of [
    ['Indent list item: "둘"', "multi_block", '목록 항목 들여쓰기: "둘"'],
    ['Outdent 2 list items: "둘"', "multi_block", '목록 항목 2개 내어쓰기: "둘"'],
    ["Remove 2 list items from the list", "multi_block", "목록에서 2개 빼기"],
    ["Indent 1 code line", "multi_block", "코드 1줄 들여쓰기"],
    ["Outdent 3 code lines", "multi_block", "코드 3줄 내어쓰기"],
    ['Check task: "할: 일"', "block_attr", '할 일 완료로 표시: "할: 일"'],
    ["Uncheck task", "block_attr", "할 일 미완료로 표시"],
    ['Delete: "전체"', "delete", '삭제: "전체"'],
  ] as const) expect(localizeSuggestionSummary(text, kind).fullText).toBe(expected);
  expect(
    localizeSuggestionConflict(
      "This block contains another suggestion. Review it before changing the block.",
    ),
  ).toContain("다른 제안");

  expect(
    localizeMarkdownWarnings(["Raw HTML is saved as escaped text."]),
  ).toEqual(["원시 HTML은 이스케이프된 일반 텍스트로 저장됩니다."]);

  expect(localizeBlockEditError("invalid input: The block is no longer available.")).toBe(
    "해당 블록을 더 이상 찾을 수 없습니다.",
  );
  expect(localizeBlockType("bulletList")).toBe("글머리 기호 목록");

  const localized = localizeBuiltinTemplate({
    id: "builtin:rfc",
    builtin: true,
    name: "RFC / Technical spec",
    description: "Structured technical proposal",
    bodyMd: "# RFC: Proposal title",
  });
  expect(localized.name).toBe("RFC / 기술 명세서");
  expect(localized.bodyMd).toContain("## 배경");
  expect(localized.bodyMd).toContain("## 롤아웃 계획");

  for (const id of ["builtin:adr", "builtin:meeting-notes", "builtin:postmortem"]) {
    const item = localizeBuiltinTemplate({ id, builtin: true, name: "en", description: "en", bodyMd: "en" });
    expect(item.bodyMd).not.toBe("en");
  }

  expect(localizeAuditAction("doc.create")).toBe("문서 생성");
  expect(localizeAuditAction("auth.login_failed")).toBe("로그인 실패");
  expect(localizeSystemName("Instance Admin")).toBe("인스턴스 관리자");
  expect(localizeSystemName("Workspace Owner")).toBe("워크스페이스 소유자");
  setLocale("en");
  expect(localizeAuditAction("doc.create")).toBe("doc.create");
  expect(localizeSystemName("Instance Admin")).toBe("Instance Admin");
});

test("every audit action the server writes has a Korean label", async () => {
  const root = `${import.meta.dir}/../crates/paraph-server/src`;
  const actions = new Set<string>();
  for await (const path of new Bun.Glob("**/*.rs").scan(root)) {
    if (!/^(api|mcp|rooms[\\/]actor)/.test(path)) continue;
    const source = await Bun.file(`${root}/${path}`).text();
    for (const [, action] of source.matchAll(/"((?:acl|admin|approval|attachment|auth|comment|doc|export|review|share_link|sync|team|template|token|version|webhook)\.[a-z_.]+)"/g)) {
      if (action) actions.add(action);
    }
  }
  expect(actions.size).toBeGreaterThan(30);
  expect([...actions].filter((action) => localizeAuditAction(action) === action)).toEqual([]);
});

test("team names show the slug only when two teams share a name", () => {
  const teams = [
    { id: "1", name: "디자인", slug: "dijain-1" },
    { id: "2", name: "디자인", slug: "dijain-2" },
    { id: "3", name: "개발", slug: "gaebal" },
  ];
  expect(teams.map((team) => teamLabel(team, teams))).toEqual(["디자인 (dijain-1)", "디자인 (dijain-2)", "개발"]);
});

test("mentions in excerpts show names, also when the excerpt ends inside one", () => {
  const id = "0192f0c4-0000-7000-8000-000000000001";
  const token = `@[박준호](user:${id})`;
  expect(mentionNames(`${token} 봐 주세요`)).toBe("@박준호 봐 주세요");
  for (let end = 4; end < token.length; end += 1) {
    expect(mentionNames(`확인 ${token.slice(0, end)}`)).toMatch(/^확인 @박준?호?$/);
  }
  expect(mentionNames("a@b.com [링크](https://a.test)")).toBe("a@b.com [링크](https://a.test)");
});
