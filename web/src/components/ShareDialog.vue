<script setup lang="ts">
import AuthorName from "./AuthorName.vue";
import { isNativeMobile, nativeShare, shareApiDownload } from "../mobile/native";
import { initialsFor, slotClass } from "../utils/presentation";
import type { DocRole } from "loro-prosemirror";
import {
  Check,
  Copy,
  Download,
  Share2,
  Link2,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-vue-next";
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  TabsContent,
  TabsList,
  TabsRoot,
  TabsTrigger,
} from "reka-ui";
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import {
  addDocMember,
  ApiClientError,
  type AuditLogEntry,
  type CreatedShareLinkResponse,
  createShareLink,
  docAuditExportUrl,
  type DocMemberRecord,
  listDocAuditLogs,
  listDocMembers,
  listShareLinks,
  removeDocMember,
  revokeShareLink,
  searchUsers,
  type ShareLinkRecord,
  type ShareLinkRole,
  updateDocMemberRole,
  type UserRecord,
} from "../api/client";
import { formatLocalizedDate, roleLabel, t } from "../i18n";
import { localizeAuditAction, localizeSystemName } from "../i18n/translate-server";
import { useAuthStore } from "../stores/auth";
import ShareTeamsSection from "./ShareTeamsSection.vue";

const props = defineProps<{
  open: boolean;
  docId: string;
  docTitle: string;
  canManage: boolean;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
}>();

const auth = useAuthStore();

const activeTab = ref<"people" | "audit">("people");
const errorMessage = ref<string | null>(null);

const members = ref<DocMemberRecord[]>([]);
const loadingMembers = ref<boolean>(false);

const inviteInput = ref<string>("");
const inviteRole = ref<ShareLinkRole>("suggest");
const selectedUserId = ref<string | null>(null);
const userSuggestions = ref<UserRecord[]>([]);
const suggestionsOpen = ref<boolean>(false);
const activeSuggestion = ref(-1);
const inviteField = ref<HTMLInputElement>();
const addingMember = ref<boolean>(false);
const busyMemberUserId = ref<string | null>(null);

const shareLinks = ref<ShareLinkRecord[]>([]);
const loadingLinks = ref<boolean>(false);
const showNewLinkForm = ref<boolean>(false);
const newLinkLabel = ref<string>("");
const newLinkRole = ref<ShareLinkRole>("view");
const newLinkExpiry = ref<"1h" | "24h" | "7d" | "30d" | "never">("7d");
const newLinkRequireLogin = ref<boolean>(false);
const newLinkPassword = ref<string>("");
const creatingLink = ref<boolean>(false);
const revokingLinkId = ref<string | null>(null);
const createdLink = ref<CreatedShareLinkResponse | null>(null);
const copiedCreatedLink = ref<boolean>(false);

const auditItems = ref<AuditLogEntry[]>([]);
const auditTotal = ref<number>(0);
const loadingAudit = ref<boolean>(false);

let searchTimer: ReturnType<typeof setTimeout> | null = null;
let searchSeq = 0;
let dialogSessionSeq = 0;
let peopleLinksSeq = 0;
let auditSeq = 0;
let isMounted = true;
let copiedTimer: ReturnType<typeof setTimeout> | null = null;

const activeShareLinks = computed(() =>
  shareLinks.value.filter((link) => link.revokedAt === null),
);

const auditExports = computed(() => (["jsonl", "csv"] as const).map((format) => ({
  format,
  href: props.docId ? docAuditExportUrl(props.docId, format) : "#",
  filename: `audit-logs.${format}`,
})));
const exportingAudit = ref(false);

async function exportNativeAudit(href: string, filename: string) {
  if (!isNativeMobile() || !props.docId || exportingAudit.value) return;
  const docId = props.docId;
  const sequence = dialogSessionSeq;
  exportingAudit.value = true;
  errorMessage.value = null;
  try {
    await shareApiDownload(href, filename);
  } catch (error) {
    if (isActiveForDoc(docId, sequence)) errorMessage.value = formatError(error);
  } finally {
    exportingAudit.value = false;
  }
}

function formatError(err: unknown): string {
  if (err instanceof ApiClientError) {
    return err.message;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return t("share.requestFailed");
}

function formatRoleLabel(role: DocRole): string {
  return roleLabel(role);
}

function formatTimestamp(iso: string): string {
  return formatLocalizedDate(iso, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function formatExpiry(expiresAt: string | null): string {
  if (!expiresAt) {
    return t("share.neverExpires");
  }
  const parsed = Date.parse(expiresAt);
  if (Number.isNaN(parsed)) {
    return expiresAt;
  }
  const diffMs = parsed - Date.now();
  if (diffMs <= 0) {
    return t("share.expired");
  }
  const diffMins = Math.ceil(diffMs / 60_000);
  if (diffMins < 60) {
    return t("share.expiresInMins", { count: diffMins });
  }
  const diffHours = Math.ceil(diffMins / 60);
  if (diffHours <= 48) {
    return t("share.expiresInHours", { count: diffHours });
  }
  const diffDays = Math.ceil(diffHours / 24);
  return t("share.expiresInDays", { count: diffDays });
}

function formatAuditActor(entry: AuditLogEntry): string {
  if (entry.actorDisplayName) {
    return entry.actorDisplayName;
  }
  if (entry.actorEmail) {
    return entry.actorEmail;
  }
  if (entry.actorAnonId) {
    return t("share.guestWithId", { id: entry.actorAnonId.slice(0, 8) });
  }
  if (entry.actorLinkId) {
    return t("common.shareLink");
  }
  return t("common.system");
}

function formatAuditDetails(entry: AuditLogEntry): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(entry.metadata)) {
    if (value === null || value === undefined || value === "") {
      continue;
    }
    const rendered =
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
        ? String(value)
        : JSON.stringify(value);
    parts.push(`${key}: ${rendered}`);
  }
  return parts.join(" · ");
}

function expiryOptionToSecs(
  choice: "1h" | "24h" | "7d" | "30d" | "never",
): number | undefined {
  switch (choice) {
    case "1h":
      return 3600;
    case "24h":
      return 86_400;
    case "7d":
      return 7 * 86_400;
    case "30d":
      return 30 * 86_400;
    case "never":
      return undefined;
  }
}

function isActiveForDoc(targetDocId: string, sessionSeq: number): boolean {
  return isMounted && props.open && props.docId === targetDocId && sessionSeq === dialogSessionSeq;
}

async function loadPeopleAndLinks(): Promise<void> {
  const targetDocId = props.docId;
  const sessionSeq = dialogSessionSeq;
  if (!targetDocId) {
    return;
  }
  const seq = ++peopleLinksSeq;
  errorMessage.value = null;
  loadingMembers.value = true;
  loadingLinks.value = props.canManage;

  try {
    const [loadedMembers, loadedLinks] = await Promise.all([
      listDocMembers(targetDocId),
      props.canManage ? listShareLinks(targetDocId) : Promise.resolve([]),
    ]);
    if (!isActiveForDoc(targetDocId, sessionSeq) || seq !== peopleLinksSeq) {
      return;
    }
    members.value = loadedMembers;
    shareLinks.value = loadedLinks;
  } catch (err) {
    if (!isActiveForDoc(targetDocId, sessionSeq) || seq !== peopleLinksSeq) {
      return;
    }
    errorMessage.value = formatError(err);
  } finally {
    if (isActiveForDoc(targetDocId, sessionSeq) && seq === peopleLinksSeq) {
      loadingMembers.value = false;
      loadingLinks.value = false;
    }
  }
}

async function loadAuditLogs(): Promise<void> {
  const targetDocId = props.docId;
  const sessionSeq = dialogSessionSeq;
  if (!targetDocId || !props.canManage) {
    return;
  }
  const seq = ++auditSeq;
  loadingAudit.value = true;
  errorMessage.value = null;
  try {
    const page = await listDocAuditLogs(targetDocId, { limit: 100 });
    if (!isActiveForDoc(targetDocId, sessionSeq) || seq !== auditSeq) {
      return;
    }
    auditItems.value = page.items;
    auditTotal.value = page.total;
  } catch (err) {
    if (!isActiveForDoc(targetDocId, sessionSeq) || seq !== auditSeq) {
      return;
    }
    errorMessage.value = formatError(err);
  } finally {
    if (isActiveForDoc(targetDocId, sessionSeq) && seq === auditSeq) {
      loadingAudit.value = false;
    }
  }
}

function handleInviteInput(): void {
  const seq = ++searchSeq;
  selectedUserId.value = null;
  const query = inviteInput.value.trim();
  if (searchTimer !== null) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
  userSuggestions.value = [];
  suggestionsOpen.value = false;
  activeSuggestion.value = -1;
  if (query.length === 0) {
    return;
  }
  const targetDocId = props.docId;
  const sessionSeq = dialogSessionSeq;
  searchTimer = setTimeout(() => {
    searchTimer = null;
    if (isActiveForDoc(targetDocId, sessionSeq) && seq === searchSeq) {
      void runUserSearch(query, targetDocId, sessionSeq, seq);
    }
  }, 150);
}

async function runUserSearch(
  query: string,
  targetDocId: string,
  sessionSeq: number,
  seq: number,
): Promise<void> {
  try {
    const found = await searchUsers(query, 8);
    if (!isActiveForDoc(targetDocId, sessionSeq) || seq !== searchSeq) {
      return;
    }
    const existingIds = new Set(members.value.map((m) => m.userId));
    userSuggestions.value = found.filter((u) => !existingIds.has(u.id));
    activeSuggestion.value = -1;
    suggestionsOpen.value = userSuggestions.value.length > 0 && document.activeElement === inviteField.value;
  } catch {
    if (isActiveForDoc(targetDocId, sessionSeq) && seq === searchSeq) {
      userSuggestions.value = [];
      suggestionsOpen.value = false;
    }
  }
}

function selectSuggestedUser(user: UserRecord): void {
  searchSeq += 1;
  selectedUserId.value = user.id;
  inviteInput.value = user.email;
  suggestionsOpen.value = false;
  userSuggestions.value = [];
}

function showSuggestions(users: UserRecord[]): void {
  userSuggestions.value = users;
  activeSuggestion.value = -1;
  inviteField.value?.focus();
  suggestionsOpen.value = true;
}

function moveSuggestion(step: 1 | -1): void {
  const count = userSuggestions.value.length;
  if (count === 0) return;
  suggestionsOpen.value = true;
  activeSuggestion.value = activeSuggestion.value < 0
    ? (step > 0 ? 0 : count - 1)
    : (activeSuggestion.value + step + count) % count;
  void nextTick(() => document.getElementById(`share-user-${activeSuggestion.value}`)?.scrollIntoView({ block: "nearest" }));
}

function handleInviteKeydown(event: KeyboardEvent): void {
  if (event.isComposing) return;
  if (event.key === "ArrowDown") moveSuggestion(1);
  else if (event.key === "ArrowUp") moveSuggestion(-1);
  else if (event.key === "Enter" && suggestionsOpen.value) {
    const user = userSuggestions.value[activeSuggestion.value];
    if (!user) return;
    selectSuggestedUser(user);
  } else return;
  event.preventDefault();
}

function handleDialogEscape(event: KeyboardEvent): void {
  if (!suggestionsOpen.value && !event.isComposing) return;
  event.preventDefault();
  suggestionsOpen.value = false;
}

/** Finds the person the typed text names. Reports why and returns null when it is not exactly one. */
async function resolveInvitee(raw: string, isCurrent: () => boolean): Promise<{ userId: string } | { email: string } | null> {
  if (selectedUserId.value) return { userId: selectedUserId.value };
  if (/^[^\s@]+@[^\s@]+$/.test(raw)) return { email: raw };
  const found = await searchUsers(raw, 20);
  if (!isCurrent()) return null;
  const key = (name: string) => name.normalize("NFC").trim().toLocaleLowerCase();
  const exact = found.filter((user) =>
    [user.displayName, localizeSystemName(user.displayName)].some((name) => key(name) === key(raw)));
  const isMember = (user: UserRecord) => members.value.some((member) => member.userId === user.id);
  const named = exact.length > 0 ? exact : found;
  const candidates = named.filter((user) => !isMember(user));
  if (exact.length === 1 && candidates[0]) return { userId: candidates[0].id };
  if (candidates.length > 0) {
    errorMessage.value = t("share.chooseFromList");
    showSuggestions(candidates);
  } else if (named.length > 0) {
    errorMessage.value = t("share.alreadyMember", { name: named.map((user) => localizeSystemName(user.displayName)).join(", ") });
  } else {
    errorMessage.value = t("share.userNotFound", { name: raw });
  }
  return null;
}

async function handleAddMember(): Promise<void> {
  const targetDocId = props.docId;
  const sessionSeq = dialogSessionSeq;
  if (!targetDocId || !props.canManage || addingMember.value) {
    return;
  }
  const raw = inviteInput.value.trim();
  if (raw.length === 0 && !selectedUserId.value) {
    return;
  }
  addingMember.value = true;
  errorMessage.value = null;
  suggestionsOpen.value = false;
  try {
    // A search still under way must not replace what this one finds.
    const seq = ++searchSeq;
    const invitee = await resolveInvitee(raw, () => isActiveForDoc(targetDocId, sessionSeq) && seq === searchSeq);
    if (!invitee) return;
    await addDocMember(targetDocId, { ...invitee, role: inviteRole.value });
    if (!isActiveForDoc(targetDocId, sessionSeq)) {
      return;
    }
    searchSeq += 1;
    inviteInput.value = "";
    selectedUserId.value = null;
    userSuggestions.value = [];
    await loadPeopleAndLinks();
  } catch (err) {
    if (isActiveForDoc(targetDocId, sessionSeq)) {
      errorMessage.value = formatError(err);
    }
  } finally {
    if (isActiveForDoc(targetDocId, sessionSeq)) {
      addingMember.value = false;
    }
  }
}

function isAssignableMemberRole(val: string): val is ShareLinkRole {
  return (
    val === "view" ||
    val === "comment" ||
    val === "suggest" ||
    val === "edit"
  );
}

async function handleMemberRoleChange(
  member: DocMemberRecord,
  event: Event,
): Promise<void> {
  const targetDocId = props.docId;
  const sessionSeq = dialogSessionSeq;
  if (!targetDocId || !props.canManage || busyMemberUserId.value !== null) {
    return;
  }
  const target = event.target;
  if (!(target instanceof HTMLSelectElement)) {
    return;
  }
  const nextRole = target.value;
  if (!isAssignableMemberRole(nextRole) || nextRole === member.role) {
    return;
  }
  busyMemberUserId.value = member.userId;
  errorMessage.value = null;
  try {
    const updated = await updateDocMemberRole(
      targetDocId,
      member.userId,
      nextRole,
    );
    if (!isActiveForDoc(targetDocId, sessionSeq)) {
      return;
    }
    members.value = members.value.map((item) =>
      item.userId === updated.userId ? updated : item,
    );
  } catch (err) {
    if (isActiveForDoc(targetDocId, sessionSeq)) {
      target.value = member.role;
      errorMessage.value = formatError(err);
    }
  } finally {
    if (isActiveForDoc(targetDocId, sessionSeq)) {
      busyMemberUserId.value = null;
    }
  }
}

async function handleRemoveMember(member: DocMemberRecord): Promise<void> {
  const targetDocId = props.docId;
  const sessionSeq = dialogSessionSeq;
  if (!targetDocId || !props.canManage || busyMemberUserId.value !== null) {
    return;
  }
  busyMemberUserId.value = member.userId;
  errorMessage.value = null;
  try {
    await removeDocMember(targetDocId, member.userId);
    if (!isActiveForDoc(targetDocId, sessionSeq)) {
      return;
    }
    members.value = members.value.filter(
      (item) => item.userId !== member.userId,
    );
  } catch (err) {
    if (isActiveForDoc(targetDocId, sessionSeq)) {
      errorMessage.value = formatError(err);
    }
  } finally {
    if (isActiveForDoc(targetDocId, sessionSeq)) {
      busyMemberUserId.value = null;
    }
  }
}

function toggleNewLinkForm(): void {
  showNewLinkForm.value = !showNewLinkForm.value;
  errorMessage.value = null;
}

async function handleCreateShareLink(): Promise<void> {
  const targetDocId = props.docId;
  const sessionSeq = dialogSessionSeq;
  if (!targetDocId || !props.canManage || creatingLink.value) {
    return;
  }
  creatingLink.value = true;
  errorMessage.value = null;
  try {
    const expiresInSecs = expiryOptionToSecs(newLinkExpiry.value);
    const created = await createShareLink(targetDocId, {
      label: newLinkLabel.value.trim(),
      role: newLinkRole.value,
      requireLogin: auth.oidcEnabled && newLinkRequireLogin.value,
      password:
        newLinkPassword.value.length > 0 ? newLinkPassword.value : undefined,
      expiresInSecs,
    });
    if (!isActiveForDoc(targetDocId, sessionSeq)) {
      return;
    }
    createdLink.value = created;
    copiedCreatedLink.value = false;
    showNewLinkForm.value = false;
    newLinkLabel.value = "";
    newLinkPassword.value = "";
    newLinkRequireLogin.value = false;
    await loadPeopleAndLinks();
  } catch (err) {
    if (isActiveForDoc(targetDocId, sessionSeq)) {
      errorMessage.value = formatError(err);
    }
  } finally {
    if (isActiveForDoc(targetDocId, sessionSeq)) {
      creatingLink.value = false;
    }
  }
}

async function handleCopyCreatedLink(): Promise<void> {
  const targetDocId = props.docId;
  const sessionSeq = dialogSessionSeq;
  if (!createdLink.value) {
    return;
  }
  try {
    if (isNativeMobile()) {
      await nativeShare({ title: t("share.shareDocTitle"), url: createdLink.value.url });
      return;
    }
    await navigator.clipboard.writeText(createdLink.value.url);
    if (!isActiveForDoc(targetDocId, sessionSeq)) {
      return;
    }
    copiedCreatedLink.value = true;
    if (copiedTimer !== null) {
      clearTimeout(copiedTimer);
    }
    copiedTimer = setTimeout(() => {
      copiedTimer = null;
      if (isActiveForDoc(targetDocId, sessionSeq)) {
        copiedCreatedLink.value = false;
      }
    }, 2000);
  } catch {
    if (isActiveForDoc(targetDocId, sessionSeq)) {
      errorMessage.value = isNativeMobile() ? t("share.unableToShareLink") : t("share.unableToCopyLink");
    }
  }
}

async function handleRevokeShareLink(link: ShareLinkRecord): Promise<void> {
  const targetDocId = props.docId;
  const sessionSeq = dialogSessionSeq;
  if (!targetDocId || !props.canManage || revokingLinkId.value !== null) {
    return;
  }
  revokingLinkId.value = link.id;
  errorMessage.value = null;
  try {
    await revokeShareLink(targetDocId, link.id);
    if (!isActiveForDoc(targetDocId, sessionSeq)) {
      return;
    }
    if (createdLink.value?.link.id === link.id) {
      createdLink.value = null;
    }
    await loadPeopleAndLinks();
  } catch (err) {
    if (isActiveForDoc(targetDocId, sessionSeq)) {
      errorMessage.value = formatError(err);
    }
  } finally {
    if (isActiveForDoc(targetDocId, sessionSeq)) {
      revokingLinkId.value = null;
    }
  }
}

function handleTabChange(next: string | number): void {
  if (next === "audit") {
    activeTab.value = "audit";
    void loadAuditLogs();
  } else {
    activeTab.value = "people";
  }
}

function resetTransientDialogState(clearLists: boolean): void {
  dialogSessionSeq += 1;
  searchSeq += 1;
  if (searchTimer !== null) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
  if (copiedTimer !== null) {
    clearTimeout(copiedTimer);
    copiedTimer = null;
  }
  loadingMembers.value = false;
  loadingLinks.value = false;
  loadingAudit.value = false;
  addingMember.value = false;
  busyMemberUserId.value = null;
  creatingLink.value = false;
  revokingLinkId.value = null;
  errorMessage.value = null;
  createdLink.value = null;
  copiedCreatedLink.value = false;
  showNewLinkForm.value = false;
  newLinkLabel.value = "";
  newLinkPassword.value = "";
  newLinkRequireLogin.value = false;
  inviteInput.value = "";
  selectedUserId.value = null;
  userSuggestions.value = [];
  suggestionsOpen.value = false;
  if (clearLists) {
    members.value = [];
    shareLinks.value = [];
    auditItems.value = [];
    auditTotal.value = 0;
  }
}

watch(
  () => [props.open, props.docId] as const,
  ([isOpen, nextDocId], prev) => {
    const docChanged = prev !== undefined && prev[1] !== nextDocId;
    if (isOpen) {
      activeTab.value = "people";
      resetTransientDialogState(docChanged);
      if (nextDocId) {
        void loadPeopleAndLinks();
      }
    } else {
      resetTransientDialogState(true);
    }
  },
  { immediate: true, flush: "sync" },
);

onBeforeUnmount(() => {
  isMounted = false;
  dialogSessionSeq += 1;
  if (searchTimer !== null) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
  if (copiedTimer !== null) {
    clearTimeout(copiedTimer);
    copiedTimer = null;
  }
});
</script>

<template>
  <DialogRoot :open="open" @update:open="(val) => emit('update:open', val)">
    <DialogPortal>
      <DialogOverlay class="modal-overlay" />
      <DialogContent
        class="share-dialog"
        data-testid="share-dialog"
        @open-auto-focus.prevent
        @escape-key-down="handleDialogEscape"
      >
        <div class="dialog-head">
          <div class="dialog-head-copy">
            <DialogTitle class="dialog-title">
              {{ t("share.title", { title: docTitle }) }}
            </DialogTitle>
            <DialogDescription class="sr-only">
              {{ t("share.description") }}
            </DialogDescription>
          </div>
          <DialogClose as-child>
            <button
              type="button"
              class="row-action-btn"
              :aria-label="t('common.close')"
              data-testid="btn-close-share"
            >
              <X :size="15" />
            </button>
          </DialogClose>
        </div>

        <TabsRoot
          :model-value="activeTab"
          class="share-tabs-root"
          @update:model-value="handleTabChange"
        >
          <TabsList v-if="canManage" class="share-tabs-list" :aria-label="t('share.sectionsAria')">
            <TabsTrigger
              value="people"
              class="share-tab-trigger"
              data-testid="share-tab-people"
            >
              {{ t("share.peopleAndLinks") }}
            </TabsTrigger>
            <TabsTrigger
              v-if="canManage"
              value="audit"
              class="share-tab-trigger"
              data-testid="share-tab-audit"
            >
              {{ t("share.auditLog") }}
            </TabsTrigger>
          </TabsList>

          <div
            v-if="errorMessage"
            class="share-error-bar"
            role="alert"
            data-testid="share-dialog-error"
          >
            <span>{{ errorMessage }}</span>
            <button
              type="button"
              class="row-action-btn"
              :aria-label="t('common.dismissError')"
              @click="errorMessage = null"
            >
              <X :size="13" />
            </button>
          </div>

          <TabsContent value="people" class="share-tab-panel">
            <div v-if="canManage" class="dialog-section">
              <div class="sec-heading">
                <span>{{ t("share.invitePeople") }}</span>
              </div>
              <form class="invite-bar" @submit.prevent="handleAddMember">
                <div class="invite-input-wrap">
                  <input
                    ref="inviteField"
                    v-model="inviteInput"
                    type="text"
                    role="combobox"
                    aria-autocomplete="list"
                    :aria-expanded="suggestionsOpen && userSuggestions.length > 0"
                    aria-controls="share-user-options"
                    :aria-activedescendant="suggestionsOpen && activeSuggestion >= 0 ? `share-user-${activeSuggestion}` : undefined"
                    class="text-input"
                    :placeholder="t('share.invitePlaceholder')"
                    :aria-label="t('share.inviteAria')"
                    autocomplete="off"
                    data-testid="share-invite-input"
                    @input="handleInviteInput"
                    @focus="suggestionsOpen = userSuggestions.length > 0"
                    @blur="suggestionsOpen = false"
                    @keydown="handleInviteKeydown"
                  />
                  <div
                    v-if="suggestionsOpen && userSuggestions.length > 0"
                    id="share-user-options"
                    class="user-suggestions-menu"
                    role="listbox"
                    :aria-label="t('share.suggestionsAria')"
                    data-testid="share-user-suggestions"
                  >
                    <button
                      v-for="(user, index) in userSuggestions"
                      :id="`share-user-${index}`"
                      :key="user.id"
                      type="button"
                      tabindex="-1"
                      :aria-selected="index === activeSuggestion"
                      class="user-suggestion-item"
                      role="option"
                      :data-user-email="user.email"
                      @mousedown.prevent
                      @click="selectSuggestedUser(user)"
                    >
                      <span
                        :class="['avatar', 'doc-owner-avatar', slotClass(user.colorIndex)]"
                      >
                        {{ initialsFor(user.displayName) }}
                      </span>
                      <span class="user-suggestion-copy">
                        <span class="member-name">{{ localizeSystemName(user.displayName) }}</span>
                        <span class="member-email">{{ user.email }}</span>
                      </span>
                    </button>
                  </div>
                </div>
                <select
                  v-model="inviteRole"
                  class="role-select"
                  :aria-label="t('share.roleAria')"
                  data-testid="share-invite-role"
                >
                  <option value="edit">{{ formatRoleLabel("edit") }}</option>
                  <option value="suggest">{{ formatRoleLabel("suggest") }}</option>
                  <option value="comment">{{ formatRoleLabel("comment") }}</option>
                  <option value="view">{{ formatRoleLabel("view") }}</option>
                </select>
                <button
                  type="submit"
                  class="btn btn-primary share-add-btn"
                  :disabled="addingMember || inviteInput.trim().length === 0"
                  data-testid="btn-share-add-member"
                >
                  {{ t("common.add") }}
                </button>
              </form>
            </div>

            <div class="dialog-section">
              <div class="sec-heading">
                <span>{{ t("share.peopleWithAccess", { count: members.length }) }}</span>
              </div>
              <div v-if="loadingMembers && members.length === 0" class="share-empty">
                {{ t("common.loading") }}
              </div>
              <div v-else class="member-list">
                <div
                  v-for="member in members"
                  :key="member.userId"
                  class="member-row"
                  data-testid="member-row"
                  :data-user-email="member.email"
                  :data-user-id="member.userId"
                >
                  <div class="member-info">
                    <span
                      :class="['avatar', 'member-avatar', slotClass(member.colorIndex)]"
                    >
                      {{ initialsFor(member.displayName) }}
                    </span>
                    <div class="member-copy">
                      <div class="member-name">
                        {{ localizeSystemName(member.displayName) }}
                        <span
                          v-if="auth.user?.id === member.userId"
                          class="member-self-tag"
                        >
                          {{ t("share.youTag") }}
                        </span>
                      </div>
                      <div class="member-email">{{ member.email }}</div>
                    </div>
                  </div>

                  <div class="member-controls">
                    <span v-if="member.isOwner" class="badge">{{ formatRoleLabel("owner") }}</span>
                    <template v-else-if="canManage">
                      <select
                        :value="member.role"
                        class="role-select role-select-sm"
                        :aria-label="t('share.memberRoleAria', { name: localizeSystemName(member.displayName) })"
                        :disabled="busyMemberUserId === member.userId"
                        data-testid="member-role-select"
                        :data-user-email="member.email"
                        :data-user-id="member.userId"
                        @change="(ev) => handleMemberRoleChange(member, ev)"
                      >
                        <option value="edit">{{ formatRoleLabel("edit") }}</option>
                        <option value="suggest">{{ formatRoleLabel("suggest") }}</option>
                        <option value="comment">{{ formatRoleLabel("comment") }}</option>
                        <option value="view">{{ formatRoleLabel("view") }}</option>
                      </select>
                      <button
                        type="button"
                        class="row-action-btn row-action-danger"
                        :title="t('share.removeMember')"
                        :aria-label="t('share.removeMemberAria', { name: localizeSystemName(member.displayName) })"
                        :disabled="busyMemberUserId === member.userId"
                        data-testid="btn-remove-member"
                        :data-user-email="member.email"
                        :data-user-id="member.userId"
                        @click="handleRemoveMember(member)"
                      >
                        <Trash2 :size="13" />
                      </button>
                    </template>
                    <span v-else class="badge">
                      {{ formatRoleLabel(member.role) }}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <ShareTeamsSection v-if="open && docId" :key="docId" :doc-id="docId" :can-manage="canManage" />

            <div v-if="canManage" class="dialog-section">
              <div class="sec-heading">
                <span>{{ t("share.shareLinks", { count: activeShareLinks.length }) }}</span>
                <button
                  type="button"
                  class="btn"
                  data-testid="btn-new-share-link"
                  @click="toggleNewLinkForm"
                >
                  <Plus :size="13" />
                  <span>{{ t("share.newLink") }}</span>
                </button>
              </div>

              <form
                v-if="showNewLinkForm"
                class="new-link-form"
                @submit.prevent="handleCreateShareLink"
              >
                <div class="new-link-row">
                  <input
                    v-model="newLinkLabel"
                    type="text"
                    class="text-input"
                    :placeholder="t('share.linkLabelPlaceholder')"
                    maxlength="120"
                    :aria-label="t('share.linkLabelAria')"
                    data-testid="share-link-label"
                  />
                  <select
                    v-model="newLinkRole"
                    class="role-select"
                    :aria-label="t('share.linkRoleAria')"
                    data-testid="share-link-role"
                  >
                    <option value="view">{{ formatRoleLabel("view") }}</option>
                    <option value="comment">{{ formatRoleLabel("comment") }}</option>
                    <option value="suggest">{{ formatRoleLabel("suggest") }}</option>
                    <option value="edit">{{ formatRoleLabel("edit") }}</option>
                  </select>
                  <select
                    v-model="newLinkExpiry"
                    class="role-select"
                    :aria-label="t('share.linkExpiryAria')"
                    data-testid="share-link-expiry"
                  >
                    <option value="1h">{{ t("share.expiry1h") }}</option>
                    <option value="24h">{{ t("share.expiry24h") }}</option>
                    <option value="7d">{{ t("share.expiry7d") }}</option>
                    <option value="30d">{{ t("share.expiry30d") }}</option>
                    <option value="never">{{ t("common.never") }}</option>
                  </select>
                </div>

                <div class="new-link-row new-link-row-opts">
                  <label v-if="auth.oidcEnabled" class="chk-label">
                    <input
                      v-model="newLinkRequireLogin"
                      type="checkbox"
                      data-testid="share-link-require-login"
                    />
                    <span>{{ t("share.requireOidcLogin") }}</span>
                  </label>
                  <input
                    v-model="newLinkPassword"
                    type="password"
                    class="text-input new-link-pw-input"
                    :placeholder="t('share.optionalPassword')"
                    autocomplete="new-password"
                    :aria-label="t('share.optionalPasswordAria')"
                    data-testid="share-link-password"
                  />
                  <button
                    type="submit"
                    class="btn btn-primary share-add-btn"
                    :disabled="creatingLink"
                    data-testid="btn-create-share-link"
                  >
                    {{ creatingLink ? t("share.creating") : t("share.createLink") }}
                  </button>
                </div>
              </form>

              <div
                v-if="createdLink"
                class="created-link-callout"
                data-testid="created-share-link-callout"
              >
                <div class="created-link-head">
                  <span class="badge badge-ok">{{ t("share.linkCreated") }}</span>
                  <button
                    type="button"
                    class="row-action-btn"
                    :aria-label="t('share.dismissCreatedLink')"
                    @click="createdLink = null"
                  >
                    <X :size="13" />
                  </button>
                </div>
                <div class="created-link-row">
                  <code
                    class="created-link-url"
                    data-testid="created-share-link-url"
                  >
                    {{ createdLink.url }}
                  </code>
                  <button
                    type="button"
                    class="btn"
                    data-testid="btn-copy-created-link"
                    @click="handleCopyCreatedLink"
                  >
                    <Share2 v-if="isNativeMobile()" :size="13" />
                    <Check v-else-if="copiedCreatedLink" :size="13" />
                    <Copy v-else :size="13" />
                    <span>{{ isNativeMobile() ? t("share.shareLinkBtn") : copiedCreatedLink ? t("common.copied") : t("share.copyLinkBtn") }}</span>
                  </button>
                </div>
              </div>

              <div v-if="loadingLinks && activeShareLinks.length === 0" class="share-empty">
                {{ t("common.loading") }}
              </div>
              <div v-else-if="activeShareLinks.length === 0" class="share-empty">
                {{ t("share.noActiveLinks") }}
              </div>
              <div v-else class="link-list">
                <div
                  v-for="link in activeShareLinks"
                  :key="link.id"
                  class="link-card"
                  data-testid="share-link-row"
                  :data-link-id="link.id"
                >
                  <div class="link-card-top">
                    <div class="link-card-title">
                      <Link2 :size="14" class="link-icon" />
                      <strong>{{ link.label || t("share.untitledLink") }}</strong>
                      <span class="badge">{{ formatRoleLabel(link.role) }}</span>
                      <span v-if="link.requireLogin" class="badge">
                        {{ t("share.oidcRequired") }}
                      </span>
                      <span v-if="link.hasPassword" class="badge">{{ t("share.passwordBadge") }}</span>
                    </div>
                    <button
                      type="button"
                      class="btn link-revoke-btn"
                      :disabled="revokingLinkId === link.id"
                      data-testid="btn-revoke-share-link"
                      :data-link-id="link.id"
                      @click="handleRevokeShareLink(link)"
                    >
                      {{ t("share.revoke") }}
                    </button>
                  </div>
                  <div class="link-card-bot tabular">
                    <span>{{ formatExpiry(link.expiresAt) }}</span>
                    <span>
                      {{
                        link.maxUses !== null
                          ? t("share.usesLimited", { used: link.useCount, max: link.maxUses })
                          : t("share.usesUnlimited", { used: link.useCount })
                      }}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </TabsContent>

          <TabsContent
            v-if="canManage"
            value="audit"
            class="share-tab-panel"
          >
            <div class="dialog-section">
              <div class="audit-toolbar">
                <span class="home-count tabular" data-testid="audit-total-count">
                  {{ auditTotal === 1 ? t("share.eventsOne") : t("share.eventsMany", { count: auditTotal }) }}
                </span>
                <div class="audit-actions">
                  <button
                    type="button"
                    class="btn"
                    :disabled="loadingAudit"
                    data-testid="btn-refresh-audit"
                    @click="loadAuditLogs"
                  >
                    <RefreshCw :size="13" />
                    <span>{{ t("common.refresh") }}</span>
                  </button>
                  <component
                    :is="isNativeMobile() ? 'button' : 'a'"
                    v-for="link in auditExports"
                    :key="link.format"
                    :href="isNativeMobile() ? undefined : link.href"
                    :download="isNativeMobile() ? undefined : link.filename"
                    :type="isNativeMobile() ? 'button' : undefined"
                    :disabled="isNativeMobile() ? exportingAudit : undefined"
                    class="btn"
                    :data-testid="`btn-export-audit-${link.format}`"
                    @click="exportNativeAudit(link.href, link.filename)"
                  >
                    <Download :size="13" />
                    <span>{{ t("share.exportFormat", { format: link.format.toUpperCase() }) }}</span>
                  </component>
                </div>
              </div>

              <div v-if="loadingAudit && auditItems.length === 0" class="share-empty">
                {{ t("common.loading") }}
              </div>
              <div v-else-if="auditItems.length === 0" class="share-empty">
                {{ t("share.noAuditEvents") }}
              </div>
              <div v-else class="audit-table-wrap">
                <table class="audit-table" data-testid="audit-log-table">
                  <thead>
                    <tr>
                      <th>{{ t("share.colTime") }}</th>
                      <th>{{ t("share.colAction") }}</th>
                      <th>{{ t("share.colActor") }}</th>
                      <th>{{ t("share.colDetails") }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="entry in auditItems"
                      :key="entry.id"
                      data-testid="audit-log-row"
                      :data-audit-action="entry.action"
                    >
                      <td class="tabular audit-time-cell" :data-label="t('share.colTime')">
                        {{ formatTimestamp(entry.occurredAt) }}
                      </td>
                      <td :data-label="t('share.colAction')">
                        <span class="audit-action-label" :title="entry.action">{{ localizeAuditAction(entry.action) }}</span>
                      </td>
                      <td :data-label="t('share.colActor')">
                        <AuthorName :name="formatAuditActor(entry)" :agent="!!entry.actorTokenId" />
                        <template v-if="entry.actorDisplayName && entry.actorEmail"> ({{ entry.actorEmail }})</template>
                      </td>
                      <td class="audit-details-cell" :data-label="t('share.colDetails')">
                        {{ formatAuditDetails(entry) }}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </TabsContent>
        </TabsRoot>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
