import {
  CHILDREN_KEY, containerIdAt, type LoroSyncPluginState,
  getSuggestionBlock, loroSyncPluginKey,
  safeSetSelection, type WasmBlockConversion, type WasmNodeAttrs,
} from "loro-prosemirror";
import { type LoroDoc, LoroList, LoroMap, type ContainerID, type WasmSuggestOpResult } from "loro-prosemirror/wasm";
import { chainCommands, joinBackward, joinForward, liftEmptyBlock, splitBlock } from "@tiptap/pm/commands";
import { liftListItem, sinkListItem, splitListItem } from "@tiptap/pm/schema-list";
import { TableMap } from "@tiptap/pm/tables";
import type { Mapping } from "@tiptap/pm/transform";
import { Fragment, type Node, type ResolvedPos, Slice } from "prosemirror-model";
import { type Command, EditorState, NodeSelection, Selection, TextSelection, type Transaction } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import type { EditorInteractionMode } from "loro-prosemirror";
import type { WasmSuggestFormatMarkType, WasmSuggestFormatOp } from "../wasm/bridge";

import { authorSlotFromId } from "../utils/presentation";

export type SuggestRejection = "formatNeedsText" | "pendingBlock" | "listLevel" | "nothingToUndo" | "nothingToRedo";

export interface SuggestModeController {
  getMode: () => EditorInteractionMode;
  applyTextEdit: (
    containerId: ContainerID, start: number, end: number, text: string,
  ) => WasmSuggestOpResult | null;
  applyFormatEdit: (
    containerId: ContainerID, start: number, end: number, mark: WasmSuggestFormatMarkType,
    op: WasmSuggestFormatOp, attrs?: Record<string, unknown> | null, id?: string,
  ) => WasmSuggestOpResult | null;
  /** Tells the user why an edit cannot be suggested. */
  rejected: (reason: SuggestRejection) => void;
  applyBlockEdit: (operation: (actor: string, id: string, now: number) => WasmSuggestOpResult) => WasmSuggestOpResult | null;
}

export const suggestionSelector = "[data-suggestion-id]";

export function suggestionId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let time = BigInt(Date.now());
  for (let i = 5; i >= 0; i -= 1) {
    bytes[i] = Number(time & 255n);
    time >>= 8n;
  }
  bytes[6] = ((bytes[6] ?? 0) & 15) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 63) | 0x80;
  return `sug_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export function renderSuggestionBlock(
  value: unknown,
  resolveAuthorSlot: (authorId: string) => string = authorSlotFromId,
) {
  const marker = getSuggestionBlock(value);
  return marker ? {
    "data-suggestion-id": marker.id,
    "data-suggestion-block": marker.op,
    "data-author-id": marker.authorId,
    class: `sug-block ${resolveAuthorSlot(marker.authorId)}`,
  } : {};
}

export function suggestionRange(doc: Node, id: string) {
  let from = Infinity;
  let to = -Infinity;
  doc.descendants((node, pos) => {
    if (getSuggestionBlock(node.attrs.suggestionBlock)?.id === id ||
        node.marks.some((mark) => mark.type.name.startsWith("suggestion") && mark.attrs.id === id)) {
      from = Math.min(from, pos);
      to = Math.max(to, pos + node.nodeSize);
    }
  });
  return from < to ? { from, to } : null;
}

function blockList(sync: LoroSyncPluginState, $pos: ResolvedPos, depth: number) {
  const parent = $pos.node(depth);
  const id = containerIdAt(sync, $pos, depth);
  const map = id && sync.doc.getContainerById(id);
  const list = map instanceof LoroMap ? map.get(CHILDREN_KEY) : undefined;
  return list instanceof LoroList && list.length === parent.childCount ? list : null;
}

function pendingSource(node: Node) {
  const op = getSuggestionBlock(node.attrs.suggestionBlock)?.op;
  return op !== undefined && op !== "insert" && op !== "split";
}

/** Whether a block, or everything in it, is already proposed for deletion or replacement. */
function isGone(node: Node): boolean {
  if (pendingSource(node)) return true;
  if (node.isTextblock || node.isLeaf || !node.childCount) return false;
  for (let i = 0; i < node.childCount; i += 1) if (!isGone(node.child(i))) return false;
  return true;
}

function liveIndexes(parent: Node) {
  return Array.from({ length: parent.childCount }, (_, index) => index).filter((index) => !isGone(parent.child(index)));
}

/** The document that the author is proposing, without the blocks that it replaces. */
function projectLive(state: EditorState): { live: EditorState; mapping: Mapping } | null {
  const { doc, selection, storedMarks, tr } = state;
  if (isGone(doc)) return null;
  const gone: { from: number; to: number }[] = [];
  doc.descendants((node, pos) => {
    if (node.isInline) return false;
    if (!isGone(node)) return !node.isTextblock;
    gone.push({ from: pos, to: pos + node.nodeSize });
    return false;
  });
  for (const { from, to } of gone.reverse()) tr.delete(from, to);
  if (gone.length) {
    const from = tr.mapping.map(selection.from, 1);
    const to = Math.max(from, tr.mapping.map(selection.to, -1));
    tr.setSelection(selection instanceof NodeSelection && to > from
      ? NodeSelection.create(tr.doc, from)
      : TextSelection.between(tr.doc.resolve(from), tr.doc.resolve(to)));
  }
  return { live: EditorState.create({ doc: tr.doc, selection: tr.selection, storedMarks }), mapping: tr.mapping };
}

/** Text the author already proposed to delete is left out of a replacement block. */
function struckBefore(node: Node, offset: number) {
  let size = 0;
  node.descendants((child, pos) => {
    if (child.isText && pos + 1 < offset && child.marks.some((mark) => mark.type.name === "suggestionDelete")) {
      size += Math.min(child.nodeSize, offset - pos - 1);
    }
  });
  return size;
}

function childPos(parent: Node, start: number, index: number) {
  let pos = start;
  for (let i = 0; i < index; i += 1) pos += parent.child(i).nodeSize;
  return pos;
}

/**
 * Whether the parts of a changed table node can be proposed on their own. The old and the new parts stand side by
 * side until the review, so a row must not hold two versions of several cells, nor a table rows of different widths.
 */
function keepsTableShape(from: Node, to: Node): boolean {
  if (from.type.spec.tableRole === "table") return TableMap.get(from).width === TableMap.get(to).width;
  if (from.type.spec.tableRole !== "row") return true;
  if (from.childCount !== to.childCount) return false;
  let changed = 0;
  for (let i = 0; i < from.childCount; i += 1) {
    if (from.child(i).eq(to.child(i))) continue;
    changed += 1;
    if (!from.child(i).sameMarkup(to.child(i))) return false;
  }
  return changed === 1;
}

/** Proposes the blocks that a transaction on the live document changed. */
function suggestChange(
  view: EditorView, controller: SuggestModeController, live: EditorState, tr: Transaction, isFormatting = false,
): boolean {
  const sync = loroSyncPluginKey.getState(view.state);
  if (!sync || !tr.docChanged) return true;
  let real: Node = view.state.doc;
  let before = live.doc;
  let after = tr.doc;
  let realStart = 0;
  let afterStart = 0;
  let depth = 0;
  let start = 0;
  let tail = 0;
  // Find the innermost block list that holds the whole change.
  for (;;) {
    start = tail = 0;
    const shared = Math.min(before.childCount, after.childCount);
    while (start < shared && before.child(start).eq(after.child(start))) start += 1;
    while (tail < shared - start &&
        before.child(before.childCount - 1 - tail).eq(after.child(after.childCount - 1 - tail))) tail += 1;
    if (before.childCount - tail !== start + 1 || after.childCount - tail !== start + 1) break;
    const from = before.child(start);
    const to = after.child(start);
    if (from.isTextblock || from.isLeaf || !from.sameMarkup(to) || !keepsTableShape(from, to)) break;
    const index = liveIndexes(real)[start];
    if (index === undefined) return true;
    realStart = childPos(real, realStart, index) + 1;
    afterStart = childPos(after, afterStart, start) + 1;
    real = real.child(index);
    before = from;
    after = to;
    depth += 1;
  }
  const beforeEnd = before.childCount - tail;
  const afterEnd = after.childCount - tail;
  if (start === beforeEnd && start === afterEnd) return true;
  const list = blockList(sync, view.state.doc.resolve(realStart), depth);
  if (!list) return true;

  const indexes = liveIndexes(real);
  const first = start < beforeEnd ? indexes[start]! : start > 0 ? indexes[start - 1]! + 1 : 0;
  const last = start < beforeEnd ? indexes[beforeEnd - 1]! + 1 : first;
  const blocks = Array.from({ length: afterEnd - start }, (_, index) => after.child(start + index));
  const result = controller.applyBlockEdit((actor, id, now) =>
    replaceBlocks(sync.doc, list, first, last, blocks, actor, id, now, isFormatting));
  if (!result) return true;

  const next = view.state.doc;
  const parent = next.resolve(realStart).parent;
  const added = parent.childCount - real.childCount;
  const place = (pos: number) => {
    const $pos = tr.doc.resolve(pos);
    if ($pos.depth < depth) return realStart;
    const index = $pos.index(depth);
    const child = after.maybeChild(index);
    let offset = pos - childPos(after, afterStart, index);
    let target: number | undefined;
    if (index < start) target = indexes[index];
    else if (index < afterEnd) {
      target = (result.blockIndex ?? first) + index - start;
      if (child) offset -= struckBefore(child, offset);
    } else {
      const old = indexes[beforeEnd + index - afterEnd];
      target = old === undefined ? undefined : old + added;
    }
    if (target === undefined || target > parent.childCount) return next.content.size;
    return Math.min(next.content.size, childPos(parent, realStart, target) + offset);
  };
  const { anchor, head } = tr.selection;
  view.dispatch(view.state.tr.setSelection(
    TextSelection.between(next.resolve(place(anchor)), next.resolve(place(head)))).scrollIntoView());
  return true;
}

/** Runs an editing command on the live document and proposes its result. Returns false when it does not apply. */
export function suggestCommand(view: EditorView, controller: SuggestModeController, command: Command): boolean {
  const { $from, empty } = view.state.selection;
  const live = projectLive(view.state)?.live;
  // A caret in a block proposed for deletion has no place in the live document.
  if (!live || (empty && Array.from({ length: $from.depth }, (_, i) => $from.node(i + 1)).some(isGone))) {
    controller.rejected("pendingBlock");
    return true;
  }
  let change: Transaction | undefined;
  if (!command(live, (tr) => { change = tr; }) || !change) return false;
  return suggestChange(view, controller, live, change);
}

/** Proposes the other state for a task, and keeps the focus on the checkbox that shows it. */
export function suggestTaskToggle(view: EditorView, controller: SuggestModeController, pos: number): void {
  const { doc } = view.state;
  const task = doc.nodeAt(pos);
  const projected = projectLive(view.state);
  const target = projected?.mapping.mapResult(pos);
  if (!task || !projected || !target || target.deletedAfter) return controller.rejected("pendingBlock");
  const { live } = projected;
  const tr = live.tr.setNodeMarkup(target.pos, undefined, { ...task.attrs, checked: !task.attrs.checked });
  suggestChange(view, controller, live, tr.setSelection(Selection.near(tr.doc.resolve(target.pos + 1))), true);
  if (view.state.doc === doc) return;
  const { $from } = view.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if ($from.node(depth).type !== task.type) continue;
    const item = view.nodeDOM($from.before(depth));
    if (item instanceof HTMLElement) item.querySelector<HTMLElement>("input")?.focus();
    return;
  }
}

function listItemType(view: EditorView) {
  const { $from } = view.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const { type } = $from.node(depth);
    if (type.name === "listItem" || type.name === "taskItem") return type;
  }
  return undefined;
}

/** Proposes a deeper or shallower level for the selected list items. */
export function suggestListLevel(view: EditorView, controller: SuggestModeController, outdent: boolean): boolean {
  const item = listItemType(view);
  if (!item) return false;
  if (!suggestCommand(view, controller, outdent ? liftListItem(item) : sinkListItem(item))) {
    controller.rejected("listLevel");
  }
  return true;
}

export function suggestSplit(view: EditorView, controller: SuggestModeController) {
  const { $from, empty } = view.state.selection;
  const item = listItemType(view);
  const inItem = $from.depth > 1 && $from.node($from.depth - 1).type === item;
  if (!empty || $from.parent.type.name !== "paragraph" || inItem || ($from.depth > 1 && !$from.parent.content.size)) {
    const attrs = item?.name === "taskItem" ? { checked: false } : undefined;
    suggestCommand(view, controller, chainCommands(
      ...(item ? [splitListItem(item, attrs)] : []), liftEmptyBlock, splitBlock,
    ));
    return true;
  }
  const sync = loroSyncPluginKey.getState(view.state);
  const id = sync && containerIdAt(sync, $from);
  if (!sync || !id) return true;
  const start = $from.start($from.depth - 1);
  const result = controller.applyBlockEdit((actor, sugId, now) =>
    sync.doc.suggestSplitParagraph(id, $from.parentOffset, actor, sugId, now),
  );
  if (result && result.blockIndex !== null) {
    const { parent } = view.state.doc.resolve(start);
    safeSetSelection(view, childPos(parent, start, result.blockIndex + 1) + 1);
    view.dispatch(view.state.tr.scrollIntoView());
  }
  return true;
}

export function suggestJoin(view: EditorView, controller: SuggestModeController, backward: boolean) {
  const { $from } = view.state.selection;
  const sync = loroSyncPluginKey.getState(view.state);
  if (!sync || $from.depth === 0) return true;
  if (isGone($from.parent)) {
    controller.rejected("pendingBlock");
    return true;
  }
  const depth = $from.depth - 1;
  const parent = $from.node(depth);
  const live = liveIndexes(parent);
  const index = live.indexOf($from.index(depth)) - Number(backward);
  const left = live[index];
  const right = live[index + 1];
  if (left === undefined || right === undefined ||
      ![left, right].every((child) => ["paragraph", "heading"].includes(parent.child(child).type.name))) {
    suggestCommand(view, controller, backward ? joinBackward : joinForward);
    return true;
  }
  const id = containerIdAt(sync, view.state.doc.resolve($from.posAtIndex(left, depth) + 1));
  if (!id) return true;
  const start = $from.start(depth);
  const { content } = parent.child(left);
  const offset = content.size - struckBefore(parent.child(left), content.size + 1);
  const result = controller.applyBlockEdit((actor, sugId, now) =>
    sync.doc.suggestJoinBlocks(id, actor, sugId, now),
  );
  if (result && result.blockIndex !== null) {
    safeSetSelection(view, childPos(view.state.doc.resolve(start).parent, start, result.blockIndex) + 1 + offset);
  }
  return true;
}

/** The text block that holds a position, counted from the start of a range of blocks. */
function textblockOffset(doc: Node, from: number, pos: number) {
  let count = 0;
  let offset = 0;
  doc.nodesBetween(from, pos, (node, start) => {
    if (start < from || !node.isTextblock || isGone(node)) return !isGone(node);
    count += 1;
    offset = pos - start - 1 - struckBefore(node, pos - start);
    return false;
  });
  return { count, offset };
}

export function suggestBlockStyle(
  view: EditorView,
  controller: SuggestModeController,
  type: WasmBlockConversion,
  attrs: WasmNodeAttrs,
) {
  const { $from, $to } = view.state.selection;
  const sync = loroSyncPluginKey.getState(view.state);
  const schema = view.state.schema;
  const item = type === "taskList" ? schema.nodes.taskItem
    : type === "bulletList" || type === "orderedList" ? schema.nodes.listItem : undefined;
  for (let depth = $from.depth; item && depth > 0; depth -= 1) {
    // The same list button takes the items out of the list, as it does in editing mode.
    if ($from.node(depth).type.name === type) {
      suggestCommand(view, controller, liftListItem(item));
      return;
    }
  }
  let depth = $from.sharedDepth($to.pos);
  if ($from.node(depth).isTextblock) depth -= 1;
  const parent = $from.node(depth);
  const list = sync && blockList(sync, $from, depth);
  if (!sync || !list) return;
  const start = $from.index(depth);
  const end = $to.indexAfter(depth);
  if (start >= end) return;
  const originals = Array.from({ length: end - start }, (_, index) => parent.child(start + index))
    .filter((node) => !isGone(node));
  if (!originals.length) return controller.rejected("pendingBlock");
  const parentStart = $from.start(depth);
  const caret = textblockOffset(view.state.doc, childPos(parent, parentStart, start), view.state.selection.head);
  let result: WasmSuggestOpResult | null;
  if (item && originals.some((node) => node.type.name !== "paragraph")) {
    const paragraph = schema.nodes.paragraph;
    const target = schema.nodes[type];
    if (!paragraph || !target) return;
    const listItems = originals.map((node) => item.create(null, node.type.name === "paragraph"
      ? node
      : node.type.name === "heading" ? paragraph.create(null, node.content) : [paragraph.create(), node]));
    result = controller.applyBlockEdit((actor, id, now) =>
      replaceBlocks(sync.doc, list, start, end, [target.create(attrs, listItems)], actor, id, now, true));
  } else {
    result = controller.applyBlockEdit((actor, id, now) =>
      sync.doc.suggestBlockAttr(list.id, start, end, type, attrs, actor, id, now));
  }
  if (!result || result.blockIndex === null || !caret.count) return;
  let count = 0;
  const { doc } = view.state;
  const from = childPos(doc.resolve(parentStart).parent, parentStart, result.blockIndex);
  doc.nodesBetween(from, doc.content.size, (node, pos) => {
    if (pos < from || !node.isTextblock) return count < caret.count;
    count += 1;
    if (count === caret.count) safeSetSelection(view, pos + 1 + Math.min(caret.offset, node.content.size));
    return false;
  });
}

function cleanClipboard(node: Node): Node {
  if (node.isText) return node.mark(node.marks.filter((mark) => !mark.type.name.startsWith("suggestion")));
  return node.type.create({ ...node.attrs, suggestionBlock: null },
    Fragment.from(Array.from({ length: node.childCount }, (_, index) => cleanClipboard(node.child(index)))),
    node.marks);
}

function replaceBlocks(
  doc: LoroDoc, list: LoroList, start: number, end: number, blocks: Node[],
  actor: string, id: string, now: number, isFormatting = false,
): WasmSuggestOpResult {
  // The author's own suggestions in these blocks become part of the new proposal.
  const content = blocks.map((node) => node.toJSON());
  if (start === end) return doc.suggestInsertBlocks(list.id, start, content, actor, id, now);
  if (!content.length) return doc.suggestDeleteMultiblock(list.id, start, end, actor, id, now);
  return doc.suggestReplaceBlocks(list.id, start, end, content, isFormatting, actor, id, now);
}

export function suggestRangeEdit(
  view: EditorView, controller: SuggestModeController, from: number, to: number, slice = Slice.empty,
): boolean {
  const projected = projectLive(view.state);
  if (!projected) {
    controller.rejected("pendingBlock");
    return true;
  }
  const { live, mapping } = projected;
  const clean = new Slice(Fragment.from(Array.from({ length: slice.content.childCount }, (_, index) =>
    cleanClipboard(slice.content.child(index)))), slice.openStart, slice.openEnd);
  const start = mapping.map(from, 1);
  const end = Math.max(start, mapping.map(to, -1));
  const tr = live.tr.replaceRange(start, end, clean);
  const caret = clean.size
    ? Selection.near(tr.doc.resolve(tr.mapping.map(end)), -1)
    : Selection.near(tr.doc.resolve(tr.mapping.map(start)));
  return suggestChange(view, controller, live, tr.setSelection(caret));
}
