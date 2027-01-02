<script setup lang="ts">
import { isAgentActor } from "../utils/presentation";
import AuthorName from "./AuthorName.vue";
import { ArrowLeft, Bot, Clock3, RotateCcw, ShieldCheck, Star, Upload } from "lucide-vue-next";
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from "reka-ui";
import { computed, nextTick, onMounted, ref } from "vue";
import { t } from "../i18n";
import { useDocSessionStore } from "../stores/session";
import { useVersionsStore } from "../stores/versions";
import { formatRelativeTime, slotClass } from "../utils/presentation";
import type { VersionAuthor, VersionKind } from "../api/client";
import AuthorDiff from "./AuthorDiff.vue";

const props = defineProps<{ canWrite: boolean }>();
const session = useDocSessionStore();
const history = useVersionsStore();
const label = ref("");
const namedOnly = ref(false);
const preview = ref(false);
const confirming = ref(false);
const restoreButton = ref<HTMLButtonElement>();
const confirmButton = ref<HTMLButtonElement>();

function kindLabel(kind: VersionKind): string {
  return t(`versions.kind.${kind}`);
}
function kindIcon(kind: VersionKind) {
  switch (kind) {
    case "manual": return Star;
    case "approval": return ShieldCheck;
    case "restore": return RotateCcw;
    case "import": return Upload;
    default: return Clock3;
  }
}
function versionHasAgent(version: { createdByTokenId?: string | null; authorsSummary: VersionAuthor[] }) {
  return !!version.createdByTokenId || version.authorsSummary.some(author => isAgentActor(author.actorKey));
}
const diffStats = computed(() => {
  if (!history.diff) return null;
  let added = 0;
  let removed = 0;
  let blocks = 0;
  for (const block of history.diff) {
    let touched = Boolean(block.typeChanged || block.attrsChanged);
    for (const segment of block.segments) {
      if (segment.op === "insert") { added += segment.text.length; touched = true; }
      else if (segment.op === "delete") { removed += segment.text.length; touched = true; }
    }
    if (touched) blocks += 1;
  }
  return { added, removed, blocks };
});
const visibleVersions = computed(() => namedOnly.value ? history.versions.filter(version => version.label) : history.versions);
const selected = computed(() => history.versions.find(version => version.id === history.selection));
const previous = computed(() => history.versions.find(version => version.versionNum < (selected.value?.versionNum ?? 0)));
const target = computed(() => history.versions.find(version => version.id === history.compareTo));

function authors(summary: VersionAuthor[]) {
  return [...new Map(summary.map(author => [author.actorKey, author])).values()];
}

function select(versionId: string, compareTo = "current") {
  confirming.value = false;
  void history.select(session.docUuid, versionId, compareTo);
}

async function saveVersion() {
  if (!props.canWrite || !label.value.trim()) return;
  if (await history.save(session.docUuid, { kind: "manual", label: label.value.trim() })) {
    label.value = "";
    preview.value = false;
  }
}

async function startRestore() {
  confirming.value = true;
  await nextTick();
  confirmButton.value?.focus();
}

async function cancelRestore() {
  confirming.value = false;
  await nextTick();
  restoreButton.value?.focus();
}

async function restore() {
  if (!props.canWrite || !selected.value || !confirming.value) return;
  if (await history.save(session.docUuid, { kind: "restore", versionId: selected.value.id })) {
    confirming.value = false;
    history.open = false;
  }
}

function timelineKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const target = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>(".history-version") : null;
  const items = visibleVersions.value;
  if (!target || !items.length) return;
  event.preventDefault();
  const current = items.findIndex(version => version.id === history.selection);
  const fallback = Number(target.dataset.index ?? 0);
  const base = current >= 0 ? current : fallback;
  const next = event.key === "Home" ? 0
    : event.key === "End" ? items.length - 1
      : Math.max(0, Math.min(items.length - 1, base + (event.key === "ArrowDown" ? 1 : -1)));
  const version = items[next];
  if (!version) return;
  select(version.id);
  const list = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
  void nextTick(() => list?.querySelector<HTMLElement>(`[data-version-id="${CSS.escape(version.id)}"]`)?.focus());
}

onMounted(async () => {
  await history.load(session.docUuid);
  const version = selected.value ?? history.versions[0];
  if (history.open && version) select(version.id, history.compareTo);
});
</script>

<template>
  <DialogRoot v-model:open="history.open">
    <DialogPortal>
      <DialogOverlay class="modal-overlay" />
      <DialogContent class="history-dialog" data-testid="version-history-drawer" @escape-key-down="(event) => { if (confirming) { event.preventDefault(); void cancelRestore(); } }">
        <header class="app-header history-header">
          <div class="history-heading">
            <DialogClose as-child>
              <button type="button" class="btn" :aria-label="t('versions.backToEditor')">
                <ArrowLeft :size="14" /><span class="history-back-label">{{ t("versions.backToEditor") }}</span>
              </button>
            </DialogClose>
            <DialogTitle>{{ t("versions.title") }}</DialogTitle>
            <span v-if="selected" class="badge">
              {{ target ? `v${target.versionNum} → v${selected.versionNum}` : `v${selected.versionNum} → ${t("versions.current")}` }}
            </span>
          </div>
          <DialogDescription class="sr-only">{{ t("versions.description") }}</DialogDescription>
          <div v-if="selected" class="history-actions">
            <label class="history-check">
              <input v-model="preview" type="checkbox" />
              {{ t("versions.snapshotPreview") }}
            </label>
            <button ref="restoreButton" v-if="canWrite" type="button" class="btn btn-primary" :disabled="history.saving" @click="startRestore">
              <RotateCcw :size="14" />{{ t("versions.restoreThis") }}
            </button>
          </div>
        </header>

        <div v-if="confirming && selected" class="history-notice" role="status">
          <span>{{ t("versions.restoreConfirm", { num: selected.versionNum }) }}</span>
          <button type="button" class="btn" @click="cancelRestore">{{ t("common.cancel") }}</button>
          <button ref="confirmButton" type="button" class="btn btn-primary" :disabled="history.saving || !canWrite" @click="restore">{{ t("versions.confirmRestore") }}</button>
        </div>
        <p v-if="history.error" class="history-notice badge-danger" role="alert">{{ history.error }}</p>

        <div class="history-layout">
          <aside class="history-timeline" :aria-label="t('versions.timelineAria')">
            <div class="history-timeline-top">
              <div class="seg-group">
                <button class="seg-btn" :class="{ active: !namedOnly }" type="button" :aria-pressed="!namedOnly" @click="namedOnly = false">{{ t("versions.allVersions") }}</button>
                <button class="seg-btn" :class="{ active: namedOnly }" type="button" :aria-pressed="namedOnly" @click="namedOnly = true"><Star :size="12" /> {{ t("versions.named") }}</button>
              </div>
              <form v-if="canWrite" class="history-form" @submit.prevent="saveVersion">
                <input v-model="label" class="text-input" maxlength="200" :placeholder="t('versions.namePlaceholder')" :aria-label="t('versions.versionNameAria')" />
                <button type="submit" class="btn" :disabled="history.saving || !label.trim()">{{ t("common.save") }}</button>
              </form>
            </div>
            <div class="history-timeline-list" :aria-busy="history.loading || history.loadingOlder" @keydown="timelineKeydown">
              <button
                v-for="(version, index) in visibleVersions"
                :key="version.id"
                type="button"
                class="history-version"
                :class="{ selected: version.id === history.selection, signed: version.kind === 'approval' }"
                :data-version-id="version.id"
                :data-index="index"
                :aria-pressed="version.id === history.selection"
                @click="select(version.id)"
              >
                <span class="history-version-head">
                  <span>v{{ version.versionNum }} · <time :datetime="version.createdAt">{{ formatRelativeTime(version.createdAt) }}</time></span>
                  <span class="badge history-kind-badge" :class="['kind-' + version.kind, { 'badge-ok': version.kind === 'approval' }]">
                    <component :is="kindIcon(version.kind)" :size="11" aria-hidden="true" />{{ kindLabel(version.kind) }}
                  </span>
                </span>
                <span v-if="version.createdByAgentName">{{ t("versions.savedByPrefix") }}<AuthorName :name="version.createdByAgentName" :agent="!!version.createdByTokenId" /></span>
                <span v-if="versionHasAgent(version)" class="badge agent-badge"><Bot :size="10" aria-hidden="true" />{{ t("common.agent") }}</span>
                <strong v-if="version.label">{{ version.label }}</strong>
                <span v-if="version.authorsSummary.length" class="history-authors">
                  <span v-for="author in authors(version.authorsSummary)" :key="author.actorKey" :class="['history-author', slotClass(author.colorIndex)]">
                    <span class="badge-dot" /><AuthorName :name="author.name" :agent="isAgentActor(author.actorKey)" />
                  </span>
                </span>
              </button>
              <p v-if="!history.loading && visibleVersions.length === 0" class="history-muted">{{ namedOnly ? t("versions.noNamedVersions") : t("versions.noVersions") }}</p>
              <button v-if="history.hasMore" type="button" class="btn" :disabled="history.loadingOlder" @click="history.loadOlder(session.docUuid)">{{ t("versions.loadOlder") }}</button>
            </div>
          </aside>

          <div class="history-canvas">
            <article class="history-sheet" :aria-busy="history.selecting">
              <h1>{{ session.docTitle }}</h1>
              <div v-if="selected" class="doc-meta-row history-document-meta">
                <span class="doc-meta-tag">{{ preview ? t("versions.snapshot") : t("versions.authorDiffs") }}</span>
                <span>v{{ selected.versionNum }}<template v-if="selected.label"> · {{ selected.label }}</template></span>
                <div v-if="previous && !preview" class="seg-group">
                  <button type="button" class="seg-btn" :class="{ active: !target }" @click="select(selected.id)">{{ t("versions.current") }}</button>
                  <button type="button" class="seg-btn" :class="{ active: target }" @click="select(selected.id, previous.id)">{{ t("versions.previousVersion", { num: previous.versionNum }) }}</button>
                </div>
              </div>
              <div v-if="selected && diffStats && !preview" class="history-stats" role="group" :aria-label="t('versions.diffStatsAria')">
                <span class="badge badge-ok">{{ t("versions.statsAdded", { count: diffStats.added }) }}</span>
                <span class="badge badge-danger">{{ t("versions.statsRemoved", { count: diffStats.removed }) }}</span>
                <span class="badge">{{ t("versions.statsBlocks", { count: diffStats.blocks }) }}</span>
              </div>
              <div v-if="selected && history.diff && !preview" class="history-diff-legend" aria-hidden="true">
                <span class="history-legend-item"><ins>A</ins> {{ t("versions.legendAdded") }}</span>
                <span class="history-legend-item"><del>A</del> {{ t("versions.legendRemoved") }}</span>
              </div>
              <p v-if="history.selecting" class="history-muted" role="status">{{ t("versions.loadingVersion") }}</p>
              <pre v-else-if="preview && history.detail" class="history-markdown">{{ history.detail.markdown }}</pre>
              <AuthorDiff v-else-if="history.diff" :blocks="history.diff" />
              <p v-else-if="!selected" class="history-muted">{{ t("versions.selectPrompt") }}</p>
            </article>
          </div>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
