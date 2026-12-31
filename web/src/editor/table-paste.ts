import { __pastedCells as pastedCells, CellSelection, handlePaste, isInTable, selectedRect, TableMap } from "@tiptap/pm/tables";
import { Fragment, type Node, Slice } from "prosemirror-model";
import type { Command, EditorState, Transaction } from "prosemirror-state";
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

/** Copied cells bring their own type and alignment. Gives them those of the place they took. */
function keepCellTypes(state: EditorState, tr: Transaction): Transaction {
  const { nodes } = state.schema;
  const { map, table, tableStart } = selectedRect(state);
  const pasted = tr.doc.nodeAt(tableStart - 1);
  if (!pasted) return tr;
  const next = TableMap.get(pasted);
  const { selection } = tr;
  const hasHeader = table.firstChild?.firstChild?.type === nodes["tableHeader"];
  const cellAt = (row: number, column: number) =>
    row < map.height && column < map.width ? table.nodeAt(map.map[row * map.width + column]!) : null;
  const seen = new Set<Node>();
  // Later cells first, so that the positions of the others stay valid.
  for (const pos of [...new Set(next.map)].sort((a, b) => b - a)) {
    const cell = pasted.nodeAt(pos)!;
    const { top, left } = next.findCell(pos);
    const target = cellAt(top, left);
    const type = target?.type ?? nodes[hasHeader && top === 0 ? "tableHeader" : "tableCell"]!;
    const align: unknown = (target ?? cellAt(0, left))?.attrs.align ?? null;
    // Added rows and columns repeat one empty cell, but the sync binding tells cells apart by object.
    const isRepeated = seen.has(cell);
    seen.add(cell);
    if (!isRepeated && type === cell.type && align === (cell.attrs.align ?? null)) continue;
    const content = isRepeated
      ? Fragment.fromJSON(state.schema, cell.content.toJSON())
      : cell.content;
    tr.replaceWith(tableStart + pos, tableStart + pos + cell.nodeSize,
      type.create({ ...cell.attrs, align }, content, cell.marks));
  }
  if (selection instanceof CellSelection) {
    tr.setSelection(CellSelection.create(tr.doc, selection.$anchorCell.pos, selection.$headCell.pos));
  }
  return tr;
}

/** A command that spreads copied cells over the table that holds the selection, or null for any other paste. */
export function tablePaste(view: EditorView, event: ClipboardEvent, slice: Slice): Command | null {
  const data = event.clipboardData;
  if (!data || data.files.length || isPlainPaste(view) || !isInTable(view.state) ||
      view.state.selection.$from.parent.type.spec.code) return null;
  const text = data.getData("text/plain");
  // Cells copied from a table arrive as rows, and a whole table as a table.
  const copied = slice.size > 0 && pastedCells(slice) !== null;
  if (!copied && (!text.includes("\t") || /<table\b/i.test(data.getData("text/html")))) return null;
  return (state, dispatch) => handlePaste({
    state, dispatch: (tr: Transaction) => dispatch?.(keepCellTypes(state, tr)),
  } as unknown as EditorView, event, copied ? slice : tableSlice(state, parseTsv(text)));
}
