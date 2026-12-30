<script setup lang="ts">
import { onBeforeUnmount, onMounted } from "vue";
import { t } from "../i18n";
import { useOpeningStore } from "../stores/opening";

const opening = useOpeningStore();

function setField(el: unknown) {
  opening.field = el instanceof HTMLTextAreaElement ? el : undefined;
}

function warn(event: BeforeUnloadEvent) {
  if (opening.text) event.preventDefault();
}
onMounted(() => window.addEventListener("beforeunload", warn));
onBeforeUnmount(() => window.removeEventListener("beforeunload", warn));
</script>

<template>
  <section class="opening-document" :aria-label="t('opening.title')" :aria-busy="!opening.error" data-testid="opening-document">
    <p v-if="opening.error" class="comment-error" role="alert">{{ opening.error }} {{ t("opening.textKept") }}</p>
    <p v-else role="status"><span class="opening-spinner" aria-hidden="true" />{{ t("opening.status") }}</p>
    <textarea :ref="setField" class="text-input" rows="2" :value="opening.text" :aria-label="t('opening.textAria')"
      :placeholder="t('opening.placeholder')" data-testid="opening-document-text" v-on="opening.listeners" />
    <div v-if="opening.error" class="admin-actions">
      <button type="button" class="btn btn-primary btn-sm" data-testid="opening-document-retry" @click="opening.retry()">{{ t("common.retry") }}</button>
      <button type="button" class="btn btn-sm" @click="opening.close()">{{ t("opening.discard") }}</button>
    </div>
  </section>
</template>
