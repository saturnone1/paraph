import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";

const scrollableTables = new PluginKey<DecorationSet>("scrollableTables");

/** Makes a table that is wider than the page reachable by keyboard, so it can be scrolled without a pointer. */
export function scrollableTablePlugin(): Plugin {
  return new Plugin({
    key: scrollableTables,
    state: {
      init: () => DecorationSet.empty,
      apply: (tr, tables) => tr.getMeta(scrollableTables) as DecorationSet | undefined ?? tables.map(tr.mapping, tr.doc),
    },
    props: { decorations: (state) => scrollableTables.getState(state) },
    view(view) {
      let frame = 0;
      const measure = () => {
        frame = 0;
        const { doc, tr } = view.state;
        const wide: Decoration[] = [];
        doc.descendants((node, pos) => {
          if (node.type.spec.tableRole !== "table") return !node.isTextblock;
          const wrapper = view.nodeDOM(pos);
          if (wrapper instanceof HTMLElement && wrapper.scrollWidth > wrapper.clientWidth) {
            wide.push(Decoration.node(pos, pos + node.nodeSize, { tabindex: "0" }));
          }
          return false;
        });
        const known = scrollableTables.getState(view.state)?.find() ?? [];
        if (known.length === wide.length && wide.every(({ from, to }, index) =>
          known[index]!.from === from && known[index]!.to === to)) return;
        view.dispatch(tr.setMeta(scrollableTables, DecorationSet.create(doc, wide)).setMeta("addToHistory", false));
      };
      const schedule = () => { frame ||= requestAnimationFrame(measure); };
      const observer = new ResizeObserver(schedule);
      observer.observe(view.dom);
      return {
        update: (_view, previous) => { if (previous.doc !== view.state.doc) schedule(); },
        destroy: () => {
          observer.disconnect();
          cancelAnimationFrame(frame);
        },
      };
    },
  });
}
