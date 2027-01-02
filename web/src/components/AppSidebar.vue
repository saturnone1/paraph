<script setup lang="ts">
import {
  CalendarDays,
  ChevronRight,
  Clock3,
  FileText,
  Folder as FolderIcon,
  Home,
  KeyRound,
  Languages,
  LayoutTemplate,
  LogOut,
  Moon,
  PanelLeftClose,
  Plus,
  Search,
  Shield,
  Sun,
  Trash2,
  X,
} from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import { createDoc, type DocRecord, type Folder } from "../api/client";
import { locale, t, toggleLocale } from "../i18n";
import { localizeSystemName } from "../i18n/translate-server";
import { useAuthStore } from "../stores/auth";
import { useOpeningStore } from "../stores/opening";
import { paletteShortcut, usePaletteStore } from "../stores/palette";
import { useDocSessionStore } from "../stores/session";
import { useShellStore } from "../stores/shell";
import { useTeamsStore } from "../stores/teams";
import { initialsFor, slotClass } from "../utils/presentation";
import { teamLabel } from "../utils/teams";
import NotificationsBell from "./NotificationsBell.vue";

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const session = useDocSessionStore();
const shell = useShellStore();
const teams = useTeamsStore();
const palette = usePaletteStore();
const opening = useOpeningStore();

const creating = ref(false);
const signingOut = ref(false);
const recentOpen = ref(true);
const collapsedSpaces = ref(new Set<string>());
const openFolders = ref(new Set<string>());

const activeSlug = computed(() =>
  route.name === "document" && typeof route.params["slug"] === "string"
    ? route.params["slug"]
    : "",
);
const isTrashActive = computed(() => route.name === "home" && route.query["space"] === "trash");
const isHomeActive = computed(() => route.name === "home" && !isTrashActive.value);
const showSignedInAccount = computed(
  () => !auth.devOpenAccess && auth.authenticated && auth.user !== null,
);

type TreeRow =
  | { kind: "folder"; folder: Folder; depth: number; count: number }
  | { kind: "doc"; doc: DocRecord; depth: number; title: string };

const spaces = computed(() => {
  const activeDocs = shell.docs.filter((doc) => doc.trashedAt === null);
  const spaceDefs: Array<{ id: string; teamId: string | null; name: string }> = [
    { id: "personal", teamId: null, name: t("common.personal") },
    ...teams.mine.map((team) => ({
      id: team.id,
      teamId: team.id,
      name: teamLabel(team, teams.mine),
    })),
  ];

  // Include any team that appears in docs/folders even if teams list is partial.
  const known = new Set(spaceDefs.map((s) => s.teamId));
  for (const doc of activeDocs) {
    if (doc.teamId && !known.has(doc.teamId)) {
      known.add(doc.teamId);
      spaceDefs.push({ id: doc.teamId, teamId: doc.teamId, name: doc.teamName ?? t("common.team") });
    }
  }

  return spaceDefs.map((space) => {
    const spaceFolders = shell.folders.filter((f) => f.teamId === space.teamId);
    const spaceDocs = activeDocs.filter((d) => d.teamId === space.teamId);
    const byId = new Map(spaceFolders.map((f) => [f.id, f]));
    const children = new Map<string, Folder[]>();
    const filed = new Map<string, DocRecord[]>();
    const counts = new Map<string, number>();

    for (const folder of spaceFolders) {
      if (!folder.parentId || !byId.has(folder.parentId)) continue;
      const list = children.get(folder.parentId) ?? [];
      list.push(folder);
      children.set(folder.parentId, list);
    }

    for (const doc of spaceDocs) {
      let folder = doc.folderId ? byId.get(doc.folderId) : undefined;
      if (!folder) continue;
      const list = filed.get(folder.id) ?? [];
      list.push(doc);
      filed.set(folder.id, list);
      while (folder) {
        counts.set(folder.id, (counts.get(folder.id) ?? 0) + 1);
        folder = folder.parentId ? byId.get(folder.parentId) : undefined;
      }
    }

    const rows: TreeRow[] = [];
    const docTitle = (doc: DocRecord) =>
      doc.id === session.docUuid && session.docTitle ? session.docTitle : doc.title;

    const unfiled = spaceDocs
      .filter((d) => !d.folderId || !byId.has(d.folderId))
      .sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
    for (const doc of unfiled) {
      rows.push({ kind: "doc", doc, depth: 0, title: docTitle(doc) });
    }

    function branch(folder: Folder, depth: number) {
      rows.push({ kind: "folder", folder, depth, count: counts.get(folder.id) ?? 0 });
      if (!openFolders.value.has(folder.id)) return;
      const folderDocs = [...(filed.get(folder.id) ?? [])].sort((a, b) =>
        a.title.localeCompare(b.title, undefined, { numeric: true }),
      );
      for (const doc of folderDocs) {
        rows.push({ kind: "doc", doc, depth: depth + 1, title: docTitle(doc) });
      }
      const subFolders = [...(children.get(folder.id) ?? [])].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true }),
      );
      for (const child of subFolders) branch(child, depth + 1);
    }

    const rootFolders = spaceFolders
      .filter((f) => !f.parentId || !byId.has(f.parentId))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const folder of rootFolders) branch(folder, 0);

    return { ...space, rows };
  });
});

function toggleSpace(id: string) {
  if (!collapsedSpaces.value.delete(id)) collapsedSpaces.value.add(id);
}

function toggleFolder(id: string) {
  if (!openFolders.value.delete(id)) openFolders.value.add(id);
}

async function handleCreateDoc(teamId?: string | null) {
  if (creating.value) return;
  creating.value = true;
  try {
    shell.closeMobileDrawer();
    await opening.open(async () => {
      const created = await createDoc({
        title: t("common.untitled"),
        ...(teamId ? { teamId } : {}),
      });
      void shell.refreshTree();
      return created.slug;
    });
  } finally {
    creating.value = false;
  }
}

async function handleSignOut() {
  if (signingOut.value) return;
  signingOut.value = true;
  try {
    shell.closeMobileDrawer();
    await auth.signOut();
    await router.push({ name: "login" });
  } finally {
    signingOut.value = false;
  }
}

function onEscape(event: KeyboardEvent) {
  if (event.key === "Escape" && shell.mobileDrawerOpen) {
    shell.closeMobileDrawer();
  }
}

watch(
  () => [route.fullPath, session.docUuid, session.docFolderId] as const,
  ([, docUuid, folderId]) => {
    shell.closeMobileDrawer();
    if (folderId) {
      const byId = new Map(shell.folders.map((f) => [f.id, f]));
      for (let cur = byId.get(folderId); cur; cur = cur.parentId ? byId.get(cur.parentId) : undefined) {
        openFolders.value.add(cur.id);
      }
    }
    if (docUuid && !shell.docs.some((d) => d.id === docUuid)) {
      void shell.refreshTree();
    }
  },
);

watch(
  () => [auth.authenticated, auth.devOpenAccess] as const,
  ([authed, dev]) => {
    if ((authed || dev) && !shell.treeLoaded) void shell.refreshTree();
  },
  { immediate: true },
);

onMounted(() => {
  window.addEventListener("keydown", onEscape);
  if (!shell.treeLoaded) void shell.refreshTree();
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onEscape);
});
</script>

<template>
  <aside
    id="app-sidebar"
    class="app-sidebar"
    :class="{ 'is-open': shell.isMobile ? shell.mobileDrawerOpen : shell.sidebarOpen }"
    :aria-label="t('sidebar.workspaceNavAria')"
    data-testid="app-sidebar"
  >
    <div class="app-sidebar-head">
      <RouterLink
        to="/"
        class="brand-lockup brand-link"
        data-testid="nav-docs-home"
        aria-label="Paraph"
        @click="shell.closeMobileDrawer()"
      >
        <svg width="20" height="20" aria-hidden="true"><use href="#icon-paraph" /></svg>
        <span>Paraph</span>
      </RouterLink>
      <div class="app-sidebar-head-actions">
        <NotificationsBell v-if="auth.authenticated || auth.devOpenAccess" />
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          data-testid="btn-collapse-sidebar"
          :aria-label="t('sidebar.collapse')"
          :title="t('sidebar.collapse')"
          @click="shell.toggleSidebar()"
        >
          <X v-if="shell.isMobile" :size="15" />
          <PanelLeftClose v-else :size="15" />
        </button>
      </div>
    </div>

    <div class="app-sidebar-quick">
      <button
        type="button"
        class="app-sidebar-search"
        data-testid="sidebar-search-trigger"
        :aria-label="t('palette.triggerAria')"
        @click="shell.closeMobileDrawer(); palette.show($event.currentTarget)"
      >
        <Search :size="14" aria-hidden="true" />
        <span>{{ t("sidebar.search") }}</span>
        <kbd>{{ paletteShortcut }}</kbd>
      </button>
      <div class="app-sidebar-create-row">
        <button
          type="button"
          class="btn btn-primary app-sidebar-new-doc"
          data-testid="sidebar-new-doc"
          :disabled="creating"
          @click="handleCreateDoc()"
        >
          <Plus :size="14" />
          <span>{{ t("home.newDoc") }}</span>
        </button>
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          data-testid="sidebar-template-btn"
          :aria-label="t('home.newFromTemplate')"
          :title="t('home.newFromTemplate')"
          :disabled="creating"
          @click="shell.closeMobileDrawer(); palette.showTemplates(session.docTeamId ?? undefined, $event.currentTarget)"
        >
          <LayoutTemplate :size="15" />
        </button>
      </div>
    </div>

    <nav class="app-sidebar-nav" :aria-label="t('sidebar.workspaceNavAria')">
      <RouterLink
        to="/"
        class="sidebar-item"
        :class="{ active: isHomeActive }"
        data-testid="sidebar-link-home"
        @click="shell.closeMobileDrawer()"
      >
        <Home :size="15" aria-hidden="true" />
        <span>{{ t("common.documents") }}</span>
      </RouterLink>
      <RouterLink
        :to="{ name: 'calendar' }"
        class="sidebar-item"
        :class="{ active: route.name === 'calendar' }"
        data-testid="link-calendar"
        @click="shell.closeMobileDrawer()"
      >
        <CalendarDays :size="15" aria-hidden="true" />
        <span>{{ t("common.calendar") }}</span>
      </RouterLink>
      <RouterLink
        :to="{ name: 'home', query: { space: 'trash' } }"
        class="sidebar-item"
        :class="{ active: isTrashActive }"
        data-testid="sidebar-link-trash"
        @click="shell.closeMobileDrawer()"
      >
        <Trash2 :size="15" aria-hidden="true" />
        <span>{{ t("common.trash") }}</span>
      </RouterLink>
    </nav>

    <div class="app-sidebar-scroll">
      <section v-if="shell.recentDocs.length" class="sidebar-section">
        <button
          type="button"
          class="sidebar-section-toggle"
          :aria-expanded="recentOpen"
          @click="recentOpen = !recentOpen"
        >
          <ChevronRight class="sidebar-chevron" :class="{ open: recentOpen }" :size="13" aria-hidden="true" />
          <Clock3 :size="13" aria-hidden="true" />
          <span>{{ t("sidebar.recent") }}</span>
        </button>
        <ul v-if="recentOpen" class="sidebar-tree">
          <li v-for="doc in shell.recentDocs" :key="'recent-' + doc.id">
            <RouterLink
              :to="{ name: 'document', params: { slug: doc.slug } }"
              class="sidebar-tree-doc"
              :aria-current="doc.slug === activeSlug ? 'page' : undefined"
              :title="doc.id === session.docUuid && session.docTitle ? session.docTitle : doc.title"
              @click="shell.closeMobileDrawer()"
            >
              <FileText :size="14" aria-hidden="true" />
              <span>{{ doc.id === session.docUuid && session.docTitle ? session.docTitle : doc.title }}</span>
            </RouterLink>
          </li>
        </ul>
      </section>

      <section v-for="space in spaces" :key="space.id" class="sidebar-section" data-testid="sidebar-space-section">
        <div class="sidebar-space-head">
          <button
            type="button"
            class="sidebar-section-toggle"
            :aria-expanded="!collapsedSpaces.has(space.id)"
            @click="toggleSpace(space.id)"
          >
            <ChevronRight class="sidebar-chevron" :class="{ open: !collapsedSpaces.has(space.id) }" :size="13" aria-hidden="true" />
            <span>{{ space.name }}</span>
          </button>
          <button
            type="button"
            class="sidebar-space-add"
            :aria-label="t('sidebar.newDocInSpace', { space: space.name })"
            :title="t('sidebar.newDocInSpace', { space: space.name })"
            :disabled="creating"
            @click="handleCreateDoc(space.teamId)"
          >
            <Plus :size="13" />
          </button>
        </div>
        <ul v-if="!collapsedSpaces.has(space.id)" class="sidebar-tree">
          <li v-for="row in space.rows" :key="row.kind === 'folder' ? 'f-' + row.folder.id : 'd-' + row.doc.id" :style="{ '--depth': row.depth }">
            <button
              v-if="row.kind === 'folder'"
              type="button"
              class="sidebar-tree-folder"
              :aria-expanded="openFolders.has(row.folder.id)"
              :title="row.folder.name"
              @click="toggleFolder(row.folder.id)"
            >
              <ChevronRight class="sidebar-chevron" :class="{ open: openFolders.has(row.folder.id) }" :size="13" aria-hidden="true" />
              <FolderIcon :size="14" aria-hidden="true" />
              <span>{{ row.folder.name }}</span>
              <small v-if="row.count" class="sidebar-count tabular">{{ row.count }}</small>
            </button>
            <RouterLink
              v-else
              :to="{ name: 'document', params: { slug: row.doc.slug } }"
              class="sidebar-tree-doc"
              :aria-current="row.doc.slug === activeSlug ? 'page' : undefined"
              :title="row.title"
              @click="shell.closeMobileDrawer()"
            >
              <FileText :size="14" aria-hidden="true" />
              <span>{{ row.title }}</span>
            </RouterLink>
          </li>
          <li v-if="!space.rows.length" class="sidebar-tree-empty">
            {{ t("sidebar.noDocuments") }}
          </li>
        </ul>
      </section>
    </div>

    <div class="app-sidebar-footer">
      <div class="app-sidebar-footer-links">
        <RouterLink
          v-if="!auth.demo && (auth.authenticated || auth.devOpenAccess)"
          :to="{ name: 'api-tokens' }"
          class="sidebar-item"
          :class="{ active: route.name === 'api-tokens' }"
          data-testid="link-api-tokens"
          @click="shell.closeMobileDrawer()"
        >
          <KeyRound :size="15" aria-hidden="true" />
          <span>{{ t("common.apiMcp") }}</span>
        </RouterLink>
        <RouterLink
          v-if="auth.user?.isInstanceAdmin"
          to="/admin"
          class="sidebar-item"
          :class="{ active: route.name === 'admin' }"
          data-testid="link-admin-console"
          @click="shell.closeMobileDrawer()"
        >
          <Shield :size="15" aria-hidden="true" />
          <span>{{ t("common.admin") }}</span>
        </RouterLink>
      </div>

      <div class="app-sidebar-account">
        <span
          v-if="showSignedInAccount && auth.user"
          class="sidebar-user-info"
          :title="auth.user.email"
          data-testid="header-user-badge"
        >
          <span :class="['avatar', 'avatar-sm', slotClass(auth.user.colorIndex)]">
            {{ initialsFor(auth.user.displayName) }}
          </span>
          <span class="sidebar-user-name">{{ localizeSystemName(auth.user.displayName) }}</span>
        </span>
        <span v-else class="sidebar-user-info sidebar-brand-sub">Paraph</span>

        <div class="app-sidebar-account-actions">
          <button
            type="button"
            class="btn btn-ghost btn-icon"
            data-testid="toggle-theme"
            :aria-label="session.theme === 'light' ? t('theme.switchToDark') : t('theme.switchToLight')"
            :title="session.theme === 'light' ? t('theme.switchToDark') : t('theme.switchToLight')"
            @click="session.toggleTheme()"
          >
            <Moon v-if="session.theme === 'light'" :size="14" />
            <Sun v-else :size="14" />
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-icon"
            :aria-label="t('language.switchCommand')"
            :title="t('language.switchCommand')"
            @click="toggleLocale()"
          >
            <Languages :size="14" />
            <span class="sr-only">{{ locale }}</span>
          </button>
          <button
            v-if="showSignedInAccount && auth.user"
            type="button"
            class="btn btn-ghost btn-icon"
            data-testid="btn-sign-out"
            :aria-label="t('auth.signOut')"
            :title="t('auth.signOut')"
            :disabled="signingOut"
            @click="handleSignOut"
          >
            <LogOut :size="14" />
          </button>
        </div>
      </div>
    </div>
  </aside>
</template>
