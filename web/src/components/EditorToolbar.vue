<script setup lang="ts">
import { isSafeLinkHref } from "loro-prosemirror/wasm";
import type { EditorSelection } from "../editor/editor-comments";
import type { Editor } from "@tiptap/vue-3";
import {
  Bold,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Code,
  Eye,
  FileCode,
  Heading1,
  Heading2,
  Italic,
  ImagePlus,
  Link2,
  List,
  ListOrdered,
  MessageSquare,
  Pencil,
  PenLine,
  Redo2,
  Strikethrough,
  Table as TableIcon,
  Undo2,
} from "lucide-vue-next";
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from "reka-ui";
import { type EditorInteractionMode, redo, undo } from "loro-prosemirror";
import { computed, nextTick, ref, watch } from "vue";
import type { WasmBlockConversion, WasmNodeAttrs } from "loro-prosemirror";
import { t } from "../i18n";
import { normalizeLinkHref } from "../utils/links";
import { useSuggestionsStore } from "../stores/suggestions";
import { useDocSessionStore } from "../stores/session";

const props = defineProps<{
  editor: Editor | undefined;
  canAddComment: boolean;
  hasCommentSelection: boolean;
  selection: EditorSelection | null;
  mobile: boolean;
  suggestLink: (href: string | null) => boolean;
  markdown: boolean;
  canUploadImage: boolean;
}>();

const emit = defineEmits<{
  addComment: [];
  selectSurface: [markdown: boolean];
  addImage: [];
  selectMode: [mode: EditorInteractionMode];
  suggestBlock: [type: WasmBlockConversion, attrs: WasmNodeAttrs];
  suggestFormat: [markType: "bold" | "italic" | "strike" | "code"];
}>();

const session = useDocSessionStore();
const isApple = /Mac|iPhone|iPad/.test(navigator.platform);
const undoShortcut = isApple ? "⌘Z" : "Ctrl+Z";
const redoShortcut = isApple ? "⇧⌘Z" : "Ctrl+Shift+Z";
const suggestions = useSuggestionsStore();
const marks = computed(() => [
  { name: "bold" as const, title: t("toolbar.bold"), icon: Bold, shortcut: "Control+B Meta+B" },
  { name: "italic" as const, title: t("toolbar.italic"), icon: Italic, shortcut: "Control+I Meta+I" },
  { name: "strike" as const, title: t("toolbar.strike"), icon: Strikethrough, shortcut: "Control+Shift+S Meta+Shift+S" },
  { name: "code" as const, title: t("toolbar.inlineCode"), icon: Code, shortcut: "Control+E Meta+E" },
]);
const linkOpen = ref(false);
const selectionLink = ref(false);
const linkField = ref<HTMLInputElement>();
const linkAddress = ref("");
const linkError = ref(false);
const editorTick = ref(0);
const toolsArea = ref<HTMLElement>();
const tools = ref<HTMLElement>();
const hasOverflow = ref(false);
const atEnd = ref(false);
const SCROLL_BUTTON_WIDTH = 45;

function toolEdges(row: HTMLElement) {
  const origin = row.getBoundingClientRect().left - row.scrollLeft;
  return Array.from(row.children, (child) => {
    const { left, right } = child.getBoundingClientRect();
    return { child, left: left - origin, right: right - origin };
  }).filter(edge => edge.right > edge.left);
}

/** Fits the row to whole tools from the given one, so that none is cut off at either end. */
function layoutTools(from?: number) {
  const row = tools.value;
  const area = toolsArea.value;
  if (!row || !area) return;
  const edges = toolEdges(row);
  const last = edges.at(-1);
  if (!last || last.right <= area.clientWidth + 1) {
    hasOverflow.value = atEnd.value = false;
    row.style.width = "";
    return;
  }
  const room = area.clientWidth - SCROLL_BUTTON_WIDTH;
  const lastVisible = (start: number) => {
    let end = start;
    while (edges[end + 1] && edges[end + 1]!.right - edges[start]!.left <= room) end += 1;
    return end;
  };
  let start = from ?? edges.findIndex(edge => (edge.left + edge.right) / 2 >= row.scrollLeft);
  start = Math.max(0, Math.min(edges.length - 1, start));
  const focused = edges.findIndex(edge => edge.child.contains(document.activeElement));
  if (from === undefined && focused >= 0) {
    start = Math.min(start, focused);
    while (lastVisible(start) < focused) start += 1;
  }
  // Fill the row at the end instead of leaving a gap.
  while (start > 0 && last.right - edges[start - 1]!.left <= room) start -= 1;
  const end = lastVisible(start);
  hasOverflow.value = true;
  atEnd.value = end === edges.length - 1;
  row.style.width = `${edges[end]!.right - edges[start]!.left}px`;
  row.scrollLeft = edges[start]!.left;
}

let settleTimer: ReturnType<typeof setTimeout> | undefined;
function settleTools() {
  clearTimeout(settleTimer);
  settleTimer = setTimeout(() => layoutTools(), 120);
}

function scrollTools() {
  const row = tools.value;
  if (!row) return;
  const visibleEnd = row.scrollLeft + row.clientWidth;
  layoutTools(atEnd.value ? 0 : toolEdges(row).findIndex(edge => edge.right > visibleEnd + 1));
}

watch([toolsArea, tools], ([area, row], _prev, onCleanup) => {
  if (!area || !row) return;
  const resized = new ResizeObserver(() => layoutTools());
  const observe = () => {
    resized.disconnect();
    resized.observe(area);
    for (const child of row.children) resized.observe(child);
  };
  // The table menu comes and goes, and labels change with the language.
  const changed = new MutationObserver(observe);
  changed.observe(row, { childList: true });
  observe();
  onCleanup(() => {
    clearTimeout(settleTimer);
    resized.disconnect();
    changed.disconnect();
  });
}, { flush: "post" });

watch(
  () => props.editor,
  (ed, _prev, onCleanup) => {
    if (!ed) {
      return;
    }
    const bump = (): void => {
      editorTick.value += 1;
    };
    ed.on("transaction", bump);
    onCleanup(() => {
      ed.off("transaction", bump);
    });
  },
  { immediate: true },
);

const isDocLocked = computed(
  () => session.docTrashed || session.accessRevoked || session.accessDenied || session.loadFailure !== null,
);

const isMutationDisabled = computed(
  () => !session.isHydrated || session.mode === "viewing" || isDocLocked.value,
);

const isBlockMutationDisabled = computed(
  () => isMutationDisabled.value || session.mode === "suggesting",
);

const isInlineFormatDisabled = computed(() => {
  void editorTick.value;
  return (
    isMutationDisabled.value ||
    (session.mode === "suggesting" &&
      Boolean(props.editor?.isActive("codeBlock")))
  );
});

function handleInlineFormat(
  markType: "bold" | "italic" | "strike" | "code",
): void {
  if (isInlineFormatDisabled.value) {
    return;
  }
  if (session.mode === "suggesting") {
    emit("suggestFormat", markType);
    return;
  }
  if (markType === "bold") {
    props.editor?.chain().focus().toggleBold().run();
  } else if (markType === "italic") {
    props.editor?.chain().focus().toggleItalic().run();
  } else if (markType === "strike") {
    props.editor?.chain().focus().toggleStrike().run();
  } else {
    props.editor?.chain().focus().toggleCode().run();
  }
}

function runUndo(): void {
  if (isMutationDisabled.value) {
    return;
  }
  const view = props.editor?.view;
  if (!view) {
    return;
  }
  if (!suggestions.toggleDecision()) undo(view.state, view.dispatch, view);
}

function runRedo(): void {
  if (isMutationDisabled.value) {
    return;
  }
  const view = props.editor?.view;
  if (!view) {
    return;
  }
  if (!suggestions.toggleDecision(true)) redo(view.state, view.dispatch, view);
}

function insertDefaultTable(): void {
  if (isBlockMutationDisabled.value) {
    return;
  }
  props.editor
    ?.chain()
    .focus()
    .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
    .run();
}

const inTable = computed(() => {
  void editorTick.value;
  return !isBlockMutationDisabled.value && Boolean(props.editor?.isActive("table"));
});
const tableMenuOpen = ref(false);
watch(inTable, active => { if (!active) tableMenuOpen.value = false; });
const tableActions = [
  { command: "addRowBefore", label: "toolbar.addRowBefore" },
  { command: "addRowAfter", label: "toolbar.addRowAfter" },
  { command: "addColumnBefore", label: "toolbar.addColumnBefore" },
  { command: "addColumnAfter", label: "toolbar.addColumnAfter" },
  { command: "deleteRow", label: "toolbar.deleteRow" },
  { command: "deleteColumn", label: "toolbar.deleteColumn" },
  { command: "deleteTable", label: "toolbar.deleteTable" },
] as const;

function canEditTable(command: typeof tableActions[number]["command"]): boolean {
  void editorTick.value;
  return props.editor?.can()[command]() ?? false;
}

function editTable(command: typeof tableActions[number]["command"]): void {
  tableMenuOpen.value = false;
  if (inTable.value) props.editor?.chain().focus()[command]().run();
}

const showFormats = computed(() => !props.mobile && !isInlineFormatDisabled.value && !props.selection?.code);
const selectionLeft = computed(() => {
  const margin = selectionLink.value ? 184 : showFormats.value ? 128 : 54;
  return Math.max(margin, Math.min(window.innerWidth - margin, props.selection?.left ?? 0));
});
watch(showFormats, enabled => { if (!enabled) selectionLink.value = false; });
watch(() => props.selection, selection => { if (!selection) selectionLink.value = false; });

function openLinkEditor(open: boolean, floating = false): void {
  linkOpen.value = open && !floating;
  selectionLink.value = open && floating;
  if (!open) return;
  const href: unknown = props.editor?.getAttributes("link")["href"];
  linkAddress.value = typeof href === "string" ? href : "";
  linkError.value = false;
  if (floating) void nextTick(() => {
    linkField.value?.focus({ preventScroll: true });
    linkField.value?.select();
  });
}

function closeLink() {
  linkOpen.value = selectionLink.value = false;
  props.editor?.view.focus();
}

function applyLink(remove = false): void {
  const editor = props.editor;
  if (!editor?.isEditable || isInlineFormatDisabled.value) return;
  const typed = linkAddress.value.trim();
  // An existing relative destination stays as it is until the user changes it.
  const href = typed === editor.getAttributes("link")["href"] ? typed : normalizeLinkHref(typed) ?? "";
  if (!remove && (!href || !isSafeLinkHref(href) || !editor.can().setLink({ href }))) {
    linkError.value = true;
    return;
  }
  editor.commands.extendMarkRange("link");
  const applied = session.mode === "suggesting"
    ? props.suggestLink(remove ? null : href)
    : remove ? editor.commands.unsetLink() : editor.commands.setLink({ href });
  if (applied) closeLink();
  else linkError.value = true;
}

function applyBlockStyle(type: WasmBlockConversion, level?: 1 | 2, toggle = false) {
  const editor = props.editor;
  if (!editor || isMutationDisabled.value) return;
  const attrs: WasmNodeAttrs = level ? { level } : {};
  if (session.mode === "suggesting") {
    // A pressed heading button turns the heading back into a paragraph, as in editing mode.
    if (toggle && editor.isActive(type, attrs)) emit("suggestBlock", "paragraph", {});
    else emit("suggestBlock", type, attrs);
    return;
  }
  const chain = editor.chain().focus();
  switch (type) {
    case "heading":
      if (level) {
        if (toggle) chain.toggleHeading({ level }).run();
        else chain.setHeading({ level }).run();
      }
      break;
    case "blockquote": chain.toggleBlockquote().run(); break;
    case "bulletList": chain.toggleBulletList().run(); break;
    case "orderedList": chain.toggleOrderedList().run(); break;
    case "taskList": chain.toggleTaskList().run(); break;
    case "paragraph": chain.setParagraph().run(); break;
  }
}

function setBlockStyle(event: Event): void {
  const control = event.currentTarget;
  if (!(control instanceof HTMLSelectElement) || !props.editor || isMutationDisabled.value) return;
  switch (control.value) {
    case "h1": applyBlockStyle("heading", 1); break;
    case "h2": applyBlockStyle("heading", 2); break;
    case "blockquote": applyBlockStyle("blockquote"); break;
    case "code":
      if (!isBlockMutationDisabled.value) props.editor.chain().focus().setCodeBlock().run();
      break;
    default: applyBlockStyle("paragraph");
  }
}
</script>

<template>
  <div class="editor-toolbar" :class="{ 'source-toolbar': markdown }" role="toolbar" :aria-label="t('toolbar.formattingAria')">
    <div v-if="!markdown" ref="toolsArea" class="tool-group formatting-tools" :class="{ 'has-overflow': hasOverflow }">
    <div ref="tools" class="tool-group formatting-row" @scroll="settleTools">
      <button
        v-if="canAddComment"
        type="button"
        class="tool-btn mobile-add-comment"
        :aria-label="t('toolbar.addComment')"
        :disabled="!hasCommentSelection"
        @pointerdown.prevent
        @click="emit('addComment')"
      ><MessageSquare :size="17" /></button>
      <button
        type="button"
        class="tool-btn"
        :title="t('toolbar.undo', { shortcut: undoShortcut })"
        :aria-label="t('toolbar.undo', { shortcut: undoShortcut })"
        aria-keyshortcuts="Control+Z Meta+Z"
        data-testid="btn-undo"
        :disabled="isMutationDisabled || (!session.canUndo && suggestions.checkpoint?.redo !== false)"
        @mousedown.prevent
        @click="runUndo"
      >
        <Undo2 :size="13" />
      </button>
      <button
        type="button"
        class="tool-btn"
        :title="t('toolbar.redo', { shortcut: redoShortcut })"
        :aria-label="t('toolbar.redo', { shortcut: redoShortcut })"
        aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z"
        data-testid="btn-redo"
        :disabled="isMutationDisabled || (!session.canRedo && !suggestions.checkpoint?.redo)"
        @mousedown.prevent
        @click="runRedo"
      >
        <Redo2 :size="13" />
      </button>

      <div class="tool-divider" />

      <select
        class="tool-btn block-style"
        :aria-label="t('toolbar.blockStyle')"
        :value="editor?.isActive('heading', { level: 1 }) ? 'h1' : editor?.isActive('heading', { level: 2 }) ? 'h2' : editor?.isActive('codeBlock') ? 'code' : editor?.isActive('blockquote') ? 'blockquote' : 'paragraph'"
        :disabled="isMutationDisabled"
        @change="setBlockStyle"
      >
        <option value="paragraph">{{ t("toolbar.paragraph") }}</option>
        <option value="h1">{{ t("toolbar.heading1") }}</option>
        <option value="h2">{{ t("toolbar.heading2") }}</option>
        <option value="blockquote">{{ t("toolbar.blockquote") }}</option>
        <option :disabled="isBlockMutationDisabled" value="code">{{ t("toolbar.codeBlock") }}</option>
      </select>

      <div class="tool-divider" />

      <button
        v-for="mark in marks" :key="mark.name"
        type="button" class="tool-btn"
        :class="{ 'is-active': editor?.isActive(mark.name) }" :aria-pressed="editor?.isActive(mark.name) ?? false"
        :title="mark.title" :aria-label="mark.title" :aria-keyshortcuts="mark.shortcut"
        :data-testid="'btn-' + mark.name"
        :disabled="isInlineFormatDisabled"
        @mousedown.prevent
        @click="handleInlineFormat(mark.name)"
      ><component :is="mark.icon" :size="13" /></button>
      <button
        type="button"
        class="tool-btn"
        :aria-label="t('toolbar.insertImage')"
        :title="t('toolbar.insertImage')"
        :disabled="!canUploadImage"
        @mousedown.prevent
        @click="emit('addImage')"
      ><ImagePlus :size="15" /></button>
      <PopoverRoot :open="linkOpen" @update:open="openLinkEditor">
        <PopoverTrigger as-child>
          <button
            type="button"
            class="tool-btn"
            :class="{ 'is-active': editor?.isActive('link') }"
            :aria-pressed="editor?.isActive('link') ?? false"
            :title="t('toolbar.link')"
            :aria-label="t('toolbar.link')"
            :disabled="isInlineFormatDisabled || (!editor?.isActive('link') && (editor?.state.selection.empty ?? true))"
            @mousedown.prevent
          ><Link2 :size="15" /></button>
        </PopoverTrigger>
        <PopoverPortal>
          <PopoverContent class="toolbar-link-popover" :side-offset="6" align="start">
            <form class="toolbar-link-form" @submit.prevent="applyLink()">
              <input v-model="linkAddress" class="text-input" :aria-label="t('toolbar.linkAddress')" :placeholder="t('toolbar.linkAddress')" required />
              <button type="submit" class="btn btn-primary">{{ t("common.apply") }}</button>
              <button v-if="editor?.isActive('link')" type="button" class="btn btn-ghost" @click="applyLink(true)">{{ t("common.remove") }}</button>
            </form>
            <p v-if="linkError" class="comment-error" role="alert">{{ t("toolbar.invalidLink") }}</p>
          </PopoverContent>
        </PopoverPortal>
      </PopoverRoot>
      <button
        type="button"
        :class="['tool-btn', editor?.isActive('codeBlock') ? 'is-active' : '']"
        :aria-pressed="editor?.isActive('codeBlock') ?? false"
        :title="t('toolbar.codeBlock')"
        :aria-label="t('toolbar.codeBlock')"
        data-testid="btn-code-block"
        :disabled="isBlockMutationDisabled"
        @mousedown.prevent
        @click="editor?.chain().focus().toggleCodeBlock().run()"
      >
        <FileCode :size="13" />
      </button>

      <div class="tool-divider" />

      <button
        type="button"
        :class="['tool-btn', editor?.isActive('heading', { level: 1 }) ? 'is-active' : '']"
        :aria-pressed="editor?.isActive('heading', { level: 1 }) ?? false"
        :title="t('toolbar.heading1')"
        :aria-label="t('toolbar.heading1')"
        data-testid="btn-h1"
        :disabled="isMutationDisabled"
        @mousedown.prevent
        @click="applyBlockStyle('heading', 1, true)"
      >
        <Heading1 :size="13" />
      </button>
      <button
        type="button"
        :class="['tool-btn', editor?.isActive('heading', { level: 2 }) ? 'is-active' : '']"
        :aria-pressed="editor?.isActive('heading', { level: 2 }) ?? false"
        :title="t('toolbar.heading2')"
        :aria-label="t('toolbar.heading2')"
        data-testid="btn-h2"
        :disabled="isMutationDisabled"
        @mousedown.prevent
        @click="applyBlockStyle('heading', 2, true)"
      >
        <Heading2 :size="13" />
      </button>

      <button
        type="button"
        :class="['tool-btn', editor?.isActive('bulletList') ? 'is-active' : '']"
        :aria-pressed="editor?.isActive('bulletList') ?? false"
        :title="t('toolbar.bulletList')"
        :aria-label="t('toolbar.bulletList')"
        data-testid="btn-bullet-list"
        :disabled="isMutationDisabled"
        @mousedown.prevent
        @click="applyBlockStyle('bulletList')"
      >
        <List :size="13" />
      </button>
      <button
        type="button"
        :class="['tool-btn', editor?.isActive('orderedList') ? 'is-active' : '']"
        :aria-pressed="editor?.isActive('orderedList') ?? false"
        :title="t('toolbar.orderedList')"
        :aria-label="t('toolbar.orderedList')"
        data-testid="btn-ordered-list"
        :disabled="isMutationDisabled"
        @mousedown.prevent
        @click="applyBlockStyle('orderedList')"
      >
        <ListOrdered :size="13" />
      </button>
      <button
        type="button"
        :class="['tool-btn', editor?.isActive('taskList') ? 'is-active' : '']"
        :aria-pressed="editor?.isActive('taskList') ?? false"
        :title="t('toolbar.taskList')"
        :aria-label="t('toolbar.taskList')"
        data-testid="btn-task-list"
        :disabled="isMutationDisabled"
        @mousedown.prevent
        @click="applyBlockStyle('taskList')"
      >
        <CheckSquare :size="13" />
      </button>
      <button
        type="button"
        :class="['tool-btn', editor?.isActive('table') ? 'is-active' : '']"
        :title="t('toolbar.insertTable')"
        :aria-label="t('toolbar.insertTable')"
        data-testid="btn-table"
        :disabled="isBlockMutationDisabled"
        @mousedown.prevent
        @click="insertDefaultTable"
      >
        <TableIcon :size="13" />
      </button>
      <PopoverRoot v-if="inTable" v-model:open="tableMenuOpen">
        <PopoverTrigger as-child>
          <button type="button" class="tool-btn table-menu-trigger" data-testid="btn-table-menu" @mousedown.prevent>
            {{ t("toolbar.editTable") }}
          </button>
        </PopoverTrigger>
        <PopoverPortal>
          <PopoverContent class="table-menu" :side-offset="6" align="start" :aria-label="t('toolbar.editTable')" @close-auto-focus.prevent>
            <button v-for="action in tableActions" :key="action.command" type="button" class="btn btn-ghost btn-sm"
              :data-testid="`table-${action.command}`" :disabled="!canEditTable(action.command)" @click="editTable(action.command)">
              {{ t(action.label) }}
            </button>
          </PopoverContent>
        </PopoverPortal>
      </PopoverRoot>
    </div>
      <button
        class="tool-btn scroll-tools"
        type="button"
        :aria-label="atEnd ? t('toolbar.firstTools') : t('toolbar.moreTools')"
        @pointerdown.prevent
        @click="scrollTools"
      >
        <ChevronLeft v-if="atEnd" :size="18" />
        <ChevronRight v-else :size="18" />
      </button>
    </div>

    <div class="tool-group surface-tools">
      <div class="seg-group surface-toggle" role="group" :aria-label="t('toolbar.editorSurface')">
        <button
          v-for="surface in ([{ id: 'Rich', label: t('toolbar.rich') }, { id: 'Markdown', label: t('toolbar.markdown') }] as const)"
          :key="surface.id"
          type="button"
          class="seg-btn"
          :class="{ active: markdown === (surface.id === 'Markdown') }"
          :aria-pressed="markdown === (surface.id === 'Markdown')"
          :disabled="!session.isHydrated || isDocLocked"
          @click="emit('selectSurface', surface.id === 'Markdown')"
        >{{ surface.label }}</button>
      </div>
      <button
        v-if="session.mode === 'viewing' && suggestions.openSuggestions.length"
        type="button" class="btn btn-ghost btn-sm show-suggestions"
        :aria-pressed="suggestions.showInViewing"
        @click="suggestions.showInViewing = !suggestions.showInViewing"
      >{{ suggestions.showInViewing ? t("toolbar.hideSuggestions") : t("toolbar.showSuggestions", { count: suggestions.openSuggestions.length }) }}</button>
      <div class="seg-group" role="group" :aria-label="t('toolbar.interactionMode')">
        <button
          type="button"
          :class="['seg-btn', session.mode === 'editing' ? 'active' : '']"
          :aria-pressed="session.mode === 'editing'"
          :disabled="!session.canEditRole || isDocLocked"
          data-testid="mode-editing"
          @click="emit('selectMode', 'editing')"
        >
          <Pencil :size="13" />
          <span>{{ t("toolbar.editing") }}</span>
        </button>
        <button
          type="button"
          :class="['seg-btn', session.mode === 'suggesting' ? 'active' : '']"
          :aria-pressed="session.mode === 'suggesting'"
          :disabled="!session.canSuggestRole || isDocLocked"
          data-testid="mode-suggesting"
          @click="emit('selectMode', 'suggesting')"
        >
          <PenLine :size="13" />
          <span>{{ t("toolbar.suggesting") }}</span>
        </button>
        <button
          type="button"
          :class="['seg-btn', session.mode === 'viewing' ? 'active' : '']"
          :aria-pressed="session.mode === 'viewing'"
          :disabled="isDocLocked"
          data-testid="mode-viewing"
          @click="emit('selectMode', 'viewing')"
        >
          <Eye :size="13" />
          <span>{{ t("toolbar.viewing") }}</span>
        </button>
      </div>
    </div>
  </div>
  <div
    v-if="selection && !linkOpen"
    class="selection-toolbar" :class="{ 'comment-only': !showFormats, 'is-below': selection.below }"
    role="toolbar" :aria-label="t('toolbar.textSelection')"
    :style="{ left: selectionLeft + 'px', top: selection.top + 'px' }"
  >
    <template v-if="showFormats">
      <form v-if="selectionLink" class="toolbar-link-form" @submit.prevent="applyLink()" @keydown.esc.stop.prevent="closeLink">
        <input ref="linkField" v-model="linkAddress" class="text-input" :aria-label="t('toolbar.linkAddress')"
          :placeholder="t('toolbar.linkAddress')" required :aria-invalid="linkError" @input="linkError = false" @keydown.enter.prevent="applyLink()" />
        <button type="submit" class="btn btn-primary btn-sm">{{ t("common.apply") }}</button>
        <button v-if="editor?.isActive('link')" type="button" class="btn btn-ghost btn-sm" @click="applyLink(true)">{{ t("common.remove") }}</button>
        <span v-if="linkError" class="comment-error" role="alert">{{ t("toolbar.cannotApplyLink") }}</span>
      </form>
      <template v-else>
        <button v-for="mark in marks" :key="mark.name" type="button" class="tool-btn"
          :class="{ 'is-active': editor?.isActive(mark.name) }" :aria-pressed="editor?.isActive(mark.name)"
          :title="mark.title" :aria-label="mark.title" @mousedown.prevent @click="handleInlineFormat(mark.name)"
        ><component :is="mark.icon" :size="14" /></button>
        <button type="button" class="tool-btn" :title="t('toolbar.link')" :aria-label="t('toolbar.link')"
          :class="{ 'is-active': editor?.isActive('link') }" :aria-pressed="editor?.isActive('link') ?? false"
          @mousedown.prevent @click="openLinkEditor(true, true)"
        ><Link2 :size="15" /></button>
        <div class="tool-divider" />
      </template>
    </template>
    <button v-if="!selectionLink" type="button" class="tool-btn comment-selection-pill" data-testid="add-comment-selection"
      @pointerdown.prevent @click="emit('addComment')"
    ><MessageSquare :size="13" /> {{ t("toolbar.comment") }}</button>
  </div>
</template>
