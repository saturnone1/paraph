<script setup lang="ts">
import AuthorAvatar from "./AuthorAvatar.vue";
import AuthorName from "./AuthorName.vue";
import { AlertTriangle, Bot, Check, MessageSquare, X } from "lucide-vue-next";
import { computed, ref } from "vue";
import type { WasmSuggestionSummary } from "loro-prosemirror";
import { createComment, replyToComment } from "../api/client";
import { t } from "../i18n";
import { localizeSuggestionConflict, localizeSuggestionSummary } from "../i18n/translate-server";
import { useSuggestionsStore } from "../stores/suggestions";
import { useCommentsStore } from "../stores/comments";
import { formatRelativeTime, isAgentActor } from "../utils/presentation";
import CommentBody from "./CommentBody.vue";
import CommentComposer from "./CommentComposer.vue";

const props = defineProps<{ suggestion: WasmSuggestionSummary; canComment: boolean; mobile?: boolean }>();
const emit = defineEmits<{ activate: [id: string] }>();
const suggestions = useSuggestionsStore();
const comments = useCommentsStore();
const replying = ref(false);
const id = computed(() => props.suggestion.id);
const children = computed(() => props.suggestion.childIds.flatMap((childId) => {
  const child = suggestions.byId.get(childId);
  return child?.parentId === id.value ? [child] : [];
}));
const parent = computed(() => suggestions.byId.get(props.suggestion.parentId ?? ""));
const threads = computed(() => [...comments.threads.values()].filter((thread) => thread.suggestionId === id.value));
const summary = computed(() => localizeSuggestionSummary(props.suggestion.summaryText, props.suggestion.kind));
const conflict = computed(() => localizeSuggestionConflict(props.suggestion.conflict));
const isAgent = computed(() => isAgentActor(props.suggestion.authorId));
const kindLabel = computed(() => summary.value.label.replace(/[:：]\s*$/, ""));

async function reply(body: string) {
  const thread = threads.value.find((item) => item.status === "open");
  await comments.mutate((docId) => thread
    ? replyToComment(docId, thread.id, body)
    : createComment(docId, suggestions.anchor(id.value), body, id.value));
  replying.value = false;
}
</script>

<template>
  <article
    class="m-card suggestion-card"
    :class="[suggestions.authorSlot(suggestion.authorId), { 'suggestion-focused': suggestions.activeId === id }]"
    :data-suggestion-card="id"
    :data-card-id="id"
    :data-parent-suggestion="parent?.id"
    tabindex="0"
    @click.stop="emit('activate', id)"
    @keydown.enter.self.prevent="emit('activate', id)"
    @keydown.space.self.prevent="emit('activate', id)"
    @pointerenter="suggestions.hoveredId = id"
    @pointerleave="suggestions.hoveredId = null"
  >
    <div v-if="parent" class="nested-suggestion-label">↳ {{ t("suggestions.nestedEditPrefix") }}<AuthorName :name="parent.authorName" :agent="isAgentActor(parent.authorId)" />{{ t("suggestions.nestedEditSuffix") }}</div>
    <header class="m-card-head suggestion-card-head">
      <div class="m-author">
        <AuthorAvatar aria-hidden="true" class="avatar-sm" :class="suggestions.authorSlot(suggestion.authorId)" :name="suggestion.authorName" :agent="isAgent" />
        <AuthorName class="m-author-name" :name="suggestion.authorName" :agent="isAgent" />
        <span v-if="isAgent" class="badge agent-badge"><Bot :size="10" aria-hidden="true" />{{ t("common.agent") }}</span>
        <time class="m-time">· {{ formatRelativeTime(new Date(suggestion.createdAt).toString(), true) }}</time>
      </div>
      <span v-if="kindLabel" class="badge suggestion-kind-badge">{{ kindLabel }}</span>
    </header>
    <div class="suggestion-summary" :class="{ 'format-values': suggestion.summaryText.includes('Format:') }" :title="[summary.fullText, suggestion.deletedText, suggestion.addedText].filter(Boolean).join('\n')">
      <strong v-if="!kindLabel">{{ summary.label }}</strong>
      <span v-if="summary.deleted" class="suggestion-diff-delete">{{ summary.deleted }}</span>
      <span v-if="summary.deleted && summary.inserted" :aria-label="t('suggestions.toAria')">→</span>
      <span v-if="summary.inserted" class="suggestion-diff-insert">{{ summary.inserted }}</span>
      {{ summary.detail ? ` ${summary.detail}` : "" }}
      <template v-if="suggestion.deletedText">
        <br><span class="suggestion-diff-delete suggestion-added" data-testid="suggestion-deleted">{{ suggestion.deletedText }}</span>
      </template>
      <template v-if="suggestion.addedText">
        <br><span class="suggestion-diff-insert suggestion-added" data-testid="suggestion-added">{{ suggestion.addedText }}</span>
      </template>
    </div>
    <p v-if="conflict" class="suggestion-conflict" role="status"><AlertTriangle :size="13" aria-hidden="true" /><span>{{ conflict }}</span></p>
    <div v-if="!mobile && (suggestions.canReview || suggestions.canWithdraw(suggestion) || (canComment && !replying))" class="suggestion-card-footer">
      <div v-if="suggestions.canReview || suggestions.canWithdraw(suggestion)" class="suggestion-card-actions">
        <template v-if="suggestions.canReview">
          <button type="button" class="btn btn-sm suggestion-accept" :aria-label="t('suggestions.acceptAria')" :title="t('suggestions.accept')" @click.stop="suggestions.accept(id)"><Check :size="13" /><span class="suggestion-action-label">{{ t("suggestions.accept") }}</span></button>
          <button type="button" class="btn btn-sm suggestion-reject" :aria-label="t('suggestions.rejectAria')" :title="t('suggestions.reject')" @click.stop="suggestions.reject(id)"><X :size="13" /><span class="suggestion-action-label">{{ t("suggestions.reject") }}</span></button>
        </template>
        <button v-else-if="suggestions.canWithdraw(suggestion)" type="button" class="btn btn-sm suggestion-reject" @click.stop="suggestions.withdraw(id)"><X :size="13" /> {{ t("suggestions.withdraw") }}</button>
      </div>
      <button v-if="canComment && !replying" class="btn btn-ghost btn-sm suggestion-reply" type="button" @click.stop="replying = true"><MessageSquare :size="12" aria-hidden="true" />{{ t("comments.reply") }}</button>
    </div>
    <div v-if="mobile" class="suggestion-card-actions">
      <template v-if="suggestions.canReview">
        <button type="button" class="btn suggestion-reject" :aria-label="t('suggestions.rejectAria')" @click.stop="suggestions.reject(id)"><X :size="15" /> {{ t("suggestions.reject") }}</button>
        <button type="button" class="btn btn-primary" :aria-label="t('suggestions.acceptAria')" @click.stop="suggestions.accept(id)"><Check :size="15" /> {{ t("suggestions.accept") }}</button>
      </template>
      <button v-else-if="suggestions.canWithdraw(suggestion)" type="button" class="btn suggestion-reject" @click.stop="suggestions.withdraw(id)"><X :size="15" /> {{ t("suggestions.withdraw") }}</button>
    </div>
    <div v-for="thread in threads" :key="thread.id" class="suggestion-discussion">
      <div v-for="message in thread.messages" :key="message.id" class="comment-reply">
        <AuthorName :name="message.displayName" :agent="!!message.authorTokenId" />
        <CommentBody :body="message.bodyMd" />
      </div>
    </div>
    <template v-if="canComment">
      <CommentComposer v-if="replying" :label="t('suggestions.replyToSuggestion')" :action="t('comments.reply')" is-reply autofocus :submit="reply" @cancel="replying = false" />
      <button v-else-if="mobile" class="btn btn-ghost btn-sm suggestion-reply" type="button" @click.stop="replying = true"><MessageSquare :size="12" aria-hidden="true" />{{ t("comments.reply") }}</button>
    </template>
    <div v-if="!mobile && children.length" class="nested-suggestions">
      <SuggestionCard v-for="child in children" :key="child.id" :suggestion="child" :can-comment="canComment" @activate="emit('activate', $event)" />
    </div>
  </article>
</template>
