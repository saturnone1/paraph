<script setup lang="ts">
import { Check, ChevronLeft, ChevronRight, X } from "lucide-vue-next";
import { computed } from "vue";
import { t } from "../i18n";
import { DRAFT_COMMENT_ID, useCommentsStore } from "../stores/comments";
import { useSuggestionsStore } from "../stores/suggestions";
import SuggestionCard from "./SuggestionCard.vue";
import CommentCard from "./CommentCard.vue";
import AuthorName from "./AuthorName.vue";
import CommentBody from "./CommentBody.vue";

defineProps<{ mobile: boolean; canComment: boolean; canReply: boolean }>();
const emit = defineEmits<{ focus: [id: string] }>();
const comments = useCommentsStore();
const inspecting = computed(() => comments.activeId ? comments.threads.get(comments.activeId) : undefined);
const suggestions = useSuggestionsStore();
const activeSuggestion = computed(() => suggestions.byId.get(suggestions.activeId ?? ""));
const cards = computed(() => [
  ...(suggestions.visible ? suggestions.openSuggestions.map(({ id }) => id) : []),
  ...comments.open.map(({ id }) => id),
]);
const activeIndex = computed(() => cards.value.indexOf(comments.activeId ?? ""));
const isDraft = computed(() => comments.activeId === DRAFT_COMMENT_ID && comments.draftAnchor !== null);
const drawerThread = computed(() => inspecting.value?.status === "resolved" ? inspecting.value : undefined);

function goTo(id: string) {
  comments.drawerOpen = false;
  emit("focus", id);
}

function step(delta: number) {
  const target = cards.value[activeIndex.value + delta];
  if (target) emit("focus", target);
}
</script>

<template>
  <aside v-if="comments.drawerOpen" class="resolved-drawer" :aria-label="t('comments.historyAria')" data-testid="comment-history">
    <header class="drawer-head">
      <h2><Check :size="15" /> {{ t("comments.resolvedHeading") }} <span class="count-pill">{{ comments.resolved.length }}</span></h2>
      <button type="button" class="btn btn-ghost btn-icon" :aria-label="t('comments.closeHistoryAria')" @click="comments.drawerOpen = false"><X :size="15" /></button>
    </header>
    <div class="drawer-list">
      <p v-if="!comments.resolved.length" class="drawer-empty">{{ t("comments.noResolved") }}</p>
      <CommentCard
        v-for="thread in comments.resolved"
        :key="thread.id"
        :thread="thread"
        :focused="drawerThread?.id === thread.id"
        :can-comment="canComment"
        @activate="comments.activeId = thread.id"
      />
      <section v-if="comments.open.length" class="comment-history-group">
        <h3>{{ t("comments.openHeading") }} <span class="count-pill">{{ comments.open.length }}</span></h3>
        <article v-for="thread in comments.open" :key="thread.id" class="comment-history-link">
          <button v-if="thread.messages[0]" class="btn btn-ghost" type="button" @click="goTo(thread.id)">
            <AuthorName :name="thread.messages[0].displayName" :agent="!!thread.messages[0].authorTokenId" />
          </button>
          <CommentBody :body="thread.messages[0]?.bodyMd ?? ''" />
        </article>
      </section>
    </div>
  </aside>
  <aside
    v-if="mobile && comments.sheetOpen && (isDraft || activeSuggestion || inspecting?.status === 'open') && !comments.drawerOpen"
    class="mob-sheet"
    :aria-label="t('comments.inspectorAria')"
    data-testid="comment-sheet"
  >
    <div class="sheet-handle" aria-hidden="true" />
    <template v-if="activeSuggestion">
      <header class="comment-panel-header">
        <span>{{ t("comments.suggestionOf", { current: activeIndex + 1, total: cards.length }) }}</span>
        <div class="comment-inspector-actions">
          <button type="button" class="btn btn-icon" :aria-label="t('comments.prevCardAria')" :disabled="activeIndex <= 0" @click="step(-1)"><ChevronLeft :size="15" /></button>
          <button type="button" class="btn btn-icon" :aria-label="t('comments.nextCardAria')" :disabled="activeIndex >= cards.length - 1" @click="step(1)"><ChevronRight :size="15" /></button>
          <button type="button" class="btn btn-icon" :aria-label="t('comments.collapseSuggestionsAria')" @click="comments.sheetOpen = false"><X :size="15" /></button>
        </div>
      </header>
      <SuggestionCard :key="activeSuggestion.id" :suggestion="activeSuggestion" :can-comment="canReply" mobile />
    </template>
    <CommentCard
      v-else
      :key="comments.activeId ?? ''"
      :thread="isDraft ? undefined : inspecting"
      :focused="true"
      :can-comment="canComment"
      :orphaned="comments.ranges.get(comments.activeId ?? '')?.kind === 'orphaned'"
    >
      <template #header="{ changeStatus, busy }">
        <header class="comment-panel-header">
          <span v-if="!isDraft">{{ t("comments.commentOf", { current: activeIndex + 1, total: cards.length }) }}</span>
          <span v-else>{{ t("comments.newComment") }}</span>
          <div class="comment-inspector-actions">
            <div class="comment-stepper">
              <button type="button" class="btn btn-icon" :aria-label="t('comments.prevCommentAria')" :disabled="isDraft || activeIndex <= 0" @click="step(-1)"><ChevronLeft :size="15" /></button>
              <button type="button" class="btn btn-icon" :aria-label="t('comments.nextCommentAria')" :disabled="isDraft || activeIndex >= cards.length - 1" @click="step(1)"><ChevronRight :size="15" /></button>
            </div>
            <button v-if="!isDraft && canComment" type="button" class="btn" data-testid="resolve-comment" :disabled="busy" @click="changeStatus">{{ t("comments.resolve") }}</button>
            <button type="button" class="btn btn-icon" :aria-label="t('comments.collapseCommentsAria')" data-testid="collapse-comment-sheet" @click="comments.sheetOpen = false"><X :size="15" /></button>
          </div>
        </header>
      </template>
    </CommentCard>
  </aside>
</template>
