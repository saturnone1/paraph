<script setup lang="ts">
import { LayoutTemplate, X } from "lucide-vue-next";
import { DialogClose, DialogContent, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from "reka-ui";
import { computed, ref, watch } from "vue";
import { ApiClientError, createDoc, deleteTemplate, importMarkdownRevision, listTemplates, type TemplateItem } from "../api/client";
import { locale, t } from "../i18n";
import { localizeBuiltinTemplate } from "../i18n/translate-server";
import { useAuthStore } from "../stores/auth";
import { useOpeningStore } from "../stores/opening";
import { useTeamsStore } from "../stores/teams";
import { teamLabel } from "../utils/teams";

const props = defineProps<{ initialTeamId?: string; returnFocus: HTMLElement | null }>();
const emit = defineEmits<{ close: [] }>();
const auth = useAuthStore();
const teams = useTeamsStore();
const opening = useOpeningStore();
const open = ref(true);
const teamId = ref(props.initialTeamId ?? "");
const categories = computed(() => [
  { id: "All", label: t("templates.catAll") },
  { id: "Engineering", label: t("templates.catEngineering") },
  { id: "Meetings", label: t("templates.catMeetings") },
  { id: "Operations", label: t("templates.catOperations") },
  { id: "Custom", label: t("templates.catCustom") },
]);
const category = ref("All");
const items = ref<TemplateItem[]>([]);
const localizedItems = computed(() => items.value.map((item) => localizeBuiltinTemplate(item)));
const selectedId = ref("");
const title = ref("");
const confirming = ref(false);
const loading = ref(false);
const busy = ref(false);
const creating = ref(false);
const listError = ref("");
const actionError = ref("");
const teamsError = ref("");
const reload = ref(0);
let destination: string | undefined;

const visible = computed(() => localizedItems.value.filter((item) =>
  category.value === "All" ||
  (category.value === "Custom" ? !item.builtin : item.category.toLowerCase() === category.value.toLowerCase())));
const selected = computed(() => {
  const list = visible.value;
  return list.find((item) => item.id === selectedId.value) ?? list[0];
});
const canDelete = computed(() => {
  const item = selected.value;
  const user = auth.user;
  return !!item && !item.builtin && !!user && (user.isInstanceAdmin || item.createdBy === user.id);
});

if (auth.authenticated) {
  void teams.refresh().catch(() => { teamsError.value = t("exportImport.errLoadTeams"); });
}

watch([teamId, reload], async ([id], _, onCleanup) => {
  let current = true;
  onCleanup(() => { current = false; });
  loading.value = true;
  listError.value = "";
  items.value = [];
  selectedId.value = "";
  try {
    const templates = await listTemplates(id || undefined);
    if (current) items.value = templates;
  } catch (err) {
    if (current) {
      listError.value = err instanceof ApiClientError &&
        (err.status === 404 || err.status === 405 || err.code === "INVALID_RESPONSE")
        ? t("templates.unavailable")
        : t("templates.errLoad");
    }
  } finally {
    if (current) loading.value = false;
  }
}, { immediate: true });

watch([selected, category], () => {
  confirming.value = false;
  actionError.value = "";
});

async function removeTemplate() {
  const item = selected.value;
  if (!item || !canDelete.value || busy.value) return;
  if (!confirming.value) {
    confirming.value = true;
    return;
  }
  busy.value = true;
  actionError.value = "";
  try {
    await deleteTemplate(item.id);
    items.value = items.value.filter((entry) => entry.id !== item.id);
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : t("templates.errDelete");
  } finally {
    busy.value = false;
  }
}

async function createFromTemplate() {
  const item = selected.value;
  if (!item || busy.value || confirming.value) return;
  busy.value = true;
  creating.value = true;
  actionError.value = "";
  try {
    const defaultTitle = item.id === "builtin:blank" ? t("common.untitled") : item.name;
    const useLocalizedBuiltinBody =
      locale.value === "ko" && item.builtin && item.id !== "builtin:blank" && item.bodyMd.trim().length > 0;
    const doc = await createDoc({
      templateId: useLocalizedBuiltinBody ? undefined : item.id,
      title: title.value.trim() || defaultTitle,
      teamId: teamId.value || undefined,
    });
    if (useLocalizedBuiltinBody) {
      try {
        await importMarkdownRevision(doc.id, item.bodyMd, "edit");
      } catch {
        // Keep the created document even if localized template seeding fails transiently.
      }
    }
    destination = doc.slug;
    open.value = false;
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : t("templates.errCreate");
  } finally {
    creating.value = false;
    busy.value = false;
  }
}

function closeFocus(event: Event) {
  event.preventDefault();
  emit("close");
  const slug = destination;
  if (slug) void opening.open(async () => slug).catch(() => undefined); // The router reports a page that fails to load.
  else if (props.returnFocus?.isConnected) props.returnFocus.focus();
}
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="editorial-dialog-overlay" />
      <DialogContent class="editorial-dialog template-picker" data-testid="template-picker-dialog"
        :aria-describedby="undefined" @close-auto-focus="closeFocus"
        @escape-key-down="(event) => busy && event.preventDefault()"
        @interact-outside="(event) => busy && event.preventDefault()">
        <header class="editorial-dialog-header">
          <DialogTitle><LayoutTemplate :size="18" /> {{ t("templates.title") }}</DialogTitle>
          <DialogClose as-child>
            <button type="button" class="btn btn-ghost btn-icon" :aria-label="t('templates.closeAria')" :disabled="busy"><X :size="17" /></button>
          </DialogClose>
        </header>
        <form @submit.prevent="createFromTemplate">
          <div class="template-fields">
            <label>{{ t("templates.documentTitle") }} <input v-model="title" class="text-input" :placeholder="t('common.optional')" maxlength="200" :disabled="busy" /></label>
            <label v-if="teams.mine.length || initialTeamId">
              {{ t("templates.space") }}
              <select v-model="teamId" class="text-input" :disabled="busy">
                <option value="">{{ t("common.personal") }}</option>
                <option v-if="initialTeamId && !teams.mine.some((team) => team.id === initialTeamId)" :value="initialTeamId">{{ t("exportImport.currentTeam") }}</option>
                <option v-for="team in teams.mine" :key="team.id" :value="team.id">{{ teamLabel(team, teams.mine) }}</option>
              </select>
            </label>
          </div>
          <p v-if="teamsError" role="status">{{ teamsError }}</p>
          <div class="template-filters" role="group" :aria-label="t('templates.categoryAria')">
            <button v-for="filter in categories" :key="filter.id" type="button" class="tag-chip"
              :class="{ active: category === filter.id }" :aria-pressed="category === filter.id" :disabled="busy"
              @click="category = filter.id">{{ filter.label }}</button>
          </div>
          <p v-if="loading" role="status">{{ t("templates.loading") }}</p>
          <p v-else-if="listError" role="alert">
            {{ listError }} <button type="button" class="btn btn-sm" @click="reload++">{{ t("common.retry") }}</button>
          </p>
          <div v-else-if="selected" class="template-choices">
            <div class="template-list" role="group" :aria-label="t('templates.templatesAria')">
              <button v-for="item in visible" :key="item.id" type="button" class="btn btn-ghost"
                :aria-pressed="item.id === selected.id" :disabled="busy" @click="selectedId = item.id">
                {{ item.name }}
                <small v-if="item.teamName">{{ item.teamName }}</small>
              </button>
            </div>
            <section class="template-preview" :aria-label="t('templates.previewAria')">
              <h3>{{ selected.name }}</h3>
              <p v-if="selected.description">{{ selected.description }}</p>
              <pre v-if="selected.bodyMd">{{ selected.bodyMd.slice(0, 1200) }}{{ selected.bodyMd.length > 1200 ? "…" : "" }}</pre>
            </section>
          </div>
          <p v-else role="status">{{ t("templates.noInCategory") }}</p>
          <p v-if="actionError" class="comment-error" role="alert">{{ actionError }}</p>
          <footer class="editorial-dialog-actions">
            <button v-if="canDelete" type="button" class="btn btn-ghost template-delete" :disabled="busy" @click="removeTemplate">
              {{ confirming ? t("common.confirmDelete") : t("templates.deleteTemplate") }}
            </button>
            <button v-if="confirming" type="button" class="btn" :disabled="busy" @click="confirming = false">{{ t("common.cancel") }}</button>
            <button type="submit" class="btn btn-primary" :disabled="!selected || busy || confirming">{{ creating ? t("share.creating") : t("templates.createDocument") }}</button>
          </footer>
        </form>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
