import { parseMarkdown } from "loro-prosemirror/wasm";
import { Fragment, Slice } from "prosemirror-model";
import { Selection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";

// Three digits at most, so a line that starts with a date such as "2026. 12. 30." stays text.
const blockLine = /^ {0,3}(?:#{1,6}[ \t]+\S|(?:[-*+]|\d{1,3}[.)])[ \t]+\S|>[ \t]?\S|(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$|\[\^[^\]\s]+\]:)/;
const fence = /^ {0,3}(?:`{3,}[^`]*|~{3,}.*)$/;
const tableDelimiter = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

/** Whether the text has headings, lists, quotes, code fences, rules, footnotes, or tables. */
export function hasMarkdownBlocks(text: string): boolean {
  const lines = text.split(/\r\n?|\n/).map((line) => line.trimEnd());
  return lines.some((line, index) => blockLine.test(line) || fence.test(line) ||
    (line.includes("|") && tableDelimiter.test(line) && Boolean(lines[index - 1]?.includes("|"))));
}

/** Ctrl+Shift+V asks for the text as it is. ProseMirror records the keys but does not pass them on. */
export function isPlainPaste(view: EditorView): boolean {
  const input = (view as unknown as { input?: { shiftKey?: boolean; lastKeyCode?: number | null } }).input;
  return Boolean(input?.shiftKey) && input?.lastKeyCode !== 45; // Shift+Insert is an ordinary paste.
}

/** Parses pasted Markdown source, or returns null when the paste is not Markdown or cannot hold blocks here. */
export function markdownPasteSlice(view: EditorView, event: ClipboardEvent): Slice | null {
  const data = event.clipboardData;
  const text = data?.getData("text/plain") ?? "";
  if (!data || data.files.length || data.getData("text/html") || isPlainPaste(view) || !hasMarkdownBlocks(text)) return null;
  const { $from, $to } = view.state.selection;
  if ($from.parent.type.spec.code || $to.parent.type.spec.code ||
      (view.state.storedMarks ?? $from.marks()).some((mark) => mark.type.name === "code")) return null;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if ($from.node(depth).type.spec.tableRole) return null;
  }
  // One line inside a sentence, such as "- 3", is more likely text than a list.
  if ($from.parent.content.size && $from.sameParent($to) && !/[\r\n]/.test(text.trim())) return null;
  try {
    const blocks = parseMarkdown(text).map((block) => view.state.schema.nodeFromJSON(block));
    for (const block of blocks) block.check();
    const open = (type: string | undefined) => Number(type === "paragraph");
    return new Slice(Fragment.from(blocks), open(blocks[0]?.type.name), open(blocks.at(-1)?.type.name));
  } catch (error) {
    console.warn("Pasted Markdown was kept as text:", error);
    return null;
  }
}

/** The range to replace. A list pasted into an empty item of the same kind takes the place of that item. */
export function pasteRange(view: EditorView, slice: Slice): { from: number; to: number; slice: Slice } {
  const { $from, empty, from, to } = view.state.selection;
  const list = slice.content.firstChild;
  const depth = $from.depth - 1;
  if (empty && depth > 1 && list && slice.content.childCount === 1 && !$from.parent.content.size &&
      $from.node(depth).childCount === 1 && list.firstChild?.type === $from.node(depth).type) {
    return { from: $from.before(depth), to: $from.after(depth), slice: new Slice(list.content, 0, 0) };
  }
  return { from, to, slice };
}

/** Replaces the selection without the paste metadata that would run inline paste rules on the result. */
export function insertPastedSlice(view: EditorView, pasted: Slice): void {
  const { tr } = view.state;
  const { from, to, slice } = pasteRange(view, pasted);
  tr.replaceRange(from, to, slice);
  tr.setSelection(Selection.near(tr.doc.resolve(tr.mapping.map(to)), -1));
  view.dispatch(tr.scrollIntoView().setMeta("paste", true));
}
