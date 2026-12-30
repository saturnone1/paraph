<script setup lang="ts">
import AuthorName from "./AuthorName.vue";
import { computed, ref, watch } from "vue";
import { adminAuditExportUrl, listAdminAuditLogs, type AuditLogEntry } from "../api/client";
import { formatLocalizedDate, t } from "../i18n";
import { localizeAuditAction } from "../i18n/translate-server";
import { isNativeMobile, shareApiDownload } from "../mobile/native";

const entries = ref<AuditLogEntry[]>([]);
const total = ref(0);
const loading = ref(true);
const error = ref("");
const exportError = ref("");
const exporting = ref(false);
const action = ref("");
const docId = ref("");
const actorUserId = ref("");
const appliedFilters = ref({ action: "", docId: "", actorUserId: "" });
const offset = ref(0);
const pageSize = 50;
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const documentIdInvalid = computed(() => invalidUuid(docId.value));
const actorIdInvalid = computed(() => invalidUuid(actorUserId.value));
const filtersInvalid = computed(() => documentIdInvalid.value || actorIdInvalid.value);
const exports = computed(() => (["jsonl", "csv"] as const).map((format) => ({
  label: format.toUpperCase(),
  href: adminAuditExportUrl(format, appliedFilters.value),
  filename: `audit-logs.${format}`,
})));

async function exportNativeAudit(link: (typeof exports.value)[number]) {
  if (filtersInvalid.value || exporting.value) return;
  exporting.value = true;
  exportError.value = "";
  try {
    await shareApiDownload(link.href, link.filename);
  } catch (err) {
    exportError.value = err instanceof Error ? err.message : t("admin.errExportAudit");
  } finally {
    exporting.value = false;
  }
}

function invalidUuid(value: string) {
  const trimmed = value.trim();
  return trimmed !== "" && !uuidPattern.test(trimmed);
}

function applyFilters() {
  if (filtersInvalid.value) return;
  offset.value = 0;
  appliedFilters.value = { action: action.value.trim(), docId: docId.value.trim(), actorUserId: actorUserId.value.trim() };
}

watch([appliedFilters, offset], async ([filters, start], _, onCleanup) => {
  let current = true;
  onCleanup(() => { current = false; });
  error.value = "";
  loading.value = true;
  try {
    const page = await listAdminAuditLogs({ ...filters, limit: pageSize, offset: start });
    if (current) {
      entries.value = page.items;
      total.value = page.total;
    }
  } catch (err) {
    if (current) {
      entries.value = [];
      total.value = 0;
      error.value = err instanceof Error ? err.message : t("admin.errLoadAudit");
    }
  } finally {
    if (current) loading.value = false;
  }
}, { immediate: true });

function formatDate(iso: string) {
  return formatLocalizedDate(iso, { dateStyle: "medium", timeStyle: "medium" });
}
</script>

<template>
  <section class="admin-card">
    <form class="admin-filter-bar" @submit.prevent="applyFilters">
      <label class="admin-field">{{ t("admin.action") }}<input v-model="action" class="text-input" type="text" :placeholder="t('admin.actionPlaceholder')" /></label>
      <label class="admin-field">{{ t("admin.documentId") }}
        <input v-model="docId" class="text-input" type="text"
          :aria-invalid="documentIdInvalid" :aria-describedby="documentIdInvalid ? 'audit-doc-id-error' : undefined" />
        <span v-if="documentIdInvalid" id="audit-doc-id-error" class="admin-filter-error">{{ t("admin.invalidDocUuid") }}</span>
      </label>
      <label class="admin-field">{{ t("admin.actorUserId") }}
        <input v-model="actorUserId" class="text-input" type="text"
          :aria-invalid="actorIdInvalid" :aria-describedby="actorIdInvalid ? 'audit-actor-id-error' : undefined" />
        <span v-if="actorIdInvalid" id="audit-actor-id-error" class="admin-filter-error">{{ t("admin.invalidActorUuid") }}</span>
      </label>
      <button type="submit" class="btn" :disabled="loading || filtersInvalid">{{ t("admin.applyFilters") }}</button>
    </form>
    <div class="admin-actions">
      <template v-for="link in exports" :key="link.label">
        <button v-if="isNativeMobile()" type="button" class="btn btn-sm"
          :disabled="filtersInvalid || exporting" @click="exportNativeAudit(link)">{{ t("admin.downloadFormat", { format: link.label }) }}</button>
        <a v-else :href="filtersInvalid ? undefined : link.href"
          :aria-disabled="filtersInvalid || undefined" class="btn btn-sm" download>{{ t("admin.downloadFormat", { format: link.label }) }}</a>
      </template>
    </div>
    <p v-if="exportError" class="docs-error-banner" role="alert">{{ exportError }}</p>
    <p v-if="error" class="docs-error-banner" role="alert">{{ error }}</p>
    <p v-if="loading" class="admin-muted" role="status">{{ t("admin.loadingAudit") }}</p>
    <p v-else-if="!entries.length && !error" class="admin-muted">{{ t("admin.noMatchingEvents") }}</p>
    <div v-if="entries.length" class="admin-table-wrap" :aria-busy="loading">
      <table class="admin-table">
        <thead><tr><th>{{ t("share.colTime") }}</th><th>{{ t("share.colAction") }}</th><th>{{ t("share.colActor") }}</th><th>{{ t("admin.documentId") }}</th><th>{{ t("share.colDetails") }}</th></tr></thead>
        <tbody>
          <tr v-for="entry in entries" :key="entry.id">
            <td class="tabular" :data-label="t('share.colTime')"><time :datetime="entry.occurredAt">{{ formatDate(entry.occurredAt) }}</time></td>
            <td :data-label="t('share.colAction')">
              <span class="audit-action-label" :title="entry.action">{{ localizeAuditAction(entry.action) }}</span>
              <code v-if="localizeAuditAction(entry.action) !== entry.action" class="audit-action-code">{{ entry.action }}</code>
            </td>
            <td :data-label="t('share.colActor')">
              <AuthorName
                :name="entry.actorDisplayName || entry.actorEmail || entry.actorUserId || (entry.actorLinkId ? t('common.shareLink') : entry.actorAnonId ? t('common.guest') : t('common.system'))"
                :agent="!!entry.actorTokenId"
              />
            </td>
            <td :data-label="t('admin.documentId')"><code v-if="entry.docId">{{ entry.docId }}</code><span v-else class="admin-muted">{{ t("common.none") }}</span></td>
            <td :data-label="t('share.colDetails')">
              <details v-if="Object.keys(entry.metadata).length">
                <summary>{{ t("admin.metadata") }}</summary><pre tabindex="0">{{ JSON.stringify(entry.metadata, null, 2) }}</pre>
              </details>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <nav v-if="total > pageSize" class="admin-pagination" :aria-label="t('admin.auditPagesAria')">
      <button type="button" class="btn btn-sm" :disabled="loading || offset === 0" @click="offset -= pageSize">{{ t("common.previous") }}</button>
      <span class="tabular">{{ t("admin.pageOf", { current: Math.floor(offset / pageSize) + 1, total: Math.ceil(total / pageSize) }) }}</span>
      <button type="button" class="btn btn-sm" :disabled="loading || offset + pageSize >= total" @click="offset += pageSize">{{ t("common.next") }}</button>
    </nav>
  </section>
</template>
