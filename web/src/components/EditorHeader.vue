<script setup lang="ts">
import AuthorAvatar from "./AuthorAvatar.vue";
import { isAgentActor } from "../utils/presentation";
import { initialsFor, slotClass } from "../utils/presentation";
import { FolderInput, FolderTree, Clock3, Ellipsis, KeyRound, MessageSquare, LogOut, Moon, PanelLeft, Share2, ShieldCheck, Sun, Wifi, WifiOff } from "lucide-vue-next";
import { PopoverContent, PopoverRoot, PopoverTrigger } from "reka-ui";
import { computed, ref, watch } from "vue";
import { RouterLink, useRouter } from "vue-router";
import { ApiClientError, type MarkdownDiffStats } from "../api/client";
import { t } from "../i18n";
import { localizeSystemName } from "../i18n/translate-server";
import { useCommentsStore } from "../stores/comments";
import { useAuthStore } from "../stores/auth";
import { useApprovalsStore } from "../stores/approvals";
import { useDocSessionStore } from "../stores/session";
import { useShellStore } from "../stores/shell";
import { useVersionsStore } from "../stores/versions";
import CommandPaletteTrigger from "./CommandPaletteTrigger.vue";
import ExportImportMenu from "./ExportImportMenu.vue";
import DocumentTitle from "./DocumentTitle.vue";
import FolderDialog from "./FolderDialog.vue";
import { useTeamsStore } from "../stores/teams";
import NotificationsBell from "./NotificationsBell.vue";

const props = defineProps<{ mobile: boolean; compactUtilities?: boolean; outlineOpen: boolean; canToggleOutline: boolean; docsOpen: boolean; canToggleDocs: boolean }>();
const useUtilityMenu = computed(() => props.mobile || Boolean(props.compactUtilities));

const emit = defineEmits<{
  toggleOffline: [];
  toggleOutline: [];
  toggleDocs: [];
  openShare: [];
  imported: [stats: MarkdownDiffStats];
}>();

const router = useRouter();
const auth = useAuthStore();
const session = useDocSessionStore();
const shell = useShellStore();
const comments = useCommentsStore();
const approvals = useApprovalsStore();
const history = useVersionsStore();
const inAppShell = computed(() => auth.authenticated || auth.devOpenAccess);
const spaceCrumb = computed(() => {
  if (!session.docTeamId) return t("common.personal");
  return teams.mine.find((team) => team.id === session.docTeamId)?.name ?? t("common.team");
});
const canReadHistory = computed(() =>
  session.docUuid && !session.docTrashed && !session.accessRevoked && !session.accessDenied &&
  !["ERR_EPOCH_STALE", "ERR_RESTORE_EPOCH", "ERR_WRITE_REVOKED"].includes(session.syncError?.code ?? ""),
);

const teams = useTeamsStore();
watch(() => session.docTeamId, id => {
  if (id && auth.authenticated) void teams.refresh().catch(err => { signOutError.value = err instanceof Error ? err.message : String(err); });
}, { immediate: true });
const moving = ref(false);
const canMove = computed(() => canReadHistory.value && session.canEditRole &&
  (auth.devOpenAccess || (auth.authenticated && (session.docFolderId || (session.docTeamId
    ? teams.mine.some(t => t.id === session.docTeamId) || auth.user?.isInstanceAdmin
    : session.docOwnerId === auth.user?.id)))));
const utilitiesOpen = ref(false);
const signingOut = ref<boolean>(false);
const signOutError = ref<string | null>(null);

const canOpenShare = computed(
  () =>
    session.canManageSharing &&
    session.docUuid.length > 0 &&
    !session.docTrashed &&
    !session.accessRevoked &&
    !session.accessDenied,
);

const showSignedInAccount = computed(
  () => !auth.devOpenAccess && auth.authenticated && auth.user !== null,
);

const visiblePeers = computed(() =>
  showSignedInAccount.value
    ? session.peers.filter((peer) => !peer.isSelf)
    : session.peers,
);

async function handleSignOut(): Promise<void> {
  if (signingOut.value) {
    return;
  }
  signingOut.value = true;
  try {
    await auth.signOut();
    await router.push({ name: "login" });
  } catch (err) {
    signOutError.value =
      err instanceof ApiClientError
        ? err.message
        : err instanceof Error
          ? err.message
          : t("auth.signOutFailed");
  } finally {
    signingOut.value = false;
  }
}

const statusBadgeClass = computed(() => {
  if (session.accessRevoked || session.accessDenied || session.loadFailure) {
    return "badge badge-danger";
  }
  switch (session.connectionStatus) {
    case "connected":
      return "badge badge-ok";
    case "offline":
      return "badge badge-warn";
    default:
      return "badge";
  }
});

const statusLabel = computed(() => {
  if (session.syncError?.code === "DEMO_BUSY") return t("status.demoFull");
  if (session.accessRevoked) {
    return t("status.accessRevoked");
  }
  if (session.accessDenied) {
    return t("status.accessDenied");
  }
  if (session.loadFailure) return t("status.notLoaded");
  switch (session.connectionStatus) {
    case "connected":
      return t("status.live");
    case "offline":
      return t("status.offlineKeepOpen");
    case "reconnecting":
      return t("status.reconnecting");
    case "connecting":
      return t("status.connecting");
  }
});

</script>

<template>
  <header class="app-header editor-header" :class="{ 'shell-topbar': inAppShell }">
    <div class="header-left">
      <button
        v-if="inAppShell && shell.showTopToggle"
        type="button"
        class="btn btn-ghost btn-icon sidebar-open-btn"
        data-testid="btn-open-sidebar"
        :aria-label="t('sidebar.expand')"
        :title="t('sidebar.expand')"
        @click="shell.toggleSidebar()"
      >
        <PanelLeft :size="16" />
      </button>
      <template v-if="!inAppShell">
        <RouterLink
          to="/"
          class="brand-lockup brand-link"
          data-testid="nav-docs-home"
          aria-label="Paraph"
        >
          <svg width="20" height="20" aria-hidden="true"><use href="#icon-paraph" /></svg>
          <span>Paraph</span>
        </RouterLink>
        <span class="crumb-sep">/</span>
      </template>
      <template v-else>
        <RouterLink to="/" class="topbar-space-crumb">{{ spaceCrumb }}</RouterLink>
        <span class="crumb-sep">/</span>
      </template>

      <DocumentTitle />

      <span class="header-connection" :class="statusBadgeClass" data-testid="connection-pill" role="status" :title="statusLabel">
        <span class="badge-dot" aria-hidden="true" />
        <span class="header-connection-label">{{ statusLabel }}</span>
      </span>

      <button
        v-if="canReadHistory && approvals.report"
        type="button"
        class="badge signoff-pill"
        :class="{
          'badge-ok': approvals.reviewStatus === 'approved',
          'badge-review': approvals.reviewStatus === 'in_review' || approvals.reviewStatus === 'approved_outdated',
          'badge-danger': approvals.reviewStatus === 'changes_requested',
        }"
        data-testid="review-status-pill"
        :aria-expanded="approvals.open"
        :aria-label="approvals.label"
        :title="approvals.label"
        @click="approvals.open = true"
      >
        <ShieldCheck :size="14" />
        <span>{{ approvals.label }}</span>
      </button>

      <span
        v-if="signOutError"
        class="title-error badge badge-danger"
        role="alert"
      >
        {{ signOutError }}
      </span>
    </div>

    <div class="header-right">
      <div v-if="visiblePeers.length > 0" class="presence-cluster" data-testid="presence-cluster">
        <AuthorAvatar
          v-for="peer in visiblePeers.slice(0, 3)"
          :key="peer.ephemeralKey"
          :class="['avatar-live', slotClass(peer.colorIndex)]"
          :name="peer.name"
          :agent="isAgentActor(peer.userId)"
          :self="peer.isSelf"
          :data-user-name="peer.name"
          :data-is-self="peer.isSelf ? 'true' : 'false'"
        />
        <span v-if="visiblePeers.length > 3" class="presence-count" :title="t('editor.peopleHere', { count: visiblePeers.length })">
          +{{ visiblePeers.length - 3 }}
        </span>
      </div>

      <NotificationsBell v-if="!inAppShell && (auth.authenticated || auth.devOpenAccess)" />

      <button
        v-if="canReadHistory"
        type="button"
        class="btn btn-ghost header-action"
        data-testid="open-version-history"
        :aria-expanded="history.open"
        :aria-label="t('editor.history')"
        @click="history.open = true"
      >
        <Clock3 :size="14" />
        <span class="header-action-label">{{ t("editor.history") }}</span>
      </button>

      <button
        v-if="session.docUuid && !session.accessDenied && !session.accessRevoked"
        type="button"
        class="btn btn-ghost header-action header-comments"
        data-testid="open-comment-history"
        :aria-expanded="comments.drawerOpen"
        :title="t('editor.commentsAria', { open: comments.open.length, resolved: comments.resolved.length })"
        @click="comments.drawerOpen = !comments.drawerOpen"
      >
        <MessageSquare :size="14" aria-hidden="true" />
        <span class="header-action-label">{{ t("editor.comments") }}</span>
        <span class="count-pill">{{ comments.open.length }}</span>
        <span class="sr-only">{{ t("editor.commentsAria", { open: comments.open.length, resolved: comments.resolved.length }) }}</span>
      </button>

      <CommandPaletteTrigger v-if="!inAppShell" />

      <ExportImportMenu
        v-if="canReadHistory"
        :key="session.docUuid"
        :doc-id="session.docUuid"
        :role="session.role"
        @imported="emit('imported', $event)"
      />

      <PopoverRoot v-model:open="utilitiesOpen">
        <PopoverTrigger v-if="useUtilityMenu" as-child>
          <button type="button" class="btn btn-ghost btn-icon header-action" :aria-label="t('editor.moreActions')">
            <Ellipsis :size="19" />
          </button>
        </PopoverTrigger>
        <component
          :is="useUtilityMenu ? PopoverContent : 'div'"
          :class="useUtilityMenu ? 'header-utility-menu' : 'header-utilities'"
          v-bind="useUtilityMenu ? { align: 'end', sideOffset: 6 } : {}"
        >
          <button v-if="canMove" class="btn btn-ghost btn-icon header-action" :title="t('home.moveToFolder')" :aria-label="t('home.moveToFolder')"
            @click="utilitiesOpen = false; moving = true"><FolderInput :size="15" /><span v-if="useUtilityMenu">{{ t("home.moveToFolder") }}</span></button>
          <button
            v-if="canToggleDocs && !inAppShell"
            type="button"
            class="btn btn-ghost btn-icon header-action"
            data-testid="toggle-documents-btn"
            :aria-label="useUtilityMenu ? undefined : t('editor.toggleDocuments')"
            :title="t('editor.toggleDocuments')"
            :aria-expanded="docsOpen"
            :aria-controls="docsOpen ? 'document-sidebar' : undefined"
            @click="utilitiesOpen = false; emit('toggleDocs')"
          >
            <FolderTree :size="15" />
            <span v-if="useUtilityMenu">{{ docsOpen ? t("editor.hideDocuments") : t("common.documents") }}</span>
          </button>
          <button
            v-if="canToggleOutline"
            type="button"
            class="btn btn-ghost btn-icon header-action"
            data-testid="toggle-outline-btn"
            :aria-label="useUtilityMenu ? undefined : t('editor.toggleOutline')"
            :title="t('editor.toggleOutline')"
            :aria-expanded="outlineOpen"
            :aria-controls="outlineOpen ? 'document-outline' : undefined"
            @click="utilitiesOpen = false; emit('toggleOutline')"
          >
            <PanelLeft :size="15" />
            <span v-if="useUtilityMenu">{{ outlineOpen ? t("editor.hideOutline") : t("editor.documentOutline") }}</span>
          </button>
          <button
            v-if="auth.devOpenAccess || session.simulateOffline"
            type="button"
            :class="['btn', 'btn-ghost', 'btn-icon', 'header-action', session.simulateOffline ? 'btn-active-warn' : '']"
            data-testid="toggle-offline"
            :aria-pressed="session.simulateOffline"
            :aria-label="useUtilityMenu ? undefined : session.simulateOffline ? t('editor.reconnectSync') : t('editor.simulateOffline')"
            :title="session.simulateOffline ? t('editor.reconnectSync') : t('editor.simulateOffline')"
            :disabled="session.accessRevoked || session.accessDenied || session.docTrashed"
            @click="utilitiesOpen = false; emit('toggleOffline')"
          >
            <WifiOff v-if="session.simulateOffline" :size="14" />
            <Wifi v-else :size="14" />
            <span v-if="useUtilityMenu">{{ session.simulateOffline ? t("editor.reconnectSync") : t("editor.simulateOfflineShort") }}</span>
          </button>

          <RouterLink
            v-if="!inAppShell && !auth.demo && (auth.authenticated || auth.devOpenAccess)"
            :to="{ name: 'api-tokens' }"
            class="btn btn-ghost btn-icon header-action header-api-mcp"
            :aria-label="useUtilityMenu ? undefined : t('common.apiMcp')"
            :title="t('common.apiMcp')"
            data-testid="header-api-mcp"
            @click="utilitiesOpen = false"
          >
            <KeyRound :size="15" />
            <span v-if="useUtilityMenu">{{ t("common.apiMcp") }}</span>
          </RouterLink>

          <button
            v-if="!inAppShell"
            type="button"
            class="btn btn-ghost btn-icon header-action"
            data-testid="toggle-theme"
            :aria-label="useUtilityMenu ? undefined : session.theme === 'light' ? t('theme.switchToDark') : t('theme.switchToLight')"
            :title="session.theme === 'light' ? t('theme.switchToDark') : t('theme.switchToLight')"
            @click="utilitiesOpen = false; session.toggleTheme()"
          >
            <Moon v-if="session.theme === 'light'" :size="14" />
            <Sun v-else :size="14" />
            <span v-if="useUtilityMenu">{{ session.theme === "light" ? t("theme.dark") : t("theme.light") }}</span>
          </button>

          <template v-if="!inAppShell && showSignedInAccount && auth.user">
            <span
              v-if="!useUtilityMenu"
              class="user-account-pill"
              :title="auth.user.email"
              data-testid="header-user-badge"
            >
              <span
                :class="['avatar', 'user-pill-avatar', slotClass(auth.user.colorIndex)]"
              >
                {{ initialsFor(auth.user.displayName) }}
              </span>
              <span class="sr-only">{{ localizeSystemName(auth.user.displayName) }}</span>
            </span>
            <button
              type="button"
              class="btn btn-ghost btn-icon header-action"
              :aria-label="t('auth.signOut')"
              :title="t('auth.signOut')"
              :disabled="signingOut"
              data-testid="btn-sign-out"
              @click="utilitiesOpen = false; handleSignOut()"
            >
              <LogOut :size="14" />
              <span v-if="useUtilityMenu">{{ t("auth.signOut") }}</span>
            </button>
          </template>
        </component>
      </PopoverRoot>

      <button
        v-if="canOpenShare"
        type="button"
        class="btn btn-primary header-action header-share"
        data-testid="btn-open-share"
        :aria-label="t('editor.share')"
        :title="t('editor.share')"
        @click="emit('openShare')"
      >
        <Share2 :size="14" />
        <span class="header-action-label">{{ t("editor.share") }}</span>
      </button>
    </div>
    <FolderDialog v-if="moving && canMove" :key="session.docUuid" :action="{ kind: 'Move to folder', docId: session.docUuid,
      folderId: session.docFolderId, ownerId: session.docOwnerId, teamId: session.docTeamId }" @saved="moving = false" @close="moving = false" />
  </header>
</template>

<style scoped>
@media (width < 480px) {
  .editor-header {
    height: auto;
    flex-wrap: wrap;
    gap: 0;
  }

  .header-left {
    flex-basis: 100%;
  }

  .header-right {
    max-width: 100%;
    flex-wrap: wrap;
    justify-content: flex-end;
    margin-inline-start: auto;
  }
}
</style>
