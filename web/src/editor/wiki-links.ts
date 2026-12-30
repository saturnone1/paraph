import { Extension } from "@tiptap/core";
import type { Node } from "prosemirror-model";
import { Plugin, PluginKey, type EditorState } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { listDocTitles, listDocs, type DocRecord } from "../api/client";
import { t } from "../i18n";

const key = new PluginKey<{ links: WikiLink[] }>("paraphWikiLinks");
type Candidate = Pick<DocRecord, "slug" | "title">;
/** `whole` is false when a mark splits the slug, which would repeat the title for each part. */
interface WikiLink { from: number; to: number; slug: string; whole: boolean }

function findLinks(doc: Node): WikiLink[] {
  const links: WikiLink[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    if (node.type.spec.code) return false;
    // Preserve ProseMirror offsets across formatting and suggestion marks.
    // Ineligible content interrupts a link without shifting later offsets.
    let text = "";
    node.forEach(child => {
      text += child.text && !child.marks.some(m => ["link", "code"].includes(m.type.name))
        ? child.text : "\0".repeat(child.nodeSize);
    });
    for (const match of text.matchAll(/\[\[([a-zA-Z0-9_-]{1,128})\]\]/g)) {
      const start = node.childAfter(match.index + 2);
      links.push({
        from: pos + 1 + match.index, to: pos + 1 + match.index + match[0].length, slug: match[1]!,
        whole: !!start.node && start.offset + start.node.nodeSize >= match.index + match[0].length - 2,
      });
    }
    return false;
  });
  return links;
}
export interface WikiMenu {
  items: Candidate[];
  index: number;
  left: number;
  top: number;
  choose: (item: Candidate) => void;
}

function trigger(state: EditorState) {
  const { empty, $from } = state.selection;
  if (!empty || !$from.parent.inlineContent || $from.parent.type.spec.code ||
    $from.marks().some(mark => mark.type.name === "code" || mark.type.name === "link")) return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, "\n", "\n");
  const match = /\[\[([^\[\]\n]{0,128})$/.exec(before);
  return match ? { from: $from.pos - match[0].length, query: match[1] ?? "" } : null;
}

interface Options {
  enabled: () => boolean;
  canList: () => boolean;
  navigate: (slug: string) => void;
  insert: (view: EditorView, from: number, to: number, text: string) => void;
  show: (menu: WikiMenu | null) => void;
  error: (error: unknown) => void;
}

export const WikiLinks = Extension.create<Options>({
  name: "wikiLinks",
  priority: 1200,
  addProseMirrorPlugins() {
    const options = this.options;
    const catalog: Candidate[] = [];
    const titles = new Map<string, string>();
    let loaded = false;
    let requested = false;
    let index = 0;
    let dismissed = "";
    let previous = "";
    let menu: WikiMenu | null = null;

    async function load(view: EditorView) {
      requested = true;
      try {
        let offset = 0;
        for (;;) {
          const page = await listDocs({ limit: 100, offset });
          if (view.isDestroyed) return;
          catalog.push(...page.items.map(({ slug, title }) => ({ slug, title })));
          for (const item of page.items) titles.set(item.slug, item.title);
          offset += page.items.length;
          if (!page.items.length || offset >= page.total) break;
        }
        loaded = true;
        if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(key, true));
      } catch (error) { if (!view.isDestroyed) options.error(error); }
    }
    const asked = new Set<string>();
    /** Someone without an account has no document list, so only the linked documents are looked up. */
    async function loadTitles(view: EditorView, links: WikiLink[]) {
      const slugs = [...new Set(links.map(link => link.slug))].filter(slug => !asked.has(slug)).slice(0, 50);
      if (!slugs.length) return;
      for (const slug of slugs) asked.add(slug);
      try {
        for (const item of await listDocTitles(slugs)) titles.set(item.slug, item.title);
        if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(key, true));
      } catch (error) { if (!view.isDestroyed) options.error(error); }
    }
    let drawn: { links: WikiLink[]; editing: boolean; open: number; set: DecorationSet } | undefined;
    /** Shows the title in place of the slug. The document keeps the slug, which returns while the caret is in it. */
    function decorate(state: EditorState) {
      const links = key.getState(state)?.links ?? [];
      const editing = options.enabled();
      const { from, to } = state.selection;
      const open = editing ? links.findIndex(link => from > link.from && to < link.to) : -1;
      if (drawn?.links === links && drawn.editing === editing && drawn.open === open) return drawn.set;
      const marks: Decoration[] = [];
      links.forEach((link, index) => {
        const known = titles.get(link.slug);
        // A reader cannot use the address of a document they may not open.
        const title = known ?? (editing && options.canList() ? undefined : t("wiki.linkedDocument"));
        const start = link.from + 2;
        const end = link.to - 2;
        const named = title !== undefined && link.whole && index !== open;
        if (named) {
          const label = { "data-title": title, title: known === undefined ? t("wiki.docUnavailable") : t("wiki.docTitle", { title, slug: link.slug }) };
          marks.push(
            Decoration.inline(link.from, start, { nodeName: "span", class: "wiki-bracket" }),
            // ProseMirror puts the first of two decorations on the same text inside the second.
            Decoration.inline(start, end, { nodeName: "span", class: "wiki-slug" }),
            Decoration.inline(start, end, editing
              ? { nodeName: "a", href: "/d/" + link.slug, class: "wiki-link wiki-title", ...label }
              : { nodeName: "span", class: "wiki-title", ...label }),
            Decoration.inline(end, link.to, { nodeName: "span", class: "wiki-bracket" }),
          );
        } else if (editing) {
          const broken = loaded && title === undefined;
          marks.push(Decoration.inline(link.from, link.to, {
            nodeName: "a", href: "/d/" + link.slug, class: "wiki-link" + (broken ? " broken" : ""),
            title: broken ? t("wiki.docUnavailable") : title ? t("wiki.docTitle", { title, slug: link.slug }) : link.slug,
          }));
        }
      });
      const set = DecorationSet.create(state.doc, marks);
      drawn = { links, editing, open, set };
      return set;
    }
    function display(view: EditorView, next: WikiMenu | null) {
      menu = next;
      const selected = menu?.items[menu.index];
      if (selected) {
        view.dom.setAttribute("aria-controls", "wiki-options");
        view.dom.setAttribute("aria-activedescendant", "wiki-option-" + selected.slug);
      } else if (view.dom.getAttribute("aria-controls") === "wiki-options") {
        view.dom.removeAttribute("aria-controls");
        view.dom.removeAttribute("aria-activedescendant");
      }
      options.show(menu);
    }
    function update(view: EditorView) {
      const active = options.enabled() && view.editable && view.hasFocus() ? trigger(view.state) : null;
      const signature = active ? active.from + ":" + active.query : "";
      if (signature !== previous) { index = 0; dismissed = ""; previous = signature; }
      menu = null;
      if (options.canList() && !requested && (active || key.getState(view.state)?.links.length)) void load(view);
      if (!options.canList()) void loadTitles(view, key.getState(view.state)?.links ?? []);
      if (active && signature !== dismissed) {
        const needle = active.query.toLowerCase();
        const items = catalog.filter(i => (i.slug.toLowerCase().includes(needle) || i.title.toLowerCase().includes(needle))).slice(0, 6);
        if (items.length) {
          const caret = view.coordsAtPos(view.state.selection.from);
          const height = items.length * 42 + 12;
          menu = { items, index, left: Math.max(8, Math.min(caret.left, innerWidth - 288)),
            top: caret.bottom + height < innerHeight ? caret.bottom + 4 : Math.max(8, caret.top - height),
            choose(item) {
              const current = trigger(view.state);
              if (!view.editable || !current || current.from !== active.from || current.query !== active.query) return;
              // Keep an already typed prefix, including its suggestion marks.
              const append = item.slug.startsWith(current.query);
              const end = view.state.selection.from;
              options.insert(view, append ? end : current.from + 2, end,
                (append ? item.slug.slice(current.query.length) : item.slug) + "]]");
              view.focus();
            } };
        }
      }
      display(view, menu);
    }
    return [new Plugin({
      key,
      state: {
        init: (_config, state) => ({ links: findLinks(state.doc) }),
        // A new object after loading makes the titles appear.
        apply: (tr, old) => tr.docChanged ? { links: findLinks(tr.doc) } : tr.getMeta(key) ? { links: [...old.links] } : old,
      },
      props: {
        decorations: decorate,
        handleClick(_view, _pos, event) {
          const link = event.target instanceof Element && event.target.closest("a.wiki-link");
          if (!link || event.ctrlKey || event.metaKey || event.shiftKey) return false;
          options.navigate(link.getAttribute("href")!.slice(3));
          return true;
        },
        handleKeyDown(view, event) {
          if (!menu || event.isComposing) return false;
          if (event.key === "Enter" || event.key === "Tab") {
            const item = menu.items[index];
            if (item) menu.choose(item);
          } else if (event.key === "Escape") dismissed = previous;
          else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            index = (index + (event.key === "ArrowDown" ? 1 : -1) + menu.items.length) % menu.items.length;
          } else return false;
          update(view);
          return true;
        },
        handleDOMEvents: { blur(view) { display(view, null); return false; } },
      },
      view(view) {
        const position = () => update(view);
        window.addEventListener("scroll", position, true);
        window.addEventListener("resize", position);
        return { update, destroy() {
          window.removeEventListener("scroll", position, true);
          window.removeEventListener("resize", position);
          options.show(null);
        } };
      },
    })];
  },
});
