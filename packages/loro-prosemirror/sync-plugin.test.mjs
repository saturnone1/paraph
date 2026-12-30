import { test } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Schema } from "prosemirror-model";
import { EditorState, NodeSelection } from "prosemirror-state";
import {
  absolutePositionToCursor, captureCommentAnchor, commentPluginKey, CommentHighlightPlugin,
  createNodeFromLoroObj, LoroDoc, LoroSyncPlugin, loroSyncPluginKey,
} from "./src/index.ts";
import { initSync, LoroList } from "./src/wasm/paraph-core/paraph_core.js";

initSync({ module: readFileSync(new URL("./src/wasm/paraph-core/paraph_core_bg.wasm", import.meta.url)) });
const schema = new Schema({
  nodes: {
    doc: { content: "paragraph+" },
    paragraph: { content: "(text | hardBreak)*" },
    hardBreak: { inline: true },
    text: {},
  },
  marks: { bold: {} },
});

function editor(paragraphs) {
  const doc = new LoroDoc();
  const state = EditorState.create({ schema, plugins: [LoroSyncPlugin({ doc }), CommentHighlightPlugin()] });
  return state.apply(state.tr.replaceWith(0, state.doc.content.size, paragraphs));
}

const paragraph = text => schema.node("paragraph", null, schema.text(text));

test("typing reads the same number of Loro list entries regardless of sibling count", () => {
  function reads(count) {
    const state = editor(Array.from({ length: count }, (_, i) => paragraph(`Block ${i}`)));
    const get = LoroList.prototype.get;
    let calls = 0;
    try {
      LoroList.prototype.get = function (index) {
        calls++;
        return get.call(this, index);
      };
      state.apply(state.tr.insertText("!", 3));
      return calls;
    } finally {
      LoroList.prototype.get = get;
    }
  }
  assert.equal(reads(100), reads(2));
});

test("text edits keep mounted ranges ordered and comments attached across structural changes", () => {
  let state = editor([
    paragraph("first"),
    schema.node("paragraph", null, [schema.text("ab"), schema.node("hardBreak"), schema.text("cd")]),
    paragraph("last"),
  ]);
  const end = state.doc.content.size - 1;
  const anchor = captureCommentAnchor(state, { from: end - 4, to: end });
  assert(anchor);
  state = state.apply(state.tr.setMeta(commentPluginKey, { spans: [{ id: "last", anchor }], activeId: null }));

  function apply(tr) {
    state = state.apply(tr);
    const sync = loroSyncPluginKey.getState(state);
    const root = sync.doc.getMap("doc");
    assert.equal(sync.mapping.get(root.id), state.doc);
    assert(state.doc.eq(createNodeFromLoroObj(schema, root, new Map())));
    sync.doc.validateSchema();
    const ranges = [];
    state.doc.descendants((node, pos) => {
      if (node.isTextblock && !node.content.size) ranges.push([pos + 1, pos + 1, ""]);
      if (node.isText) ranges.push([pos, pos + node.nodeSize, node.text]);
    });
    assert.deepEqual(Array.from(sync.textblocks.values(), p => [p.from, p.to, p.text.toString()]), ranges);
    const to = state.doc.content.size - 1;
    assert.deepEqual(commentPluginKey.getState(state).ranges.get("last"), { kind: "range", from: to - 4, to });
  }

  apply(state.tr.insertText("🌱", 9));
  apply(state.tr.insertText("XY", 9, 11));
  apply(state.tr.delete(8, 12)); // Remove the text before the inline break.
  apply(state.tr.delete(1, 6)); // Leave an empty textblock.
  apply(state.tr.insertText("one", 1).insertText("two", 4));
  apply(state.tr.split(4));
  apply(state.tr.insertText("!", 7));
  apply(state.tr.join(5));
  apply(state.tr.addMark(1, 8, schema.mark("bold")));
  apply(state.tr.insertText("x", 2));
});

test("local typing and remote updates keep both editors' text positions in sync", async () => {
  const seed = editor([paragraph("first"), paragraph("second"), paragraph("third")]);
  const snapshot = loroSyncPluginKey.getState(seed).doc.exportSnapshot();
  function peer() {
    const doc = new LoroDoc();
    doc.import(snapshot);
    const plugin = LoroSyncPlugin({ doc });
    const view = {
      state: EditorState.create({ schema, plugins: [plugin] }),
      dispatch(tr) { this.state = this.state.apply(tr); },
    };
    const lifecycle = plugin.spec.view(view);
    return { doc, view, lifecycle };
  }
  const a = peer();
  const b = peer();
  try {
    // Sync subscriptions are mounted on the next tick.
    await new Promise(resolve => setTimeout(resolve, 0));
    for (const [writer, reader, pos] of [[a, b, 2], [b, a, 10], [a, b, 18]]) {
      const version = reader.doc.oplogVersion();
      writer.view.dispatch(writer.view.state.tr.insertText("!", pos));
      reader.doc.import(writer.doc.exportUpdates(version));
      version.free();
      assert(writer.view.state.doc.eq(reader.view.state.doc));
      const ranges = ({ view }) => Array.from(loroSyncPluginKey.getState(view.state).textblocks,
        ([id, { from, to }]) => [id, from, to]);
      assert.equal(ranges(writer).length, 3);
      assert.deepEqual(ranges(writer), ranges(reader));
    }
  } finally {
    a.lifecycle.destroy();
    b.lifecycle.destroy();
  }
});

test("typing in a table whose rows share one empty cell changes only that cell", () => {
  const tableSchema = new Schema({
    nodes: {
      doc: { content: "(paragraph | table)+" },
      paragraph: { content: "text*" },
      table: { content: "row+" },
      row: { content: "cell+" },
      cell: { content: "paragraph+" },
      text: {},
    },
  });
  const { paragraph: p, cell, row, table } = tableSchema.nodes;
  const doc = new LoroDoc();
  let state = EditorState.create({ schema: tableSchema, plugins: [LoroSyncPlugin({ doc })] });
  const empty = cell.create(null, p.create());
  const grid = table.create(null, [0, 1, 2].map(() => row.create(null, [empty, empty])));
  state = state.apply(state.tr.replaceWith(0, state.doc.content.size, grid));

  const starts = [];
  state.doc.descendants((node, pos) => { if (node.isTextblock) starts.push(pos + 1); });
  const ids = starts.map(pos => absolutePositionToCursor(
    state.doc, pos, doc, loroSyncPluginKey.getState(state).mapping).containerId());
  assert.equal(new Set(ids).size, 6, "each cell has its own text");
  assert.equal(loroSyncPluginKey.getState(state).textblocks.size, 6);

  const type = (pos, text) => {
    state = state.apply(state.tr.insertText(text, pos));
    const saved = createNodeFromLoroObj(tableSchema, doc.getMap("doc"), new Map());
    assert.equal(saved.toString(), state.doc.toString());
    assert.deepEqual(Array.from(loroSyncPluginKey.getState(state).textblocks.values(), t => t.text.toString()),
      starts.map((_, i) => state.doc.child(0).child(Math.floor(i / 2)).child(i % 2).textContent));
  };
  type(starts[2], "가");
  type(starts[2] + 1, "나다");
  type(starts[1], "x");
});

test("formatting several paragraphs under one id is one suggestion that rejects cleanly", () => {
  const actor = JSON.stringify({ actor_key: "user:a", display_name: "A", role: "edit" });
  const bold = schema.marks.bold.create();
  function suggest() {
    const state = editor([
      schema.node("paragraph", null, [schema.text("one "), schema.text("bold", [bold])]), paragraph("two"), paragraph("three"),
    ]);
    const sync = loroSyncPluginKey.getState(state);
    const before = sync.doc.exportPmJson(false);
    for (const block of [0, 1]) {
      const text = sync.doc.getMap("doc").get("children").get(block).get("children").get(0);
      sync.doc.suggestFormatEdit(text.id, 0, text.length, "bold", undefined, "add", actor, "sug_multi", 1);
    }
    return { doc: sync.doc, before };
  }
  const rejected = suggest();
  const open = rejected.doc.extractOpenSuggestions();
  assert.deepEqual(open.map(s => [s.id, s.kind, s.blockCount]), [["sug_multi", "format", 2]]);
  rejected.doc.rejectSuggestion("sug_multi");
  assert.deepEqual(JSON.parse(rejected.doc.exportPmJson(false)), JSON.parse(rejected.before));

  const accepted = suggest().doc;
  accepted.acceptSuggestion("sug_multi");
  assert.equal(accepted.extractOpenSuggestions().length, 0);
  assert.deepEqual(JSON.parse(accepted.exportPmJson(false)).content.map(p => p.content.map(n => [n.text, !!n.marks?.length])),
    [[["one bold", true]], [["two", true]], [["three", false]]]);
});

test("a remote edit keeps the selected inline node selected", async () => {
  let state = editor([paragraph("first"), schema.node("paragraph", null, [schema.text("a"), schema.node("hardBreak")])]);
  const sync = loroSyncPluginKey.getState(state);
  const remote = new LoroDoc();
  remote.import(sync.doc.exportSnapshot());
  remote.getMap("doc").get("children").get(0).get("children").get(0).insert(0, "XY");
  remote.commit();
  const view = {
    get state() { return state; }, isDestroyed: false,
    dispatch(tr) { state = state.apply(tr); },
  };
  const plugin = state.plugins.find(p => p.spec.key === loroSyncPluginKey);
  const mounted = plugin.spec.view(view);
  await new Promise(resolve => setTimeout(resolve, 5));
  const at = state.doc.content.size - 2;
  state = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, at)));
  loroSyncPluginKey.getState(state).doc.import(remote.exportSnapshot());
  assert.equal(state.doc.firstChild.textContent, "XYfirst");
  assert(state.selection instanceof NodeSelection);
  assert.equal(state.selection.from, at + 2);
  mounted.destroy();
});
