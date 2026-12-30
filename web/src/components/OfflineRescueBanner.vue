<script setup lang="ts">
import { AlertTriangle } from "lucide-vue-next";
import { computed, nextTick, ref } from "vue";
import { createDoc, importMarkdownRevision, type DocRecord, type EpochConflict } from "../api/client";
import { t } from "../i18n";
import { useAuthStore } from "../stores/auth";
import { unifiedMarkdownDiff } from "../utils/markdown-diff";

const props = defineProps<{
  conflict: EpochConflict;
  title: string;
  discard: () => Promise<void>;
  openCopy: (slug: string) => Promise<void>;
}>();
const auth = useAuthStore();

const message = computed(() => ({
  ERR_ACCOUNT_CHANGED: t("offline.errAccountChanged"),
  ERR_WRITE_REJECTED: t("offline.errWriteRejected"),
  ERR_EPOCH_STALE: t("offline.errEpochStale"),
  ERR_RESTORE_EPOCH: t("offline.errRestoreEpoch"),
  ERR_WRITE_REVOKED: t("offline.errWriteRevoked"),
})[props.conflict.errorCode]);
const busy = ref(false);
const error = ref("");
const copied = ref(false);
const showMarkdown = ref(false);
const clipboardText = ref("");
const markdownInput = ref<HTMLTextAreaElement | null>(null);
let copy: DocRecord | null = null;
let imported = false;

async function saveCopy() {
  const { localMarkdown } = props.conflict;
  if (auth.user === null || localMarkdown === null) return;
  busy.value = true;
  error.value = "";
  try {
    const title = [...props.title].slice(0, 183).join("");
    copy ??= await createDoc({ title: t("offline.copyTitleSuffix", { title }) });
    if (!imported) {
      await importMarkdownRevision(copy.id, localMarkdown, "edit");
      imported = true;
    }
    await props.openCopy(copy.slug);
  } catch (err) {
    error.value = err instanceof Error ? err.message : t("offline.errSaveCopy");
  } finally {
    busy.value = false;
  }
}

async function copyMarkdown() {
  const { baselineMarkdown, localMarkdown } = props.conflict;
  if (localMarkdown === null) return;
  clipboardText.value = baselineMarkdown === undefined ? localMarkdown : unifiedMarkdownDiff(baselineMarkdown, localMarkdown);
  try {
    if (!navigator.clipboard) throw new Error("Clipboard unavailable");
    await navigator.clipboard.writeText(clipboardText.value);
    copied.value = true;
  } catch {
    showMarkdown.value = true;
    await nextTick();
    markdownInput.value?.focus();
    markdownInput.value?.select();
    if (document.execCommand("copy")) {
      copied.value = true;
      showMarkdown.value = false;
    }
  }
}

async function discard() {
  if (!window.confirm(t("offline.confirmDiscard"))) return;
  busy.value = true;
  error.value = "";
  try {
    await props.discard();
  } catch (err) {
    error.value = err instanceof Error ? err.message : t("offline.errReload");
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="rescue-banner" data-testid="offline-rescue-banner" :aria-label="t('offline.ariaLabel')">
    <p class="rescue-message" role="status">
      <AlertTriangle :size="17" />
      <span><strong>{{ t("offline.attention") }}</strong> {{ message }}</span>
    </p>
    <div class="rescue-actions">
      <button v-if="auth.user !== null && conflict.errorCode !== 'ERR_ACCOUNT_CHANGED'"  type="button" class="btn btn-primary" :disabled="busy || conflict.localMarkdown === null" @click="saveCopy">{{ t("offline.saveCopy") }}</button>
      <button type="button" class="btn" :disabled="busy || conflict.localMarkdown === null" @click="copyMarkdown">{{ copied ? t("common.copied") : t("offline.copyDiff") }}</button>
      <button type="button" class="btn" :disabled="busy" @click="discard">{{ t("offline.discardReload") }}</button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="conflict.localMarkdown === null" role="alert">{{ t("offline.exportFailed") }}</p>
    <p v-else-if="auth.user === null">{{ t("offline.guestHint") }}</p>
    <textarea
      v-if="showMarkdown"
      ref="markdownInput"
      class="text-input"
      readonly
      :aria-label="t('offline.textareaAria')"
      :value="clipboardText"
    />
  </section>
</template>
