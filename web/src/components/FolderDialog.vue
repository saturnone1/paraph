<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { createFolder, deleteFolder, listFolders, updateDocMeta, updateFolder, type Folder } from "../api/client";
import { t } from "../i18n";

export type FolderAction =
  | { kind: "New folder"; parentId: string | null; teamId: string | null }
  | { kind: "Rename folder" | "Move folder" | "Delete folder"; folder: Folder }
  | { kind: "Move to folder"; docId: string; folderId: string | null; teamId: string | null; ownerId?: string };

const props = defineProps<{ action: FolderAction }>();
const emit = defineEmits<{ close: []; saved: [] }>();
const dialog = ref<HTMLDialogElement>();
const action = props.action;
const folders = ref<Folder[]>([]);
const name = ref(action.kind === "Rename folder" ? action.folder.name : "");
const destination = ref((action.kind === "Move folder" ? action.folder.parentId : action.kind === "Move to folder" ? action.folderId : null) ?? "");
const moving = action.kind === "Move folder" || action.kind === "Move to folder";
const dialogTitle = computed(() => {
  switch (action.kind) {
    case "New folder": return t("folder.newFolder");
    case "Rename folder": return t("folder.renameFolder");
    case "Move folder": return t("folder.moveFolder");
    case "Delete folder": return t("folder.deleteTitle", { name: action.folder.name });
    case "Move to folder": return t("folder.moveToFolder");
  }
});
const busy = ref(false);
const loading = ref(moving);
const error = ref("");
const choices = computed(() => {
  const byId = new Map(folders.value.map(folder => [folder.id, folder]));
  return folders.value.flatMap(folder => {
    const path: string[] = [];
    let node: Folder | undefined = folder;
    while (node) {
      if (action.kind === "Move folder" && node.id === action.folder.id) return [];
      path.unshift(node.name);
      node = node.parentId ? byId.get(node.parentId) : undefined;
    }
    return [{ id: folder.id, path: path.join(" / ") }];
  }).sort((a, b) => a.path.localeCompare(b.path));
});
onMounted(async () => {
  dialog.value?.showModal();
  if (!moving) return;
  try {
    const team = "folder" in action ? action.folder.teamId : action.teamId;
    folders.value = (await listFolders(team ?? undefined)).filter(f => f.teamId === team &&
      (team || action.kind !== "Move to folder" || f.ownerId === action.ownerId));
  } catch (err) { error.value = err instanceof Error ? err.message : String(err); }
  finally { loading.value = false; }
});
// Closing the dialog returns focus to the control that opened it. Removing it from the page does not.
onBeforeUnmount(() => dialog.value?.close());
async function save() {
  if (busy.value || loading.value) return;
  const active = document.activeElement;
  busy.value = true;
  error.value = "";
  try {
    switch (action.kind) {
      case "New folder": await createFolder({ name: name.value, parentId: action.parentId, teamId: action.teamId }); break;
      case "Rename folder": await updateFolder(action.folder.id, { name: name.value }); break;
      case "Move folder": await updateFolder(action.folder.id, { parentId: destination.value || null }); break;
      case "Delete folder": await deleteFolder(action.folder.id); break;
      case "Move to folder": await updateDocMeta(action.docId, { folderId: destination.value || null }); break;
    }
    emit("saved");
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
    // Saving disables the buttons, which drops the focus.
    busy.value = false;
    await nextTick();
    if (active instanceof HTMLElement) active.focus();
  } finally { busy.value = false; }
}
</script>
<template>
  <Teleport to="body">
    <dialog ref="dialog" aria-labelledby="folder-dialog-title" class="folder-dialog" @cancel.prevent="!busy && emit('close')">
      <form @submit.prevent="save">
        <h2 id="folder-dialog-title">{{ dialogTitle }}</h2>
        <p v-if="action.kind === 'Delete folder'">{{ t("folder.deleteWarning") }}</p>
        <label v-if="action.kind === 'New folder' || action.kind === 'Rename folder'" class="folder-field">
          <span>{{ t("folder.folderNameAria") }}</span>
          <input v-model.trim="name" :placeholder="t('folder.folderNamePlaceholder')" autofocus maxlength="120" required>
        </label>
        <label v-if="moving" class="folder-field">
          <span>{{ t("folder.destinationAria") }}</span>
          <select v-model="destination" :aria-busy="loading">
            <option value="">{{ t("folder.spaceRoot") }}</option>
            <option v-if="loading && destination" :value="destination">{{ t("common.loading") }}</option>
            <option v-for="choice in choices" :key="choice.id" :value="choice.id">{{ choice.path }}</option>
          </select>
        </label>
        <p v-if="error" class="comment-error" role="alert">{{ error }}</p>
        <footer><button type="button" class="btn" :disabled="busy" @click="emit('close')">{{ t("common.cancel") }}</button>
          <button class="btn btn-primary" :disabled="busy || loading || ((action.kind === 'New folder' || action.kind === 'Rename folder') && !name.trim())">{{ action.kind === 'Delete folder' ? t('common.delete') : moving ? t('folder.move') : t('common.save') }}</button></footer>
      </form>
    </dialog>
  </Teleport>
</template>
<style scoped>
.folder-dialog { margin: auto; padding: 24px; border: 1px solid var(--border-subtle); border-radius: var(--r-lg); color: var(--ink-primary); background: var(--bg-surface); width: min(360px, 92vw); }
.folder-dialog::backdrop { background: var(--bg-scrim); }
form { display: grid; gap: 16px; }
h2 { margin: 0; font-size: 16px; }
.folder-field { display: grid; gap: 6px; font-size: 12.5px; font-weight: 600; color: var(--ink-secondary); }
input, select { padding: 8px 10px; width: 100%; background: var(--bg-page); border: 1px solid var(--border-strong); border-radius: var(--r-sm); color: var(--ink-primary); font-weight: 400; }
footer { display: flex; gap: 8px; justify-content: flex-end; }
</style>
