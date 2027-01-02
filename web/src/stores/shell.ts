import { defineStore } from "pinia";
import { computed, ref } from "vue";
import { listDocs, listFolders, type DocRecord, type Folder } from "../api/client";
import { useAuthStore } from "./auth";
import { useTeamsStore } from "./teams";

const STORAGE_KEY = "paraph.sidebarOpen";

function readInitialDesktopOpen(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "true") return true;
    if (saved === "false") return false;
  } catch {
    // Ignore storage errors.
  }
  return window.innerWidth >= 1024;
}

export const useShellStore = defineStore("shell", () => {
  const sidebarOpen = ref<boolean>(readInitialDesktopOpen());
  const mobileDrawerOpen = ref<boolean>(false);
  const mobileQuery = typeof window !== "undefined" ? window.matchMedia("(width < 768px)") : null;
  const isMobile = ref<boolean>(mobileQuery?.matches ?? false);

  if (mobileQuery) {
    const onChange = (event: MediaQueryListEvent) => {
      isMobile.value = event.matches;
      if (!event.matches) mobileDrawerOpen.value = false;
    };
    mobileQuery.addEventListener("change", onChange);
  }

  const docs = ref<DocRecord[]>([]);
  const folders = ref<Folder[]>([]);
  const loadingTree = ref<boolean>(false);
  const treeLoaded = ref<boolean>(false);
  const treeError = ref<string>("");

  const showTopToggle = computed(() => isMobile.value || !sidebarOpen.value);

  const recentDocs = computed(() =>
    [...docs.value]
      .filter((doc) => doc.trashedAt === null)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .slice(0, 5),
  );

  function toggleSidebar() {
    if (isMobile.value) {
      mobileDrawerOpen.value = !mobileDrawerOpen.value;
      return;
    }
    sidebarOpen.value = !sidebarOpen.value;
    try {
      localStorage.setItem(STORAGE_KEY, String(sidebarOpen.value));
    } catch {
      // Ignore storage errors.
    }
  }

  function closeMobileDrawer() {
    mobileDrawerOpen.value = false;
  }

  let fetchSeq = 0;

  async function refreshTree() {
    const auth = useAuthStore();
    const teams = useTeamsStore();
    if (!auth.authenticated && !auth.devOpenAccess) return;
    const seq = ++fetchSeq;
    loadingTree.value = true;
    treeError.value = "";
    try {
      const [page, folderList] = await Promise.all([
        listDocs({ status: "all", limit: 100, offset: 0 }),
        listFolders(),
        auth.authenticated ? teams.refresh().catch(() => undefined) : Promise.resolve(),
      ]);
      if (seq !== fetchSeq) return;
      docs.value = page.items;
      folders.value = folderList;
      treeLoaded.value = true;
    } catch (err) {
      if (seq === fetchSeq) {
        treeError.value = err instanceof Error ? err.message : String(err);
      }
    } finally {
      if (seq === fetchSeq) loadingTree.value = false;
    }
  }

  return {
    sidebarOpen,
    mobileDrawerOpen,
    isMobile,
    showTopToggle,
    docs,
    folders,
    recentDocs,
    loadingTree,
    treeLoaded,
    treeError,
    toggleSidebar,
    closeMobileDrawer,
    refreshTree,
  };
});
