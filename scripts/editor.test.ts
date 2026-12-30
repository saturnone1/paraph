import { expect, test } from "bun:test";
import { Schema } from "../web/node_modules/prosemirror-model";
import { clipboardText } from "../web/src/editor/clipboard-text";
import { hasMarkdownBlocks } from "../web/src/editor/markdown-paste";
import { parseTsv } from "../web/src/editor/table-paste";
import { locale } from "../web/src/i18n";
import { localizeSuggestionError, localizeSyncReason, storedSystemName } from "../web/src/i18n/translate-server";
import { initialsFor } from "../web/src/utils/presentation";

test("pasted text counts as Markdown only when it has block syntax", () => {
  for (const text of [
    "# 제목", "- 하나\r\n- 둘", "1. 첫째", "- [ ] 할 일", "> 인용", "앞\n\n---\n\n뒤",
    "```js\nlet x = 1;\n```", "| a | b |\n|---|---|\n| 1 | 2 |", "a | b\n--|:-:\n1 | 2", "[^1]: 주석",
  ]) expect([text, hasMarkdownBlocks(text)]).toEqual([text, true]);
  for (const text of [
    "", "평범한 문장", "**굵게**만 있음", "#태그", "2026. 12. 30. 회의", "-3도", "a | b", "x --- y", "3.14", "a\n\nb",
  ]) expect([text, hasMarkdownBlocks(text)]).toEqual([text, false]);
});

test("avatars show one Hangul, Han, or kana character", () => {
  expect(initialsFor("김민아")).toBe("김");
  expect(initialsFor("홍 길동")).toBe("홍");
  expect(initialsFor("山田 太郎")).toBe("山");
  expect(initialsFor("Alex Rivera")).toBe("AR");
  expect(initialsFor("mina")).toBe("MI");
  expect(initialsFor(" ")).toBe("?");
});

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*" },
    bulletList: { group: "block", content: "listItem+" },
    listItem: { content: "block+" },
    table: { group: "block", content: "tableRow+" },
    tableRow: { content: "tableCell+" },
    tableCell: { content: "block+" },
    text: { group: "inline" },
    hardBreak: { group: "inline", inline: true },
  },
});

test("copied lists and tables have no blank lines in plain text", () => {
  const p = (...parts: string[]) => ({
    type: "paragraph",
    content: parts.flatMap((text, index) => [...(index ? [{ type: "hardBreak" }] : []), { type: "text", text }]),
  });
  const item = (...content: unknown[]) => ({ type: "listItem", content });
  const row = (...cells: unknown[]) => ({ type: "tableRow", content: cells.map((cell) => ({ type: "tableCell", content: [cell] })) });
  const doc = schema.nodeFromJSON({ type: "doc", content: [
    p("앞", "줄"),
    { type: "bulletList", content: [item(p("하나"), { type: "bulletList", content: [item(p("안쪽"))] }), item(p("둘"))] },
    { type: "table", content: [row(p("이름"), p("값")), row(p("가", "나"), { type: "paragraph" })] },
    p("뒤"),
  ] });
  expect(clipboardText(doc.content)).toBe("앞\n줄\n\n하나\n안쪽\n둘\n\n이름\t값\n가 나\t\n\n뒤");
  expect(clipboardText(doc.child(1).content)).toBe("하나\n안쪽\n둘");
  expect(clipboardText(doc.child(0).content)).toBe("앞\n줄");
});

test("Korean screens find built-in accounts by the name they show", () => {
  const before = locale.value;
  locale.value = "ko";
  expect(storedSystemName("관리")).toBe("Instance Admin");
  expect(storedSystemName("인스")).toBe("Instance Admin");
  expect(storedSystemName("김")).toBeUndefined();
  expect(storedSystemName(" ")).toBeUndefined();
  expect(localizeSuggestionError("This block contains another suggestion. Resolve it first.")).toMatch(/[가-힣]/);
  expect(localizeSuggestionError("some new core failure")).toMatch(/^[^A-Za-z]*$/);
  expect(localizeSyncReason("update rejected")).toMatch(/[가-힣]/);
  locale.value = "en";
  expect(storedSystemName("관리")).toBeUndefined();
  expect(localizeSyncReason("update rejected")).toBe("update rejected");
  locale.value = before;
});

test("copied spreadsheet cells keep their rows, columns, and quoted text", () => {
  expect(parseTsv("가\t나\r\n다\t라\r\n")).toEqual([["가", "나"], ["다", "라"]]);
  expect(parseTsv("\t\n1\t")).toEqual([["", ""], ["1", ""]]);
  expect(parseTsv('"두\n줄"\t"따""옴\t표"\n"안 닫힘\t3" 자')).toEqual([["두\n줄", '따"옴\t표'], ['"안 닫힘', '3" 자']]);
});
