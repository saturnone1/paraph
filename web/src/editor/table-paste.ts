import { CellSelection, handlePaste, isInTable, selectedRect } from "@tiptap/pm/tables";
import { Fragment, type Node, Slice } from "prosemirror-model";
import type { Command, EditorState } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { isPlainPaste } from "./markdown-paste";

/** Reads tab-separated text. A field in double quotes can hold tabs and line breaks, as spreadsheets write them. */
export function parseTsv(text: string): string[][] {
  const source = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  const rows: string[][] = [[]];
  let pos = 0;
  for (;;) {
    const quoted = /^"((?:[^"]|"")*)"(?=[\t\n]|$)/.exec(source.slice(pos));
    const field = quoted ? quoted[0] : /^[^\t\n]*/.exec(source.slice(pos))![0];
    rows.at(-1)!.push(quoted ? quoted[1]!.replaceAll('""', '"') : field);
    pos += field.length;
    if (pos >= source.length) return rows;
    if (source[pos] === "\n") rows.push([]);
    pos += 1;
  }
}

/** Builds rows of cells for the place they will take, so headers stay headers and columns keep their alignment. */
function tableSlice(state: EditorState, rows: string[][]): Slice {
  const { schema, selection } = state;
  const rect = selectedRect(state);
  const { map, table } = rect;
  const fill = selection instanceof CellSelection;
  // Selected cells are filled. A caret marks the first cell, and the table grows as needed.
  const height = fill ? rect.bottom - rect.top : rows.length;
  const width = fill ? rect.right - rect.left : Math.max(...rows.map((row) => row.length));
  const cellAt = (row: number, column: number) =>
    row < map.height && column < map.width ? table.nodeAt(map.map[row * map.width + column]!) : null;
  const header = table.firstChild?.firstChild?.type === schema.nodes["tableHeader"];
  const cell = (row: number, column: number): Node => {
    const target = cellAt(rect.top + row, rect.left + column);
    const type = target?.type ?? schema.nodes[header && rect.top + row === 0 ? "tableHeader" : "tableCell"]!;
    const like = target ?? cellAt(0, rect.left + column);
    const source = rows[row % rows.length]!;
    const text = source[fill ? column % source.length : column] ?? "";
    return type.create({ ...like?.attrs, colspan: 1, rowspan: 1, suggestionBlock: null }, text.split("\n").map((line) =>
      schema.nodes["paragraph"]!.create(null, line ? schema.text(line) : null)));
  };
  return new Slice(Fragment.from(table.type.create(null, Array.from({ length: height }, (_, row) =>
    schema.nodes["tableRow"]!.create(null, Array.from({ length: width }, (_, column) => cell(row, column)))))), 0, 0);
}

/** A command that spreads copied cells over the table that holds the selection, or null for any other paste. */
export function tablePaste(view: EditorView, event: ClipboardEvent, slice: Slice): Command | null {
  const data = event.clipboardData;
  if (!data || data.files.length || isPlainPaste(view) || !isInTable(view.state) ||
      view.state.selection.$from.parent.type.spec.code) return null;
  const text = data.getData("text/plain");
  const copied = slice.content.childCount === 1 && slice.content.firstChild?.type.spec.tableRole === "table";
  if (!copied && (!text.includes("\t") || /<table\b/i.test(data.getData("text/html")))) return null;
  return (state, dispatch) => handlePaste(
    { state, dispatch } as unknown as EditorView, event, copied ? slice : tableSlice(state, parseTsv(text)));
}
