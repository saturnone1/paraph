import { expect, test } from "bun:test";
import { hasMarkdownBlocks } from "../web/src/editor/markdown-paste";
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
