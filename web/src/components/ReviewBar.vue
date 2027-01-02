<script setup lang="ts">
import { ArrowDown, ArrowUp, Check, X } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted } from "vue";
import { t } from "../i18n";
import { useSuggestionsStore } from "../stores/suggestions";

const suggestions = useSuggestionsStore();
const emit = defineEmits<{ focus: [id: string]; undo: [] }>();
const activePosition = computed(() => {
  if (!suggestions.activeId) return -1;
  return suggestions.openSuggestions.findIndex((item) => item.id === suggestions.activeId);
});

function step(delta: number) {
  const id = suggestions.step(delta);
  if (id) emit("focus", id);
}

function handleShortcut(event: KeyboardEvent) {
  if (!suggestions.visible || !suggestions.openSuggestions.length || event.defaultPrevented ||
      event.isComposing || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest("input, textarea, select, [contenteditable='true'], dialog, [role='dialog']")) return;
  event.preventDefault();
  step(event.key === "ArrowUp" ? -1 : 1);
}

onMounted(() => window.addEventListener("keydown", handleShortcut));
onBeforeUnmount(() => window.removeEventListener("keydown", handleShortcut));
</script>

<template>
  <div v-if="suggestions.visible && suggestions.openSuggestions.length" class="review-strip" role="region" :aria-label="t('suggestions.reviewAria')">
    <span class="sug-summary-label" aria-live="polite">
      <span aria-hidden="true" class="sug-pulse" />
      {{ suggestions.openSuggestions.length === 1 ? t("suggestions.countOne") : t("suggestions.countMany", { count: suggestions.openSuggestions.length }) }}
      <span v-if="activePosition >= 0" class="count-pill tabular">{{ activePosition + 1 }}/{{ suggestions.openSuggestions.length }}</span>
    </span>
    <div class="review-actions">
      <button type="button" class="btn btn-ghost btn-sm" aria-keyshortcuts="Alt+ArrowUp" title="Alt+↑" @click="step(-1)"><ArrowUp :size="13" /> {{ t("suggestions.prev") }}</button>
      <button type="button" class="btn btn-ghost btn-sm" aria-keyshortcuts="Alt+ArrowDown" title="Alt+↓" @click="step(1)"><ArrowDown :size="13" /> {{ t("suggestions.next") }}</button>
      <template v-if="suggestions.canReview">
        <span class="review-divider" aria-hidden="true" />
        <button type="button" class="btn btn-ghost btn-sm suggestion-accept" @click="suggestions.acceptAll()"><Check :size="13" /> {{ t("suggestions.acceptAll") }}</button>
        <button type="button" class="btn btn-ghost btn-sm suggestion-reject" @click="suggestions.rejectAll()"><X :size="13" /> {{ t("suggestions.rejectAll") }}</button>
      </template>
    </div>
  </div>
  <div v-if="suggestions.toast" class="suggestion-toast">
    <span role="status">{{ suggestions.toast.message }}</span>
    <button v-if="suggestions.canUndoDecision" type="button" class="btn btn-sm" @click="emit('undo')">{{ t("suggestions.undo") }}</button>
    <button type="button" class="btn btn-ghost btn-icon" :aria-label="t('suggestions.dismissToastAria')" @click="suggestions.dismissToast()"><X :size="14" /></button>
  </div>
</template>
