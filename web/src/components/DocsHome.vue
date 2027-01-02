<script setup lang="ts">
import { isNativeMobile } from "../mobile/native";
import { formatRelativeTime, initialsFor, slotClass } from "../utils/presentation";
import {
  CalendarDays,
  ChevronRight, Folder as FolderIcon, FolderInput, FolderPlus,
  FileText,
  KeyRound,
  LogOut,
  Moon,
  Pencil,
  LayoutTemplate,
  Plus,
  RotateCcw,
  Search,
  Sun,
  Tag,
  Trash2,
  Upload,
  X,
} from "lucide-vue-next";
import {
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverAnchor,
} from "reka-ui";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import {
  ApiClientError,
  createDoc,
  type DocRecord,
  type DocStatusFilter,
  fetchHealth,
  type HealthInfo,
  importMarkdownRevision,
  listDocs, listFolders, takeEmbeddedHomeData, type DocListPage, type Folder,
  restoreDoc,
  trashDoc,
  updateDocMeta,
} from "../api/client";
import { locale, t } from "../i18n";
import { excerptText } from "../utils/doc-excerpt";
import { localizeMarkdownWarnings, localizeSystemName } from "../i18n/translate-server";
import { useAuthStore } from "../stores/auth";
import { useOpeningStore } from "../stores/opening";
import { usePaletteStore } from "../stores/palette";
import { useDocSessionStore } from "../stores/session";
import { useTeamsStore } from "../stores/teams";
import { useSuggestionsStore } from "../stores/suggestions";
import { preloadEditor } from "../utils/preload";
import { teamLabel } from "../utils/teams";
import CommandPaletteTrigger from "./CommandPaletteTrigger.vue";
import FolderDialog, { type FolderAction } from "./FolderDialog.vue";
import ListActions, { type ListAction } from "./ListActions.vue";
import NotificationsBell from "./NotificationsBell.vue";

const router = useRouter();
const auth = useAuthStore();
const session = useDocSessionStore();
const palette = usePaletteStore();
const teams = useTeamsStore();
const opening = useOpeningStore();
const space = ref("all");
const inTrash = computed(() => space.value === "trash");
const activeTeamId = computed(() => teams.mine.find(team => team.id === space.value)?.id);
const tabs = computed(() => [
  { id: "all", name: t("common.all") },
  { id: "personal", name: t("common.personal") },
  ...teams.mine.map(team => ({ id: team.id, name: teamLabel(team, teams.mine) })),
  { id: "trash", name: t("common.trash") },
]);

function selectSpace(id: string) {
  if (space.value === id) return;
  space.value = id;
  if (inTrash.value) {
    statusFilter.value = "all";
    selectedTag.value = "";
  }
  void loadDocs();
}

function navigateTabs(event: KeyboardEvent) {
  const buttons = (event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role="tab"]');
  const index = [...buttons].indexOf(event.target as HTMLButtonElement);
  const last = buttons.length - 1;
  const next = { ArrowLeft: index ? index - 1 : last, ArrowRight: index === last ? 0 : index + 1,
    Home: 0, End: last }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  buttons[next]?.focus();
  buttons[next]?.click();
}

const menuQuery = matchMedia("(max-width: 600px), (pointer: coarse)");
const compactActions = ref(menuQuery.matches);
function updateActions() {
  compactActions.value = menuQuery.matches;
}

const signingOut = ref<boolean>(false);

const PAGE_SIZE = 50;

const health = ref<HealthInfo | null>(null);
const docs = ref<DocRecord[]>([]);
const total = ref<number>(0);
const availableTags = ref<string[]>([]);
const loading = ref<boolean>(true);
const loadingMore = ref<boolean>(false);
const creating = ref<boolean>(false);
const importInput = ref<HTMLInputElement>();
const errorMessage = ref<string | null>(null);
const teamSpacesError = ref("");

const statusFilter = ref<DocStatusFilter>("all");
const selectedTag = ref<string>("");
const searchInput = ref<string>("");
const searchInputRef = ref<HTMLInputElement | null>(null);

const renamingDocId = ref<string | null>(null);
const renameDraft = ref<string>("");
const renameInputRef = ref<HTMLInputElement | null>(null);
let renameCancelled = false;
let renameSaving = false;

let actionTrigger: HTMLElement | null = null;
const openTagPopoverDocId = ref<string | null>(null);
const newTagDraft = ref<string>("");
const tagSaving = ref<boolean>(false);

let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let fetchSequence = 0;
let isMounted = true;

function canEditDoc(doc: DocRecord): boolean {
  if (auth.devOpenAccess) {
    return true;
  }
  return doc.effectiveRole === "edit" || doc.effectiveRole === "owner";
}

function canFile(doc: DocRecord) {
  if (!canEditDoc(doc)) return false;
  if (auth.devOpenAccess) return true;
  if (!auth.authenticated) return false;
  if (doc.folderId) return true;
  return doc.teamId ? auth.user?.isInstanceAdmin || teams.mine.some(t => t.id === doc.teamId)
    : doc.ownerId === auth.user?.id;
}

function canManageDoc(doc: DocRecord): boolean {
  if (auth.devOpenAccess) {
    return true;
  }
  return doc.effectiveRole === "owner";
}

const folders = ref<Folder[]>([]);
const collapsedFolders = ref(new Set<string>());
const collapsedResults = ref(new Set<string>());
watch([searchInput, statusFilter, selectedTag], () => collapsedResults.value.clear());
const folderError = ref("");
const folderAction = ref<FolderAction | null>(null);

function folderActions(folder: Folder): ListAction[] {
  return [
    { label: t("home.newSubfolder"), icon: FolderPlus, run: () => {
      folderAction.value = { kind: "New folder", parentId: folder.id, teamId: folder.teamId };
    } },
    { label: t("home.renameFolder"), icon: Pencil, run: () => { folderAction.value = { kind: "Rename folder", folder }; } },
    { label: t("home.moveFolder"), icon: FolderInput, run: () => { folderAction.value = { kind: "Move folder", folder }; } },
    { label: t("home.deleteFolder"), icon: Trash2, danger: true, run: () => { folderAction.value = { kind: "Delete folder", folder }; } },
  ];
}

function documentActions(doc: DocRecord): ListAction[] {
  const actions: ListAction[] = [];
  if (canFile(doc)) actions.push({
    label: t("home.moveToFolder"), icon: FolderInput, run: () => {
      folderAction.value = { kind: "Move to folder", docId: doc.id, folderId: doc.folderId, teamId: doc.teamId, ownerId: doc.ownerId };
    },
  });
  actions.push(
    { label: t("home.renameDoc"), icon: Pencil, testId: "btn-doc-rename", run: () => startRename(doc) },
    { label: t("home.editTags"), icon: Tag, testId: "btn-doc-tags", run: () => handleTagPopoverOpen(doc, true) },
  );
  if (canManageDoc(doc)) actions.push({
    label: t("home.moveToTrash"), icon: Trash2, testId: "btn-doc-trash", danger: true, run: () => handleTrashDoc(doc),
  });
  return actions;
}

type Row =
  | { kind: "folder"; folder: Folder; depth: number; count: number }
  | { kind: "doc"; doc: DocRecord; depth: number };

const filtering = computed(() => Boolean(searchInput.value.trim() || selectedTag.value || statusFilter.value !== "all"));
// Reveal matches without disturbing the user's collapsed folders when filters clear.
const collapsed = computed(() => filtering.value ? collapsedResults.value : collapsedFolders.value);
const groups = computed(() => {
  const visible = folders.value.filter(f => !inTrash.value &&
    (space.value === "all" || f.teamId === (activeTeamId.value ?? null)));
  const byId = new Map(visible.map(folder => [folder.id, folder]));
  const children = new Map<string, Folder[]>();
  const filed = new Map<string, DocRecord[]>();
  const counts = new Map<string, number>();
  for (const folder of visible) {
    if (!folder.parentId || !byId.has(folder.parentId)) continue;
    const siblings = children.get(folder.parentId) ?? [];
    siblings.push(folder);
    children.set(folder.parentId, siblings);
  }
  for (const doc of docs.value) {
    let folder = doc.folderId && byId.get(doc.folderId);
    if (!folder) continue;
    const siblings = filed.get(folder.id) ?? [];
    siblings.push(doc);
    filed.set(folder.id, siblings);
    while (folder) {
      counts.set(folder.id, (counts.get(folder.id) ?? 0) + 1);
      folder = folder.parentId && byId.get(folder.parentId);
    }
  }

  const scopes = new Set([...visible.map(f => f.teamId), ...docs.value.map(d => d.teamId)]);
  return [...scopes].map(teamId => {
    const rows: Row[] = [];
    const name = teamId ? teams.mine.find(t => t.id === teamId)?.name ??
      docs.value.find(d => d.teamId === teamId)?.teamName ?? t("common.team") : t("common.personal");
    function branch(folder: Folder, depth: number) {
      const count = counts.get(folder.id) ?? 0;
      if (filtering.value && !count) return;
      rows.push({ kind: "folder", folder, depth, count });
      if (collapsed.value.has(folder.id)) return;
      for (const doc of filed.get(folder.id) ?? []) rows.push({ kind: "doc", doc, depth: depth + 1 });
      for (const child of children.get(folder.id) ?? []) branch(child, depth + 1);
    }
    for (const doc of docs.value) {
      if (doc.teamId === teamId && (!doc.folderId || !byId.has(doc.folderId))) rows.push({ kind: "doc", doc, depth: 0 });
    }
    for (const folder of visible) {
      if (folder.teamId === teamId && (!folder.parentId || !byId.has(folder.parentId))) branch(folder, 0);
    }
    return { teamId, name, rows };
  }).filter(group => group.rows.length);
});

function toggleFolder(id: string) {
  if (!collapsed.value.delete(id)) collapsed.value.add(id);
}
async function refreshFolders() {
  folderError.value = "";
  try { folders.value = await listFolders(); }
  catch (err) { folderError.value = formatError(err); }
}
async function folderSaved() {
  folderAction.value = null;
  await nextTick();
  await keepFocus(() => Promise.all([refreshFolders(), loadDocs()]));
}

/** Refreshing the list can remove the focused row. Continue from the row that takes its place. */
async function keepFocus(refresh: () => Promise<unknown>, docId?: string): Promise<void> {
  const rows = () => [...document.querySelectorAll<HTMLElement>(".doc-list .folder-row, .doc-list .doc-row")];
  const active = document.activeElement;
  const index = rows().findIndex((row) => row.contains(active));
  await refresh();
  await nextTick();
  if (!isMounted || (document.activeElement && document.activeElement !== document.body)) return;
  if (active instanceof HTMLElement && active !== document.body && active.isConnected) return active.focus();
  const next = rows();
  const row = next.find((item) => docId && item.dataset.docId === docId) ?? next[Math.min(index, next.length - 1)];
  (row?.querySelector<HTMLElement>("button") ?? document.getElementById("main-content"))?.focus();
}

const statuses = computed<Record<Exclude<DocStatusFilter, "trash">, string>>(() => ({
  all: t("status.all"),
  draft: t("status.draft"),
  in_review: t("status.in_review"),
  approved: t("status.approved"),
  approved_outdated: t("status.approved_outdated"),
  changes_requested: t("status.changes_requested"),
}));

function reviewLabel(status: string) {
  const table = statuses.value;
  if (status === "all" || status === "draft" || !Object.hasOwn(table, status)) return "";
  return table[status as keyof typeof table];
}

const countLabel = computed(() =>
  total.value === 1 ? t("home.countOne") : t("home.countMany", { count: total.value }),
);

const hasActiveFilters = computed(() => filtering.value || space.value !== "all");

const showSignedInAccount = computed(
  () => !auth.devOpenAccess && auth.authenticated && auth.user !== null,
);

async function handleSignOut(): Promise<void> {
  if (signingOut.value) {
    return;
  }
  signingOut.value = true;
  errorMessage.value = null;
  try {
    await auth.signOut();
    await router.push({ name: "login" });
  } catch (err) {
    errorMessage.value = formatError(err);
  } finally {
    signingOut.value = false;
  }
}

function formatError(err: unknown): string {
  if (err instanceof ApiClientError) {
    return err.message;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return t("home.unexpectedError");
}

async function loadHealth(): Promise<void> {
  try {
    health.value = await fetchHealth();
  } catch (err) {
    errorMessage.value = formatError(err);
  }
}

function fetchPage(offset: number) {
  return listDocs({
    q: searchInput.value.trim() || undefined,
    status: inTrash.value ? "trash" : statusFilter.value,
    teamId: activeTeamId.value,
    scope: activeTeamId.value ? undefined : space.value === "personal" ? "personal" : "all",
    tag: selectedTag.value || undefined,
    limit: PAGE_SIZE,
    offset,
  });
}

async function loadDocs(initialPage?: DocListPage): Promise<void> {
  if (searchDebounceTimer !== null) {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = null;
  }
  const seq = ++fetchSequence;
  loading.value = true;
  loadingMore.value = false;
  try {
    const page = initialPage ?? await fetchPage(0);
    if (seq !== fetchSequence) {
      return;
    }
    docs.value = page.items;
    total.value = page.total;
    availableTags.value = page.availableTags;
    errorMessage.value = null;
  } catch (err) {
    if (seq !== fetchSequence) {
      return;
    }
    if (err instanceof ApiClientError && err.status === 401) {
      auth.invalidate();
      await router.replace({ name: "login", query: { next: "/" } });
      return;
    }
    errorMessage.value = formatError(err);
  } finally {
    if (seq === fetchSequence) {
      loading.value = false;
    }
  }
}

async function loadMoreDocs(): Promise<void> {
  if (loading.value || loadingMore.value || docs.value.length >= total.value) {
    return;
  }
  const seq = fetchSequence;
  loadingMore.value = true;
  try {
    const page = await fetchPage(docs.value.length);
    if (seq !== fetchSequence) {
      return;
    }
    const existingIds = new Set(docs.value.map((item) => item.id));
    const appended = page.items.filter((item) => !existingIds.has(item.id));
    docs.value = [...docs.value, ...appended];
    total.value = page.total;
    availableTags.value = page.availableTags;
    errorMessage.value = null;
  } catch (err) {
    if (seq !== fetchSequence) {
      return;
    }
    if (err instanceof ApiClientError && err.status === 401) {
      auth.invalidate();
      await router.replace({ name: "login", query: { next: "/" } });
      return;
    }
    errorMessage.value = formatError(err);
  } finally {
    if (seq === fetchSequence) {
      loadingMore.value = false;
    }
  }
}

function scheduleSearchFetch(): void {
  if (searchDebounceTimer !== null) {
    clearTimeout(searchDebounceTimer);
  }
  searchDebounceTimer = setTimeout(() => {
    searchDebounceTimer = null;
    void loadDocs();
  }, 180);
}

function clearSearch(): void {
  searchInput.value = "";
  void loadDocs();
}

function handleSearchEscape(): void {
  if (searchInput.value.length > 0) {
    clearSearch();
  }
  searchInputRef.value?.blur();
}

function clearAllFilters(): void {
  space.value = "all";
  searchInput.value = "";
  selectedTag.value = "";
  statusFilter.value = "all";
  void loadDocs();
  // The button that was pressed goes away. On a touch screen the search field would open the keyboard.
  const next = matchMedia("(pointer: coarse)").matches ? document.getElementById("main-content") : searchInputRef.value;
  next?.focus();
}

async function handleCreateDoc(): Promise<void> {
  if (creating.value) {
    return;
  }
  creating.value = true;
  errorMessage.value = null;
  try {
    const teamId = activeTeamId.value;
    await opening.open(async () => (await createDoc({ title: t("common.untitled"), teamId })).slug);
  } catch (err) {
    errorMessage.value = formatError(err);
  } finally {
    creating.value = false;
  }
}

const unregisterPalette = palette.registerActions(() => [
  { id: "new", label: t("palette.newDocument"), icon: Plus, leavesPage: true, run: handleCreateDoc },
  { id: "new-from-template", label: t("palette.newFromTemplate"), icon: LayoutTemplate,
    run: () => palette.showTemplates(activeTeamId.value) },
]);

async function handleImportDoc(event: Event): Promise<void> {
  if (!(event.target instanceof HTMLInputElement)) return;
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file || creating.value) return;
  const teamId = activeTeamId.value;
  creating.value = true;
  errorMessage.value = null;
  try {
    if (!/\.(md|markdown)$/i.test(file.name)) throw new Error(t("home.chooseMarkdownFile"));
    if (file.size > 2 * 1024 * 1024) throw new Error(t("home.markdownTooLarge"));
    const markdown = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    const heading = markdown.match(/^#[ \t]+(.+)$/m)?.[1]?.replace(/[ \t]+#+[ \t]*$/, "").trim();
    const filename = file.name.replace(/\.(md|markdown)$/i, "").trim();
    const title = Array.from(heading || filename || t("common.untitled")).slice(0, 200).join("");
    if (!isMounted) return;
    const created = await createDoc({ title, teamId });
    let warnings: string[];
    try {
      ({ warnings } = await importMarkdownRevision(created.id, markdown, "edit"));
    } catch (error) {
      let message = t("home.importFailed", { name: file.name, reason: formatError(error) });
      try {
        await trashDoc(created.id);
      } catch (cleanupError) {
        if (isMounted) await loadDocs();
        message += t("home.trashCleanupFailed", { title: created.title, reason: formatError(cleanupError) });
      }
      throw new Error(message);
    }
    if (isMounted) {
      await opening.open(async () => created.slug);
      if (warnings.length) useSuggestionsStore().notify(localizeMarkdownWarnings(warnings).join(" "));
    }
  } catch (error) {
    if (isMounted) errorMessage.value = formatError(error);
  } finally {
    creating.value = false;
  }
}

function handleRowClick(doc: DocRecord): void {
  if (doc.trashedAt !== null) {
    return;
  }
  if (renamingDocId.value === doc.id || openTagPopoverDocId.value === doc.id) {
    return;
  }
  void router.push({ name: "document", params: { slug: doc.slug } });
}

function setRenameInputEl(el: unknown): void {
  if (el instanceof HTMLInputElement) {
    renameInputRef.value = el;
  }
}

async function startRename(doc: DocRecord): Promise<void> {
  if (!canEditDoc(doc)) {
    return;
  }
  openTagPopoverDocId.value = null;
  actionTrigger = document.activeElement as HTMLElement;
  renamingDocId.value = doc.id;
  renameDraft.value = doc.title;
  renameCancelled = false;
  renameSaving = false;
  await nextTick();
  if (!isMounted) {
    return;
  }
  renameInputRef.value?.focus();
  renameInputRef.value?.select();
}

function cancelRename(): void {
  renameCancelled = true;
  actionTrigger?.focus();
  renamingDocId.value = null;
  renameDraft.value = "";
}

let renamePointerDown = false;
let pendingRenameBlurDoc: DocRecord | null = null;
let renameBlurTimer: ReturnType<typeof setTimeout> | null = null;

function clearRenameBlurDeferral(): void {
  pendingRenameBlurDoc = null;
  if (renameBlurTimer !== null) {
    clearTimeout(renameBlurTimer);
    renameBlurTimer = null;
  }
}

function onRenamePointerDown(): void {
  renamePointerDown = true;
}

function onRenamePointerUp(): void {
  renamePointerDown = false;
  const doc = pendingRenameBlurDoc;
  if (!doc) {
    return;
  }
  if (renameBlurTimer !== null) {
    clearTimeout(renameBlurTimer);
  }
  renameBlurTimer = setTimeout(() => {
    renameBlurTimer = null;
    if (pendingRenameBlurDoc === doc) {
      pendingRenameBlurDoc = null;
      void commitRename(doc);
    }
  }, 0);
}

watch(renamingDocId, (id, _prev, onCleanup) => {
  if (!id) {
    clearRenameBlurDeferral();
    renamePointerDown = false;
    return;
  }
  window.addEventListener("pointerdown", onRenamePointerDown, true);
  window.addEventListener("pointerup", onRenamePointerUp, true);
  window.addEventListener("pointercancel", onRenamePointerUp, true);
  onCleanup(() => {
    window.removeEventListener("pointerdown", onRenamePointerDown, true);
    window.removeEventListener("pointerup", onRenamePointerUp, true);
    window.removeEventListener("pointercancel", onRenamePointerUp, true);
    clearRenameBlurDeferral();
    renamePointerDown = false;
  });
});

function handleRenameBlur(doc: DocRecord): void {
  if (renameCancelled || renameSaving || renamingDocId.value !== doc.id) {
    return;
  }
  if (renamePointerDown) {
    pendingRenameBlurDoc = doc;
    return;
  }
  void commitRename(doc);
}

async function commitRename(doc: DocRecord): Promise<void> {
  clearRenameBlurDeferral();
  if (renameCancelled || renameSaving || renamingDocId.value !== doc.id) {
    return;
  }
  const trimmed = renameDraft.value.trim();
  renamingDocId.value = null;
  if (document.activeElement === renameInputRef.value) actionTrigger?.focus();
  if (trimmed.length === 0 || trimmed === doc.title) {
    return;
  }
  renameSaving = true;
  errorMessage.value = null;
  try {
    const updated = await updateDocMeta(doc.id, { title: trimmed });
    if (!isMounted) {
      return;
    }
    docs.value = docs.value.map((item) =>
      item.id === updated.id ? updated : item,
    );
  } catch (err) {
    if (isMounted) {
      errorMessage.value = formatError(err);
    }
  } finally {
    if (isMounted) {
      renameSaving = false;
    }
  }
}

function handleTagPopoverOpen(doc: DocRecord, open: boolean): void {
  if (open) {
    if (!canEditDoc(doc)) {
      return;
    }
    renamingDocId.value = null;
    actionTrigger = document.activeElement as HTMLElement;
    openTagPopoverDocId.value = doc.id;
    newTagDraft.value = "";
  } else if (openTagPopoverDocId.value === doc.id) {
    openTagPopoverDocId.value = null;
    newTagDraft.value = "";
  }
}

function normalizeTagDraft(raw: string): string {
  return raw.trim().replace(/^#+/, "").trim();
}

async function addTagToDoc(doc: DocRecord): Promise<void> {
  if (tagSaving.value || !canEditDoc(doc)) {
    return;
  }
  const cleaned = normalizeTagDraft(newTagDraft.value);
  if (cleaned.length === 0) {
    return;
  }
  if (doc.tags.includes(cleaned)) {
    newTagDraft.value = "";
    return;
  }
  const nextTags = [...doc.tags, cleaned];
  tagSaving.value = true;
  errorMessage.value = null;
  try {
    const updated = await updateDocMeta(doc.id, { tags: nextTags });
    if (!isMounted) {
      return;
    }
    docs.value = docs.value.map((item) =>
      item.id === updated.id ? updated : item,
    );
    newTagDraft.value = "";
    await loadDocs();
  } catch (err) {
    if (isMounted) {
      errorMessage.value = formatError(err);
    }
  } finally {
    if (isMounted) {
      tagSaving.value = false;
    }
  }
}

async function removeTagFromDoc(doc: DocRecord, tagToRemove: string): Promise<void> {
  if (tagSaving.value || !canEditDoc(doc)) {
    return;
  }
  const nextTags = doc.tags.filter((tag) => tag !== tagToRemove);
  tagSaving.value = true;
  errorMessage.value = null;
  try {
    const updated = await updateDocMeta(doc.id, { tags: nextTags });
    if (!isMounted) {
      return;
    }
    docs.value = docs.value.map((item) =>
      item.id === updated.id ? updated : item,
    );
    await loadDocs();
  } catch (err) {
    if (isMounted) {
      errorMessage.value = formatError(err);
    }
  } finally {
    if (isMounted) {
      tagSaving.value = false;
    }
  }
}

const trashedDoc = ref<DocRecord | null>(null);
let trashedTimer: ReturnType<typeof setTimeout> | undefined;

function showTrashedToast(doc: DocRecord | null): void {
  clearTimeout(trashedTimer);
  trashedDoc.value = doc;
  if (doc) trashedTimer = setTimeout(() => { trashedDoc.value = null; }, 10_000);
}

async function undoTrash(): Promise<void> {
  const doc = trashedDoc.value;
  showTrashedToast(null);
  if (doc) await handleRestoreDoc(doc);
}

async function handleTrashDoc(doc: DocRecord): Promise<void> {
  if (!canManageDoc(doc)) {
    return;
  }
  errorMessage.value = null;
  try {
    await trashDoc(doc.id);
    if (!isMounted) {
      return;
    }
    showTrashedToast(doc);
    await keepFocus(loadDocs);
  } catch (err) {
    if (isMounted) {
      errorMessage.value = formatError(err);
    }
  }
}

async function handleRestoreDoc(doc: DocRecord): Promise<void> {
  if (!canManageDoc(doc)) {
    return;
  }
  errorMessage.value = null;
  try {
    await restoreDoc(doc.id);
    if (!isMounted) {
      return;
    }
    await keepFocus(loadDocs, doc.id);
  } catch (err) {
    if (isMounted) {
      errorMessage.value = formatError(err);
    }
  }
}

function handleGlobalKeydown(event: KeyboardEvent): void {
  if (
    event.key !== "/" ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey
  ) {
    return;
  }
  const target = event.target;
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  ) {
    return;
  }
  event.preventDefault();
  searchInputRef.value?.focus();
}

watch(locale, () => {
  document.title = t("home.pageTitle");
});

onMounted(() => {
  document.title = t("home.pageTitle");
  session.setTheme(session.theme);
  menuQuery.addEventListener("change", updateActions);
  window.addEventListener("keydown", handleGlobalKeydown);
  const canList = auth.authenticated || auth.devOpenAccess;
  const initial = takeEmbeddedHomeData(auth.user?.id);
  if (canList) {
    if (initial.folders) folders.value = initial.folders;
    else void refreshFolders();
  }
  preloadEditor();
  void Promise.all([loadHealth(), loadDocs(canList ? initial.docs : undefined)]);
  if (auth.authenticated) {
    if (initial.teams) teams.mine = initial.teams;
    else void teams.refresh().catch((err: unknown) => {
      if (isMounted) teamSpacesError.value = formatError(err);
    });
  }
});

onBeforeUnmount(() => {
  clearRenameBlurDeferral();
  clearTimeout(trashedTimer);
  isMounted = false;
  unregisterPalette();
  menuQuery.removeEventListener("change", updateActions);
  window.removeEventListener("keydown", handleGlobalKeydown);
  if (searchDebounceTimer !== null) {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = null;
  }
});
</script>

<template>
  <div class="paraph-shell">
    <header class="app-header home-header docs-home-header">
      <div class="header-left">
        <span class="brand-lockup">
          <svg width="20" height="20" aria-hidden="true"><use href="#icon-paraph" /></svg>
          <span>Paraph</span>
        </span>
        <span class="crumb-sep">/</span>
        <span class="home-crumb">{{ t("common.documents") }}</span>
      </div>

      <div class="header-right">
        <RouterLink v-if="auth.authenticated || auth.devOpenAccess" :to="{ name: 'calendar' }" class="btn btn-ghost home-calendar-link" data-testid="link-calendar"><CalendarDays :size="14" /><span>{{ t("common.calendar") }}</span></RouterLink>
        <RouterLink v-if="auth.user?.isInstanceAdmin" to="/admin" class="btn btn-ghost home-admin-link" data-testid="link-admin-console">{{ t("common.admin") }}</RouterLink>
        <RouterLink v-if="!auth.demo && (auth.authenticated || auth.devOpenAccess)" :to="{ name: 'api-tokens' }" class="btn btn-ghost home-tokens-link" data-testid="link-api-tokens"><KeyRound :size="14" /><span>{{ t("common.apiMcp") }}</span></RouterLink>
        <CommandPaletteTrigger />

        <button
          type="button"
          class="btn btn-ghost home-import-doc"
          :aria-label="t('home.importMd')"
          :disabled="creating"
          @click="importInput?.click()"
        ><Upload :size="14" /><span>{{ t("home.importMd") }}</span></button>
        <input ref="importInput" type="file" accept=".md,.markdown,text/markdown" hidden @change="handleImportDoc" />

        <NotificationsBell v-if="auth.authenticated || auth.devOpenAccess" />

        <button
          type="button"
          class="btn btn-ghost btn-icon"
          data-testid="toggle-theme"
          :aria-label="session.theme === 'light' ? t('theme.switchToDark') : t('theme.switchToLight')"
          :title="session.theme === 'light' ? t('theme.switchToDark') : t('theme.switchToLight')"
          @click="session.toggleTheme()"
        >
          <Moon v-if="session.theme === 'light'" :size="14" />
          <Sun v-else :size="14" />
        </button>

        <template v-if="showSignedInAccount && auth.user">
          <span
            class="user-account-pill"
            :title="auth.user.email"
            data-testid="header-user-badge"
          >
            <span
              :class="['avatar', 'user-pill-avatar', slotClass(auth.user.colorIndex)]"
            >
              {{ initialsFor(auth.user.displayName) }}
            </span>
            <span class="sr-only">{{ localizeSystemName(auth.user.displayName) }}</span>
          </span>
          <button
            type="button"
            class="btn btn-ghost btn-icon home-sign-out"
            :aria-label="t('auth.signOut')"
            :title="t('auth.signOut')"
            :disabled="signingOut"
            data-testid="btn-sign-out"
            @click="handleSignOut"
          >
            <LogOut :size="14" />
          </button>
        </template>

        <div class="home-create-actions">
          <button
            type="button"
            class="btn btn-ghost home-template-trigger"
            data-testid="new-from-template-btn"
            :aria-label="t('home.newFromTemplate')"
            :title="t('home.newFromTemplate')"
            :disabled="creating"
            @click="palette.showTemplates(activeTeamId, $event.currentTarget)"
          ><LayoutTemplate :size="15" /><span>{{ t("home.newFromTemplate") }}</span></button>

          <button
            type="button"
            class="btn btn-primary home-new-doc"
            data-testid="btn-new-doc"
            :disabled="creating"
            @click="handleCreateDoc"
          >
            <Plus :size="14" />
            <span>{{ t("home.newDoc") }}</span>
          </button>
        </div>
      </div>
    </header>

    <main id="main-content" tabindex="-1" class="home-wrap">
      <div class="home-container">
        <div class="home-hero">
          <div>
            <h1 class="home-title">{{ t("common.documents") }}</h1>
            <RouterLink v-if="isNativeMobile()" to="/connect" class="btn btn-ghost native-switch">
              {{ t("auth.switchServer") }}
            </RouterLink>
          </div>
          <button v-if="(auth.authenticated || auth.devOpenAccess) && !inTrash" class="btn new-folder"
            @click="folderAction = { kind: 'New folder', parentId: null, teamId: activeTeamId ?? null }">
            <FolderPlus :size="15" />{{ t("home.newFolder") }}
          </button>
        </div>

        <div class="space-tabs" role="tablist" :aria-label="t('home.spacesAria')" @keydown="navigateTabs">
          <button v-for="tab in tabs" :id="`space-${tab.id}`" :key="tab.id"
            type="button" role="tab" aria-controls="documents-panel"
            :aria-selected="space === tab.id" :tabindex="space === tab.id ? 0 : -1"
            :data-testid="tab.id === 'trash' ? 'filter-status-trash' : undefined"
            :title="tab.name" @click="selectSpace(tab.id)">
            {{ tab.name }}
          </button>
        </div>
        <p v-if="teamSpacesError" class="comment-error" role="alert">{{ teamSpacesError }}</p>

        <div id="documents-panel" role="tabpanel" :aria-labelledby="`space-${space}`" :aria-busy="loading">
          <div class="search-filter-bar">
            <div class="search-box">
              <Search :size="15" class="search-icon" />
              <input
                ref="searchInputRef"
                v-model="searchInput"
                type="text"
                :placeholder="t('home.searchPlaceholder')"
                :aria-label="t('home.searchAria')"
                data-testid="docs-search-input"
                @input="scheduleSearchFetch"
                @keydown.escape.prevent="handleSearchEscape"
              />
              <button
                v-if="searchInput.length > 0"
                type="button"
                class="search-clear-btn"
                :aria-label="t('home.clearSearch')"
                data-testid="btn-clear-search"
                @click="clearSearch"
              >
                <X :size="13" />
              </button>
              <span v-else class="kbd">/</span>
            </div>
            <select v-if="!inTrash" v-model="statusFilter" :aria-label="t('home.statusAria')" @change="loadDocs()">
              <option v-for="(label, value) in statuses" :key="value" :value="value"
                :data-testid="`filter-status-${value}`">{{ label }}</option>
            </select>
            <select v-model="selectedTag" :aria-label="t('home.tagAria')" @change="loadDocs()">
              <option value="" data-testid="tag-chip-all">{{ t("home.anyTag") }}</option>
              <option v-for="tag in availableTags" :key="tag" :value="tag" :data-testid="`tag-chip-${tag}`">#{{ tag }}</option>
            </select>
          </div>
          <span class="sr-only" role="status" data-testid="docs-count">{{ loading ? t("common.loading") : countLabel }}</span>

          <div
            v-if="errorMessage"
            class="docs-error-banner"
            role="alert"
            data-testid="docs-error-banner"
          >
            <span>{{ errorMessage }}</span>
            <button
              type="button"
              class="row-action-btn"
              :aria-label="t('common.dismissError')"
              @click="errorMessage = null"
            >
              <X :size="14" />
            </button>
          </div>

          <p v-if="folderError" role="alert" class="comment-error">{{ folderError }}</p>
          <FolderDialog v-if="folderAction" :action="folderAction" @close="folderAction = null" @saved="folderSaved" />
          <div v-if="groups.length" class="doc-list" data-testid="docs-list">
            <section v-for="group in groups" :key="group.teamId ?? 'personal'">
              <h2 v-if="space === 'all'" class="folder-space">{{ group.name }}</h2>
              <template v-for="row in group.rows" :key="row.kind === 'folder' ? row.folder.id : row.doc.id">
                <div v-if="row.kind === 'folder'" class="folder-row" :style="{ '--depth': row.depth }">
                  <button class="folder-toggle" :aria-expanded="!collapsed.has(row.folder.id)" @click="toggleFolder(row.folder.id)">
                    <ChevronRight :size="15" /><FolderIcon :size="15" />
                    <span class="folder-name" :title="row.folder.name">{{ row.folder.name }}</span>
                    <span class="folder-count tabular" :title="docs.length < total ? t('home.docsLoadedSoFar') : undefined">
                      {{ row.count }}{{ docs.length < total ? '+' : '' }}
                    </span>
                  </button>
                  <ListActions :actions="folderActions(row.folder)" :compact="compactActions" :label="t('home.actionsFor', { name: row.folder.name })" />
                </div>
                <div v-else
                  :style="{ '--depth': row.depth }"
                  class="doc-row"
                  :class="{ 'doc-row-trashed': row.doc.trashedAt !== null }"
                  data-testid="doc-row"
                  :data-doc-slug="row.doc.slug"
                  :data-doc-id="row.doc.id"
                  @click="handleRowClick(row.doc)"
                >
                  <div class="doc-title-line">
                    <div v-if="renamingDocId === row.doc.id" class="doc-row-title" @click.stop>
                      <input
                        :ref="setRenameInputEl"
                        v-model="renameDraft"
                        type="text"
                        class="doc-rename-input"
                        data-testid="doc-rename-input"
                        maxlength="200"
                        :aria-label="t('home.renameDoc')"
                        @keydown.enter.prevent="commitRename(row.doc)"
                        @keydown.escape.prevent="cancelRename"
                        @blur="handleRenameBlur(row.doc)"
                      />
                    </div>
                    <span v-else-if="row.doc.trashedAt" class="doc-row-title" :title="row.doc.title">{{ row.doc.title }}</span>
                    <button v-else type="button" class="doc-row-title" :title="row.doc.title">{{ row.doc.title }}</button>
                    <span v-if="row.doc.tags.length" class="doc-meta-tag" :title="`#${row.doc.tags.join(' #')}`">
                      #{{ row.doc.tags.join(" #") }}
                    </span>
                  </div>
                  <div class="doc-row-sub">{{ excerptText(row.doc.excerpt) }}</div>
                  <div v-if="!row.doc.trashedAt && (reviewLabel(row.doc.reviewStatus) || row.doc.openSuggestionsCount)"
                    class="doc-col-status">
                    <span v-if="reviewLabel(row.doc.reviewStatus)" :class="row.doc.reviewStatus">
                      {{ reviewLabel(row.doc.reviewStatus) }}
                    </span>
                    <span v-if="row.doc.openSuggestionsCount > 0" class="doc-sug-count tabular">
                      {{ row.doc.openSuggestionsCount === 1 ? t("home.suggestionsOne") : t("home.suggestionsMany", { count: row.doc.openSuggestionsCount }) }}
                    </span>
                  </div>
                  <span :class="['avatar', 'doc-owner-avatar', slotClass(row.doc.ownerColorIndex)]"
                    :title="localizeSystemName(row.doc.ownerName)" :aria-label="t('home.ownerAria', { name: localizeSystemName(row.doc.ownerName) })" data-testid="doc-owner-avatar">
                    {{ initialsFor(row.doc.ownerName) }}
                  </span>
                  <time class="doc-col-edited tabular" :datetime="row.doc.updatedAt">
                    {{ formatRelativeTime(row.doc.updatedAt) }}
                  </time>
                  <button v-if="row.doc.trashedAt && canManageDoc(row.doc)" type="button"
                    class="btn doc-restore" data-testid="btn-doc-restore" @click.stop="handleRestoreDoc(row.doc)">
                    <RotateCcw :size="13" />{{ t("home.restore") }}
                  </button>
                  <PopoverRoot v-else-if="!row.doc.trashedAt && canEditDoc(row.doc)"
                    :open="openTagPopoverDocId === row.doc.id"
                    @update:open="(open) => handleTagPopoverOpen(row.doc, open)">
                    <PopoverAnchor class="doc-col-actions" @click.stop>
                      <ListActions :actions="documentActions(row.doc)" :compact="compactActions"
                        :label="t('home.actionsFor', { name: row.doc.title })" />
                    </PopoverAnchor>
                    <PopoverPortal>
                      <PopoverContent
                        class="tag-popover"
                        :aria-label="t('home.editTags')"
                        @escape-key-down="actionTrigger?.focus()"
                        side="bottom"
                        align="end"
                        :side-offset="6"
                        @click.stop
                      >
                        <div class="tag-popover-head">{{ t("home.tagsHeading") }}</div>
                        <div v-if="row.doc.tags.length > 0" class="tag-popover-list">
                          <span
                            v-for="tag in row.doc.tags"
                            :key="tag"
                            class="tag-popover-pill"
                          >
                            #{{ tag }}
                            <button
                              type="button"
                              class="tag-pill-remove"
                              :aria-label="t('home.removeTagAria', { tag })"
                              :disabled="tagSaving"
                              @click.stop="removeTagFromDoc(row.doc, tag)"
                            >
                              <X :size="11" />
                            </button>
                          </span>
                        </div>
                        <form
                          class="tag-popover-form"
                          @submit.prevent="addTagToDoc(row.doc)"
                        >
                          <input
                            v-model="newTagDraft"
                            type="text"
                            class="tag-popover-input"
                            :placeholder="t('home.addTagPlaceholder')"
                            maxlength="32"
                            :aria-label="t('home.addTagAria')"
                            data-testid="doc-tags-input"
                          />
                          <button
                            type="submit"
                            class="btn btn-primary"
                            data-testid="btn-doc-tag-add"
                            :disabled="tagSaving || normalizeTagDraft(newTagDraft).length === 0"
                          >
                            {{ t("common.add") }}
                          </button>
                        </form>
                      </PopoverContent>
                    </PopoverPortal>
                  </PopoverRoot>
                </div>
              </template>
            </section>
          </div>

          <div
            v-if="docs.length > 0 && docs.length < total"
            class="docs-load-more"
          >
            <button
              type="button"
              class="btn"
              data-testid="btn-load-more"
              :disabled="loadingMore || loading"
              @click="loadMoreDocs"
            >
              {{
                loadingMore
                  ? t("common.loading")
                  : t("home.loadMore", { loaded: docs.length, total })
              }}
            </button>
          </div>

          <div v-if="!loading && !errorMessage && !docs.length" data-testid="docs-empty-state"
            :class="hasActiveFilters ? 'docs-no-results' : 'empty-cta-card'">
            <template v-if="hasActiveFilters">
              {{ t("home.noDocuments") }}
              <button v-if="filtering" type="button" data-testid="btn-clear-filters" @click="clearAllFilters">
                {{ t("home.clearFilters") }}
              </button>
            </template>
            <template v-else>
              <div class="docs-empty-icon" aria-hidden="true"><FileText :size="18" /></div>
              <div class="docs-empty-title">{{ t("home.noDocumentsYet") }}</div>
              <button
                type="button"
                class="btn btn-primary"
                data-testid="btn-empty-new-doc"
                :disabled="creating"
                @click="handleCreateDoc"
              >
                <Plus :size="14" />
                <span>{{ t("home.newDoc") }}</span>
              </button>
            </template>
          </div>
        </div>
      </div>
    </main>
    <div v-if="trashedDoc" class="suggestion-toast" data-testid="trash-toast">
      <span role="status">{{ t("home.movedToTrash", { title: trashedDoc.title }) }}</span>
      <button type="button" class="btn btn-sm" data-testid="btn-undo-trash" @click="undoTrash">{{ t("suggestions.undo") }}</button>
      <button type="button" class="btn btn-ghost btn-icon" :aria-label="t('common.dismiss')" @click="showTrashedToast(null)"><X :size="14" /></button>
    </div>
  </div>
</template>
