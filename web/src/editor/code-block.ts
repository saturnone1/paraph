import type { Editor } from "@tiptap/core";
import { Fragment, type Node, type NodeType, Slice } from "prosemirror-model";
import { AllSelection, type EditorState, Plugin, TextSelection, type Transaction } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";

type Dispatch = ((tr: Transaction) => void) | undefined;

function isEmptyParagraph(node: Node) {
  return node.type.name === "paragraph" && node.content.size === 0;
}

/** Joins the selected blocks into one code block, a line each. Returns false when that does not apply. */
export function joinIntoCodeBlock(state: EditorState, tr: Transaction, dispatch: Dispatch, type: NodeType, attrs?: object): boolean {
  const { $from, $to } = state.selection;
  const nearest = $from.blockRange($to);
  // A list holds only items, so its text can become code only together with the list.
  const range = $from.blockRange($to, node => !!node.type.contentMatch.matchType(type));
  if (!nearest || !range) return false;
  if (range.depth < nearest.depth && (state.doc.textBetween(range.start, $from.pos) ||
      state.doc.textBetween($to.pos, range.end))) return false;
  const { parent, startIndex } = range;
  let endIndex = range.endIndex;
  // Leave empty paragraphs at the end in place, so there is somewhere to continue after the code.
  while (endIndex - startIndex > 1 && isEmptyParagraph(parent.child(endIndex - 1))) endIndex -= 1;
  if (!parent.canReplaceWith(startIndex, endIndex, type)) return false;

  const { schema } = state;
  const inline: Node[] = [];
  let blocks = 0;
  let convertible = true;
  let end = range.start;
  function addText(text: string, node?: Node) {
    inline.push(schema.text(text, node?.marks.filter(mark => type.allowsMarkType(mark.type))));
  }
  for (let index = startIndex; index < endIndex; index += 1) {
    const block = parent.child(index);
    end += block.nodeSize;
    const visit = (node: Node) => {
      if (node.type.spec.tableRole || node.attrs.suggestionBlock) convertible = false;
      if (!node.isTextblock) {
        if (node.isAtom) convertible = false;
        node.forEach(visit);
        return;
      }
      if (blocks > 0) addText("\n");
      blocks += 1;
      node.forEach((child) => {
        if (child.isText) addText(child.text ?? "", child);
        else if (child.type.name === "hardBreak") addText("\n", child);
        else convertible = false;
      });
    };
    visit(block);
  }
  if (!convertible || (blocks < 2 && range.endIndex === endIndex)) return false;
  if (dispatch) {
    const code = type.create(attrs, Fragment.from(inline));
    tr.replaceWith(range.start, end, code);
    tr.setSelection(TextSelection.create(tr.doc, range.start + 1, range.start + 1 + code.content.size)).scrollIntoView();
  }
  return true;
}

export const CODE_INDENT = "    ";

/** The selection within one code block, also when everything is selected and the block is all there is. */
function codeRange({ selection }: EditorState) {
  const { $from, $to } = selection instanceof AllSelection
    ? TextSelection.between(selection.$from, selection.$to) : selection;
  return $from.parent.type.spec.code && $from.sameParent($to) ? { $from, $to } : null;
}

/** The selected lines of the code block that holds the selection, with the size of the indent that each can lose. */
export function codeLines(state: EditorState): { from: number; indent: number; length: number }[] {
  const range = codeRange(state);
  if (!range) return [];
  const { $from, $to } = range;
  const text = $from.parent.textContent;
  const lines = [];
  let start = text.lastIndexOf("\n", $from.parentOffset - 1) + 1;
  if ($from.parentOffset === 0) start = 0;
  do {
    const indent = /^(?:\t| {1,4})?/.exec(text.slice(start))![0].length;
    lines.push({ from: $from.start() + start, indent, length: text.length });
    start = text.indexOf("\n", start) + 1;
  } while (start > 0 && start < $to.parentOffset);
  return lines;
}

/** Indents at the caret, or changes the indent of every selected line. */
export function indentCode(state: EditorState, outdent: boolean): Transaction {
  const { tr, selection } = state;
  if (selection.empty && !outdent) return tr.insertText(CODE_INDENT);
  for (const { from, indent } of codeLines(state).reverse()) {
    if (outdent) tr.delete(from, from + indent);
    else tr.insertText(CODE_INDENT, from);
  }
  return tr;
}

/** Tab indents code. Escape before Tab moves the focus out, so the keyboard is never trapped. */
export function codeBlockTabPlugin(indent: (view: EditorView, outdent: boolean) => void): Plugin {
  let leaving = false;
  return new Plugin({
    props: {
      handleDOMEvents: {
        keydown(view, event) {
          if (["Shift", "Control", "Alt", "Meta"].includes(event.key)) return false;
          const inCode = view.editable && !!codeRange(view.state);
          const leave = leaving;
          leaving = inCode && event.key === "Escape";
          if (!inCode || event.key !== "Tab" || event.ctrlKey || event.altKey || event.metaKey || view.composing) return false;
          if (leave) return true;
          event.preventDefault();
          indent(view, event.shiftKey);
          return true;
        },
        mousedown() {
          leaving = false;
          return false;
        },
      },
    },
  });
}

/** Turns each line of the selected code block into a paragraph. */
export function splitCodeBlock(state: EditorState, tr: Transaction, dispatch: Dispatch, type: NodeType): boolean {
  const { $from, $to } = state.selection;
  const code = $from.parent;
  const paragraph = state.schema.nodes.paragraph;
  if (code.type !== type || !$from.sameParent($to) || !paragraph || !code.textContent.includes("\n")) return false;
  const lines: Node[] = [];
  let start = 0;
  for (const line of code.textContent.split("\n")) {
    lines.push(paragraph.create(null, code.content.cut(start, start + line.length)));
    start += line.length + 1;
  }
  const depth = $from.depth - 1;
  if (!$from.node(depth).canReplaceWith($from.index(depth), $from.indexAfter(depth), paragraph)) return false;
  if (dispatch) {
    const from = $from.before();
    const line = code.textContent.slice(0, $from.parentOffset).split("\n").length - 1;
    tr.replaceWith(from, $from.after(), lines);
    // Each newline becomes two positions, the end of one paragraph and the start of the next.
    tr.setSelection(TextSelection.create(tr.doc, $from.pos + line)).scrollIntoView();
  }
  return true;
}

/** Moves the caret out of inline code at its end, so the next character is plain. */
export function leaveInlineCode(editor: Editor): boolean {
  const { selection, storedMarks, schema, doc, tr } = editor.state;
  const code = schema.marks.code;
  if (!code || !(selection instanceof TextSelection)) return false;
  const { $to, empty } = selection;
  const inCode = (node: Node | null) => !!node && !!code.isInSet(node.marks);
  if (!inCode($to.nodeBefore) || inCode($to.nodeAfter)) return false;
  if (empty && !code.isInSet(storedMarks ?? $to.marks())) return false;
  editor.view.dispatch(tr.setSelection(TextSelection.create(doc, $to.pos))
    .setStoredMarks(code.removeFromSet($to.marks())));
  return true;
}

/** Inserts text typed before the editor was ready. Each line becomes a paragraph. */
export function insertTypedText(editor: Editor, text: string) {
  const { state, view } = editor;
  const lines = text.split("\n");
  const paragraph = state.schema.nodes.paragraph;
  if (lines.length === 1 || !paragraph) {
    view.dispatch(state.tr.insertText(text).scrollIntoView());
    return;
  }
  const blocks = lines.map(line => paragraph.create(null, line ? state.schema.text(line) : null));
  view.dispatch(state.tr.replaceSelection(new Slice(Fragment.from(blocks), 1, 1)).scrollIntoView());
}
