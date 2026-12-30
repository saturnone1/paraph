<script setup lang="ts">
import { Bell, CalendarDays, CheckCheck, FileText, KeyRound, Languages, LayoutTemplate, Moon, Plus, Search, Shield, Sun } from "lucide-vue-next";
import { DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from "reka-ui";
import { computed, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { createDoc, listDocs, type DocRecord } from "../api/client";
import { t, toggleLocale } from "../i18n";
import { useAuthStore } from "../stores/auth";
import { useNotificationsStore } from "../stores/notifications";
import { paletteShortcut, usePaletteStore, type PaletteAction } from "../stores/palette";
import { useDocSessionStore } from "../stores/session";

const palette = usePaletteStore();
const auth = useAuthStore();
const inbox = useNotificationsStore();
const session = useDocSessionStore();
const router = useRouter();

const query = ref("");
const input = ref<HTMLInputElement>();
const docs = ref<DocRecord[]>([]);
const activeIndex = ref(0);
const searchError = ref("");
const loading = ref(false);
const actionError = ref("");
let pendingAction: PaletteAction["run"] | undefined;
let creating = false;

const resultsQuery = ref<string>();
const documentsCurrent = computed(() => resultsQuery.value === query.value.trim());

async function newDocument() {
  if (creating) return;
  creating = true;
  try {
    const doc = await createDoc({ title: t("common.untitled") });
    await router.push({ name: "document", params: { slug: doc.slug }, state: { focusEditor: true } });
  } finally {
    creating = false;
  }
}

const groups = computed(() => {
  const term = query.value.trim().toLocaleLowerCase();
  const matches = (action: PaletteAction) => action.label.toLocaleLowerCase().includes(term);
  const actions: PaletteAction[] = [
    ...palette.actions,
    {
      id: "theme",
      label: session.theme === "light" ? t("theme.toggleDark") : t("theme.toggleLight"),
      icon: session.theme === "light" ? Moon : Sun,
      run: session.toggleTheme,
    },
    {
      id: "language",
      label: t("language.switchCommand"),
      icon: Languages,
      run: toggleLocale,
    },
  ];
  if (palette.canSearch && !actions.some((action) => action.id === "new")) {
    actions.push({ id: "new", label: t("palette.newDocument"), icon: Plus, run: newDocument });
  }
  if (palette.canSearch && !actions.some((action) => action.id === "new-from-template")) {
    actions.push({
      id: "new-from-template", label: t("palette.newFromTemplate"), icon: LayoutTemplate,
      run: () => palette.showTemplates(session.docTeamId ?? undefined),
    });
  }
  if (palette.canSearch) {
    actions.push({
      id: "calendar", label: t("palette.openCalendar"), icon: CalendarDays,
      run: async () => { await router.push({ name: "calendar" }); },
    });
    actions.push({
      id: "notifications", label: t("palette.openNotifications"), icon: Bell,
      run: () => inbox.setOpen(true),
    });
    if (inbox.unreadCount > 0) {
      actions.push({
        id: "read-notifications", label: t("palette.markAllRead"), icon: CheckCheck,
        run: async () => { await inbox.markRead(); },
      });
    }
    if (!auth.demo) actions.push({ id: "api-tokens", label: t("palette.manageTokens"), icon: KeyRound, run: async () => {
      await router.push({ name: "api-tokens" });
    } });
  }
  if (auth.user?.isInstanceAdmin) {
    actions.push({ id: "admin", label: t("palette.openAdmin"), icon: Shield, run: async () => {
      await router.push({ name: "admin" });
    } });
  }
  return [
    { id: "headings", name: t("palette.jumpToHeading"), rows: actions.filter((action) => action.group && matches(action)) },
    {
      id: "documents",
      name: t("palette.documents"),
      rows: docs.value.filter((doc) => !doc.trashedAt).map((doc): PaletteAction => ({
        id: `doc-${doc.id}`,
        label: doc.title,
        icon: FileText,
        run: async () => { await router.push({ name: "document", params: { slug: doc.slug } }); },
      })),
    },
    { id: "actions", name: t("palette.actions"), rows: actions.filter((action) => !action.group && matches(action)) },
  ];
});
const rows = computed(() => groups.value.flatMap((group) =>
  group.id === "documents" && !documentsCurrent.value ? [] : group.rows));
const activeRow = computed(() => rows.value[activeIndex.value]);
const rowId = (id: string) => `palette-option-${id}`;

watch([() => palette.open, () => query.value.trim(), () => palette.canSearch], ([open, term, search], _, onCleanup) => {
  searchError.value = "";
  loading.value = open && search;
  if (!open || !search) {
    docs.value = [];
    resultsQuery.value = undefined;
    return;
  }
  let current = true;
  const timer = setTimeout(async () => {
    try {
      const page = await listDocs({ q: term || undefined, limit: 12 });
      if (current) {
        docs.value = page.items;
        resultsQuery.value = term;
      }
    } catch (err) {
      if (current) searchError.value = err instanceof Error ? err.message : t("palette.searchError");
    } finally {
      if (current) loading.value = false;
    }
  }, term ? 175 : 0);
  onCleanup(() => {
    current = false;
    clearTimeout(timer);
  });
}, { immediate: true });

watch(query, () => { activeIndex.value = 0; });
watch(rows, (next, previous) => {
  const id = previous[activeIndex.value]?.id;
  const index = next.findIndex((row) => row.id === id);
  activeIndex.value = index < 0 ? 0 : index;
});
watch(activeRow, (row) => {
  if (row) document.getElementById(rowId(row.id))?.scrollIntoView({ block: "nearest" });
}, { flush: "post" });

watch(() => palette.open, (open) => {
  if (open) {
    query.value = "";
    activeIndex.value = 0;
    actionError.value = "";
  }
});

function choose(row: PaletteAction) {
  pendingAction = row.run;
  palette.open = false;
}

function inputKeydown(event: KeyboardEvent) {
  if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey || !rows.value.length) return;
  const last = rows.value.length - 1;
  switch (event.key) {
    case "ArrowDown": activeIndex.value = activeIndex.value === last ? 0 : activeIndex.value + 1; break;
    case "ArrowUp": activeIndex.value = activeIndex.value === 0 ? last : activeIndex.value - 1; break;
    case "Home": activeIndex.value = 0; break;
    case "End": activeIndex.value = last; break;
    case "Enter": if (activeRow.value) choose(activeRow.value); break;
    default: return;
  }
  event.preventDefault();
}

async function closeFocus(event: Event) {
  event.preventDefault();
  palette.restoreFocus();
  const action = pendingAction;
  pendingAction = undefined;
  try {
    await action?.();
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : t("palette.runError");
  }
}

</script>

<template>
  <DialogRoot v-model:open="palette.open">
    <DialogPortal>
      <DialogOverlay class="palette-overlay" />
      <DialogContent class="palette-dialog"
        @open-auto-focus="(event) => { event.preventDefault(); input?.focus(); }"
        @close-auto-focus="closeFocus"
      >
        <DialogTitle class="sr-only">{{ t("palette.title") }}</DialogTitle>
        <DialogDescription class="sr-only">{{ t("palette.description") }}</DialogDescription>
        <div class="palette-search">
          <Search :size="18" aria-hidden="true" />
          <input
            ref="input"
            v-model="query"
            :aria-label="t('palette.searchAria')"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-results"
            :aria-activedescendant="activeRow && rowId(activeRow.id)"
            autocomplete="off"
            :placeholder="t('palette.searchPlaceholder')"
            @keydown="inputKeydown"
          />
          <kbd>{{ paletteShortcut }}</kbd>
        </div>
        <div id="palette-results" class="palette-results" role="listbox" :aria-label="t('palette.commandsAria')" :aria-busy="loading">
          <template v-for="group in groups" :key="group.id">
            <div v-if="group.rows.length" class="palette-group" role="group" :aria-label="group.name">
              <div class="palette-group-label" aria-hidden="true">{{ group.name }}</div>
              <button
                v-for="row in group.rows"
                :key="row.id"
                :id="rowId(row.id)"
                type="button"
                role="option"
                tabindex="-1"
                :disabled="group.id === 'documents' && !documentsCurrent"
                :aria-selected="activeRow?.id === row.id"
                @pointerdown.prevent
                @click="choose(row)"
              >
                <component :is="row.icon" :size="16" aria-hidden="true" />
                <span>{{ row.label }}</span>
                <small v-if="row.detail">{{ row.detail }}</small>
              </button>
            </div>
          </template>
        </div>
        <p v-if="searchError || (!loading && !rows.length)" class="palette-status" role="status">
          {{ searchError || t("palette.noMatches") }}
        </p>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
  <div v-if="actionError" class="suggestion-toast" role="alert">
    {{ actionError }}
    <button type="button" class="btn btn-sm" @click="actionError = ''">{{ t("common.dismiss") }}</button>
  </div>
</template>
