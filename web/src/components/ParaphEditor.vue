<script setup lang="ts">
import { hapticLight } from "../mobile/native";
import { Check, CodeXml, Eye, FolderTree, Heading, History, PanelLeft, PenLine, Pencil, Share2, ShieldCheck, X } from "lucide-vue-next";
import type { JSONContent } from "@tiptap/core";
import { Editor, EditorContent } from "@tiptap/vue-3";
import {
  canRedo,
  canUndo,
  captureCommentAnchor,
  type DocRole,
  type EditorInteractionMode,
  loroSyncPluginKey,
  loroUndoPluginKey,
  redo,
  resolvePmRangeToLoroText,
  undo,
  type WasmBlockConversion,
  type WasmNodeAttrs,
} from "loro-prosemirror";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { LoroDoc } from "loro-prosemirror/wasm";
import type { EditorState } from "prosemirror-state";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, toRef, watch } from "vue";
import { RouterLink, onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter, type RouteLocationNormalized } from "vue-router";
import {
  ApiClientError,
  DocCollabClient,
  type EpochConflict,
  type MarkdownDiffStats,
  getDoc,
  openDocumentSocket,
} from "../api/client";
import {
  applySuggestFormatOnSelection,
  createParaphEditorExtensions,
} from "../editor/extensions";
import { suggestBlockStyle, suggestionId, suggestionRange, suggestionSelector, type SuggestModeController } from "../editor/editor-suggestions";
import { openImagePicker } from "../editor/image-upload";
import { resolveSourceComments } from "../editor/source-comments";
import {
  closeSlashMenu, highlightSlashCommand, runSlashCommand, SlashCommands, type SlashCommand, type SlashMenu,
} from "../editor/slash-commands";
import { locale, t } from "../i18n";
import { localizeMarkdownWarnings, localizeSyncReason, localizeSystemName } from "../i18n/translate-server";
import { insertTypedText } from "../editor/code-block";
import { useOpeningStore } from "../stores/opening";
import { usePaletteStore, type PaletteAction } from "../stores/palette";
import { useSuggestionsStore } from "../stores/suggestions";
import { useAuthStore } from "../stores/auth";
import { useApprovalsStore } from "../stores/approvals";
import { useVersionsStore } from "../stores/versions";
import {
  clampModeForRole,
  type SyncErrorInfo,
  useDocSessionStore,
} from "../stores/session";
import {
  ensureParaphCoreWasm,
  type WasmSuggestFormatMarkType,
  type WasmSuggestFormatOp,
} from "../wasm/bridge";
import { useEditorComments } from "../editor/editor-comments";
import { useReviewFocus } from "../editor/review-focus";
import CommentInspector from "./CommentInspector.vue";
import CommentRail from "./CommentRail.vue";
import { defineLazyTool } from "../utils/chunk-load";
import { formatRelativeTime } from "../utils/presentation";
import DocumentTitle from "./DocumentTitle.vue";
import DocumentSidebar from "./DocumentSidebar.vue";
import { useDocumentSidebar } from "../editor/document-sidebar";
import DocumentOutlineRail, { type OutlineHeading } from "./DocumentOutlineRail.vue";
import EditorHeader from "./EditorHeader.vue";
import BlockControls from "./BlockControls.vue";
import ImageAltEditor from "./ImageAltEditor.vue";
import EditorToolbar from "./EditorToolbar.vue";
import OfflineRescueBanner from "./OfflineRescueBanner.vue";
import ReviewBar from "./ReviewBar.vue";
import DocumentBacklinks from "./DocumentBacklinks.vue";
import { clipboardText } from "../editor/clipboard-text";
import { WikiLinks, type WikiMenu } from "../editor/wiki-links";
import { runSuggestTextEdit } from "../editor/extensions";
import SlashCommandMenu from "./SlashCommandMenu.vue";

export interface ParaphTestHook {
  readonly editor: Editor;
  getHtml: () => string;
  getJson: () => JSONContent;
  getPeerId: () => string;
  getWsUrl: () => string;
  getActorKey: () => string;
  getOpenSuggestionCount: () => number;
  exportSnapshot: () => number[];
  getConnectionStatus: () => string;
  isHydrated: () => boolean;
  isEditable: () => boolean;
  getRole: () => DocRole;
  getMode: () => EditorInteractionMode;
  hasUnsentEdits: () => boolean;
  getSyncError: () => SyncErrorInfo | null;
  getAccessRevoked: () => boolean;
  setOffline: (offline: boolean) => void;
  triggerUndo: () => boolean;
  triggerRedo: () => boolean;
  suggestTextEdit: (
    from: number,
    to: number,
    insertText: string,
  ) => { sugId: string; removedEmptySuggestion: boolean } | null;
  suggestFormatEdit: (
    from: number,
    to: number,
    markType: WasmSuggestFormatMarkType,
    op: WasmSuggestFormatOp,
  ) => { sugId: string } | null;
  withdrawOwnSuggestion: (sugId: string) => boolean;
}

declare global {
  interface Window {
    __PARAPH_TEST_HOOK__?: ParaphTestHook;
  }
}

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const session = useDocSessionStore();
const suggestions = useSuggestionsStore();
const palette = usePaletteStore();
const opening = useOpeningStore();
const versions = useVersionsStore();
const approvals = useApprovalsStore();
const epochConflict = shallowRef<EpochConflict | null>(null);
const canWriteHistory = computed(() =>
  session.canEditRole && session.isHydrated && session.connectionStatus === "connected" && !isSessionLocked(),
);
const canDecideReview = computed(() =>
  auth.user !== null && session.role !== "view" && session.connectionStatus === "connected" && !isSessionLocked(),
);
const reviewRequested = computed(() => canDecideReview.value && approvals.reviewers.some(reviewer =>
  reviewer.reviewerId === auth.user?.id &&
  (reviewer.status === "pending" || (reviewer.status === "approved" && approvals.report?.freshness?.status === "outdated")),
));
const canReplyToSuggestion = computed(() => canComment.value &&
  (session.mode !== "viewing" || session.role === "comment"));

const editorRef = shallowRef<Editor | undefined>(undefined);
const editorCanvas = shallowRef<HTMLElement | null>(null);
const wikiMenu = shallowRef<WikiMenu | null>(null);
const slashMenu = shallowRef<SlashMenu | null>(null);
const markdown = ref(false);
const focusMarkdown = ref(false);
const blockedDeepLinks = new Set<string>();
const editorComments = useEditorComments(editorRef, editorCanvas, showRichForNavigation);
const { comments, canComment, coarse, mobile, selection } = editorComments;
useReviewFocus(() => {
  // On a touch screen the editor would open the keyboard.
  if (!coarse.value && !markdown.value && editorRef.value?.isEditable) editorRef.value.view.focus();
  else document.getElementById("main-content")?.focus();
});
const shareDialogOpen = ref(false);
const shareDialogRequested = ref(false);
watch(shareDialogOpen, (open) => { if (open) shareDialogRequested.value = true; });

const RawMarkdownEditor = defineLazyTool(() => import("./RawMarkdownEditor.vue"), {
  name: () => t("app.toolMarkdownEditor"),
  open: markdown,
  onFailure: (wasOpen) => {
    if (!wasOpen) return;
    syncEditorEditable();
    if (focusMarkdown.value) void nextTick(() => editorRef.value?.view.focus());
  },
});
const ReviewSignOffPanel = defineLazyTool(() => import("./ReviewSignOffPanel.vue"), {
  name: () => t("app.toolReviewApprovals"),
  open: toRef(approvals, "open"),
});
const ShareDialog = defineLazyTool(() => import("./ShareDialog.vue"), {
  name: () => t("app.toolSharingSettings"),
  open: shareDialogOpen,
  onFailure: () => { shareDialogRequested.value = false; },
});
const VersionHistoryDrawer = defineLazyTool(() => import("./VersionHistoryDrawer.vue"), {
  name: () => t("app.toolVersionHistory"),
  open: toRef(versions, "open"),
});
const source = ref<InstanceType<typeof RawMarkdownEditor>>();
const sourceDoc = shallowRef<LoroDoc>();
const outlineDoc = shallowRef<ProseMirrorNode>();
const outlineStorageKey = "paraph.outlineOpen";
const outlineViewport = shallowRef<HTMLElement | null>(null);
const outlineOpen = ref(false);
try {
  outlineOpen.value = localStorage.getItem(outlineStorageKey) === "true";
} catch {
  // The outline still works when storage is unavailable.
}
const outlineVisible = computed(() => outlineOpen.value && !markdown.value && session.isHydrated && !isSessionLocked());

function toggleOutline() {
  const next = !outlineVisible.value;
  if (next && !showRichForNavigation()) return;
  outlineOpen.value = next;
  try {
    localStorage.setItem(outlineStorageKey, String(outlineOpen.value));
  } catch {
    // Keep the preference for the current session.
  }
}

const { space: docsSpace, open: docsOpen, toggle: toggleDocs } = useDocumentSidebar(outlineVisible, toggleOutline);

const outlineSnapshot = shallowRef<ProseMirrorNode>();
watch(outlineDoc, (doc, _, onCleanup) => {
  if (!doc) {
    outlineSnapshot.value = undefined;
    return;
  }
  const timer = setTimeout(() => { outlineSnapshot.value = doc; }, 80);
  onCleanup(() => clearTimeout(timer));
});
const outlineHeadings = computed(() => {
  const headings: OutlineHeading[] = [];
  outlineSnapshot.value?.descendants((node, pos) => {
    const level: unknown = node.attrs.level;
    if (node.type.name !== "heading" || (level !== 1 && level !== 2 && level !== 3 && level !== 4)) return;
    const title = node.textContent.trim();
    if (title) headings.push({ index: headings.length, pos, level, title });
  });
  return headings;
});
const outlineWords = computed(() => {
  const doc = outlineSnapshot.value;
  if (!doc) return 0;
  const text = doc.textBetween(0, doc.content.size, " ", " ").trim();
  return text ? text.split(/\s+/u).length : 0;
});
const sourceActor = computed(() => ({
  actor_key: session.actorKey, display_name: session.displayName, role: session.role,
}));
const sourceMode = computed(() => {
  if (isSessionLocked() || !session.isHydrated || !session.actorKey) return "readOnly";
  if (session.mode === "editing" && session.canEditRole) return "edit";
  if (session.mode === "suggesting" && session.canSuggestRole) return "suggest";
  return "readOnly";
});
const anchoredTexts = computed(() => {
  const ids = new Set<string>();
  for (const thread of comments.threads.values()) {
    if (thread.anchorOrphaned) continue;
    if (thread.startCursor && thread.startContainerId) ids.add(thread.startContainerId);
    if (thread.endCursor && thread.endContainerId) ids.add(thread.endContainerId);
  }
  return [...ids];
});
const sourceComments = computed(() => {
  // The rich editor remains attached and changes this node when Loro updates.
  if (!markdown.value || !sourceDoc.value || !outlineDoc.value) return [];
  return resolveSourceComments(sourceDoc.value, comments.threads.values());
});
const imageUpload = {
  docId: () => session.docUuid,
  canUpload: () => Boolean(!auth.demo && session.docUuid && !markdown.value && sourceMode.value === "edit"),
  onError: (error: unknown) => showOperationError(t("editor.couldNotInsertImage"), error),
  onInserted: () => suggestions.notify(t("editor.imageAltHint")),
};
let collabClient: DocCollabClient | null = null;
let pendingSocket: ReturnType<typeof openDocumentSocket> | undefined;
let activeSuggestController: SuggestModeController | null = null;
let metadataRequestToken = 0;
let metadataInFlightToken: number | null = null;
let focusOnHydration = false;
let focusFirstEmpty = false;
let focusFrame = 0;
let mountSequence = 0;
let isUnmounted = false;
let approvalRefreshTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleApprovalRefresh() {
  if (!session.docUuid || session.connectionStatus !== "connected" || (!approvals.open && approvals.reviewStatus !== "approved_outdated")) return;
  clearTimeout(approvalRefreshTimer);
  approvalRefreshTimer = setTimeout(() => {
    if (session.connectionStatus === "connected" && (approvals.open || approvals.reviewStatus === "approved_outdated") && !isSessionLocked()) {
      void approvals.refresh(session.docUuid);
    }
  }, approvals.open ? 250 : 2500);
}

function parseRole(raw: unknown): DocRole {
  if (
    raw === "view" ||
    raw === "comment" ||
    raw === "suggest" ||
    raw === "edit" ||
    raw === "owner"
  ) {
    return raw;
  }
  return "edit";
}

function defaultModeForRole(role: DocRole): EditorInteractionMode {
  if (role === "edit" || role === "owner") {
    return "editing";
  }
  if (role === "suggest") {
    return "suggesting";
  }
  return "viewing";
}

function parseColorIndex(raw: unknown, fallbackName: string): number {
  if (typeof raw === "string" && raw.trim() !== "") {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isNaN(parsed)) {
      return ((parsed % 8) + 8) % 8;
    }
  }
  let hash = 0;
  for (let i = 0; i < fallbackName.length; i += 1) {
    hash = (hash * 31 + fallbackName.charCodeAt(i)) >>> 0;
  }
  return hash % 8;
}

function isSessionLocked(): boolean {
  return session.syncError?.code === "DEMO_BUSY" || session.docTrashed || session.accessRevoked || session.accessDenied || session.loadFailure !== null || epochConflict.value !== null;
}

function refreshUndoRedoFlags(ed: { state: EditorState }): void {
  session.canUndo = canUndo(ed.state);
  session.canRedo = canRedo(ed.state);
}

function syncEditorEditable(): void {
  const nextEditable =
    session.isHydrated && session.mode !== "viewing" && !markdown.value && !isSessionLocked();
  editorRef.value?.setEditable(nextEditable);
}

async function loadDocMetadata(slug: string, token: number): Promise<void> {
  if (metadataInFlightToken === token) return;
  metadataInFlightToken = token;
  try {
    const record = await getDoc(slug);
    if (token !== metadataRequestToken || isUnmounted) {
      return;
    }
    session.applyDocRecord(record);
    document.title = `${record.title} · Calliope`;
    if (record.trashedAt !== null) {
      collabClient?.markDocTrashed();
      syncEditorEditable();
    }
  } catch (err) {
    if (token !== metadataRequestToken || isUnmounted) {
      return;
    }
    if (err instanceof ApiClientError) {
      if (err.status === 401) {
        auth.invalidate();
        void router.replace({
          name: "login",
          query: { next: route.fullPath },
        });
        return;
      }
      if (err.status === 403) {
        session.accessDenied = true;
        session.connectionStatus = "offline";
        syncEditorEditable();
        return;
      }
    }
    console.warn(`Unable to load document metadata for '${slug}':`, err);
  } finally {
    if (metadataInFlightToken === token) metadataInFlightToken = null;
  }
}

interface ResetSeed {
  snapshotBytes: Uint8Array;
  snapshotEpoch: number;
  restoreEpoch: number;
}

async function mountDocumentSession(resetSeed?: ResetSeed): Promise<void> {
  teardownSession(!resetSeed);
  const seq = ++mountSequence;
  const focusRequest: unknown = window.history.state?.focusEditor;
  focusOnHydration = focusRequest === true || focusRequest === "firstEmpty";
  focusFirstEmpty = focusRequest === "firstEmpty";
  if (focusOnHydration) {
    window.history.replaceState({ ...window.history.state, focusEditor: false }, "");
  }
  shareDialogOpen.value = false;

  const slug =
    typeof route.params["slug"] === "string" && route.params["slug"].length > 0
      ? route.params["slug"]
      : "spike";

  const token = ++metadataRequestToken;
  session.resetDocMetadata(slug);
  document.title = `${slug} · Calliope`;
  session.connectionStatus = "connecting";
  session.isHydrated = false;
  session.role = "view";
  session.mode = "viewing";
  session.wasmReady = false;
  session.simulateOffline = false;
  session.syncError = null;

  // The HTML carries the session, so auth is known before mount. With dev open access
  // the WebSocket may create the document, so it opens only after the metadata.
  const sessionAuth = auth.loaded && !auth.devOpenAccess;
  const socket = sessionAuth
    ? openDocumentSocket(slug, { initialSync: resetSeed ? undefined : "fresh" })
    : undefined;
  pendingSocket = socket;
  try {
    await bindDocumentSession({ seq, slug, token, socket, resetSeed });
  } finally {
    socket?.cancel();
    if (pendingSocket === socket) pendingSocket = undefined;
  }
}

async function bindDocumentSession({ seq, slug, token, socket, resetSeed }: {
  seq: number;
  slug: string;
  token: number;
  socket: ReturnType<typeof openDocumentSocket> | undefined;
  resetSeed: ResetSeed | undefined;
}): Promise<void> {
  const wasm = ensureParaphCoreWasm().then(
    (): { ready: true } => ({ ready: true }),
    (error: unknown): { ready: false; error: unknown } => ({ ready: false, error }),
  );
  const metadata = socket ? getDoc(slug) : null;
  void metadata?.catch(() => undefined);

  if (!auth.loaded) {
    try {
      await auth.loadMe();
    } catch {
      // Continue with current auth state if auth/me is transiently unreachable.
    }
  }
  if (seq !== mountSequence || isUnmounted) {
    return;
  }

  let userName: string;
  let userRole: DocRole = "view";
  let userColor: number;
  let initialMode: EditorInteractionMode = "viewing";
  const devOpenAccess = auth.devOpenAccess;

  if (devOpenAccess) {
    const rawName = route.query["name"];
    userName =
      typeof rawName === "string" && rawName.trim().length > 0
        ? rawName.trim()
        : "Alice";
    userColor = parseColorIndex(route.query["color"], userName);
  } else {
    try {
      const record = await (metadata ?? getDoc(slug));
      if (seq !== mountSequence || isUnmounted) {
        return;
      }
      session.applyDocRecord(record);
      document.title = `${record.title} · Calliope`;
      userRole = record.effectiveRole ?? "view";
      initialMode = defaultModeForRole(userRole);
      userName = auth.user?.displayName ?? t("common.guest");
      userColor = auth.user?.colorIndex ?? 0;

      if (record.trashedAt !== null) {
        session.displayName = userName;
        session.role = userRole;
        session.colorIndex = userColor;
        session.mode = "viewing";
        session.connectionStatus = "offline";
        syncEditorEditable();
        return;
      }
    } catch (err) {
      if (seq !== mountSequence || isUnmounted) {
        return;
      }
      if (err instanceof ApiClientError) {
        if (err.status === 401) {
          if (auth.authenticated) auth.invalidate();
          void router.replace({
            name: "login",
            query: { next: route.fullPath },
          });
          return;
        }
        if (err.status === 403) {
          session.accessDenied = true;
          session.role = "view";
          session.mode = "viewing";
          session.connectionStatus = "offline";
          syncEditorEditable();
          return;
        }
        if (err.status === 410) {
          session.docTrashed = true;
          session.role = "view";
          session.mode = "viewing";
          session.connectionStatus = "offline";
          syncEditorEditable();
          return;
        }
      }
      session.loadFailure = err instanceof ApiClientError && err.status === 404 ? "notFound" : "error";
      session.role = "view";
      session.mode = "viewing";
      session.connectionStatus = "offline";
      document.title = `${t(session.loadFailure === "notFound" ? "editor.docNotFound" : "editor.docLoadFailed")} · Calliope`;
      syncEditorEditable();
      return;
    }
  }

  const wasmResult = await wasm;
  if (seq !== mountSequence || isUnmounted) {
    return;
  }
  if (!wasmResult.ready) {
    session.connectionStatus = "offline";
    console.error("Failed to initialize paraph-core WASM:", wasmResult.error);
    return;
  }

  session.displayName = userName;
  session.role = userRole;
  session.colorIndex = userColor;
  session.mode = initialMode;

  let awaitingDevRole = devOpenAccess;
  const client = new DocCollabClient({
    slug,
    name: userName,
    role: userRole,
    colorIndex: userColor,
    mode: initialMode,
    devIdentity: devOpenAccess
      ? { name: userName, role: parseRole(route.query["role"]), colorIndex: userColor }
      : undefined,
    initialSnapshot: resetSeed?.snapshotBytes,
    initialSnapshotEpoch: resetSeed?.snapshotEpoch,
    initialRestoreEpoch: resetSeed?.restoreEpoch,
    callbacks: {
      sourceDraft: () => source.value?.draft(),
      onAccountChanged: () => window.location.reload(),
      onDocumentChange: () => {
        approvals.documentChanged(client.doc.frontiersHash());
        scheduleApprovalRefresh();
      },
      onStatusChange: (status) => {
        session.connectionStatus = status;
        if (
          devOpenAccess &&
          status === "reconnecting" &&
          !session.isHydrated &&
          session.docUuid.length === 0
        ) {
          void loadDocMetadata(slug, token);
        }
      },
      onHydrationChange: (hydrated) => {
        session.isHydrated = hydrated;
        suggestions.refresh();
        syncEditorEditable();
      },
      onAuthStatus: (authMsg) => {
        if (session.syncError?.code === "DEMO_BUSY") session.syncError = null;
        session.ephemeralKey = authMsg.ephemeralKey;
        session.actorKey = authMsg.actorKey;
        // Direct edits made before losing edit access cannot be undone as suggestions.
        if (session.role !== authMsg.role) suggestions.clearUndo();
        session.role = authMsg.role;
        session.snapshotEpoch = authMsg.snapshotEpoch;
        session.restoreEpoch = authMsg.restoreEpoch;
        if (authMsg.displayName) {
          session.displayName = authMsg.displayName;
        }
        if (typeof authMsg.colorIndex === "number") {
          session.colorIndex = authMsg.colorIndex;
        }

        const clampedMode = awaitingDevRole
          ? defaultModeForRole(authMsg.role)
          : clampModeForRole(session.mode, authMsg.role);
        awaitingDevRole = false;
        if (clampedMode !== session.mode) {
          session.mode = clampedMode;
          collabClient?.setMode(clampedMode);
        }
        syncEditorEditable();

        if (session.docUuid.length === 0) {
          void loadDocMetadata(slug, token);
        }

        if (authMsg.errorCode && authMsg.errorCode !== "ERR_ACCESS_REVOKED") {
          session.syncError = {
            code: authMsg.errorCode,
            reason: authMsg.reason ?? "",
          };
          suggestions.notify(localizeSyncReason(authMsg.reason));
        }
      },
      onDemoFull: () => {
        session.syncError = { code: "DEMO_BUSY", reason: t("editor.demoBusyReason") };
        syncEditorEditable();
      },
      onWriteRejected: (reason) => suggestions.notify(localizeSyncReason(reason)),
      onSuggestRejected: (error) => suggestions.showError(error),
      onAccessRevoked: (reason) => {
        session.accessRevoked = true;
        session.accessRevokedReason = reason ?? "";
        session.syncError = {
          code: "ERR_ACCESS_REVOKED",
          reason: reason ?? t("status.accessRevoked"),
        };
        shareDialogOpen.value = false;
        syncEditorEditable();
      },
      onPeersChange: (peers) => {
        session.peers = peers;
        suggestions.rememberPeers();
      },
      onWasmSummary: (valid, summary, version) => {
        session.wasmReady = true;
        session.wasmVersion = version;
        session.schemaValid = valid;
        session.docSummary = summary;
        scheduleApprovalRefresh();
      },
      onFullReset: (snapshotBytes, snapshotEpoch, restoreEpoch) => {
        void mountDocumentSession({ snapshotBytes, snapshotEpoch, restoreEpoch });
      },
      onEpochConflict: (conflict) => {
        epochConflict.value = conflict;
        session.isHydrated = false;
        session.syncError = { code: conflict.errorCode, reason: conflict.reason ?? "" };
        markdown.value = false;
        versions.open = false;
        approvals.open = false;
        shareDialogOpen.value = false;
        syncEditorEditable();
      },
      onDocEvent: (event) => {
        if (event.type === "doc.updated") {
          session.applyDocRecord(event.data);
          document.title = `${event.data.title} · Paraph`;
          syncEditorEditable();
        } else if (event.type === "doc.trashed") {
          if (
            event.data.id.length === 0 ||
            session.docUuid.length === 0 ||
            event.data.id === session.docUuid
          ) {
            session.docTrashed = true;
            shareDialogOpen.value = false;
            collabClient?.markDocTrashed();
            syncEditorEditable();
          }
        } else if (event.type === "version.created" || event.type === "approval.updated") {
          if (session.docUuid === event.data.id) {
            versions.onVersionCreated(event.data.id);
            if (event.type === "version.created") {
              scheduleApprovalRefresh();
            } else {
              clearTimeout(approvalRefreshTimer);
              approvals.onApprovalUpdated(event.data.id);
              if (approvals.open) void versions.load(event.data.id);
            }
          }
        } else {
          comments.upsert(event.data.comment);
        }
      },
    },
  });
  collabClient = client;
  approvals.documentChanged(client.doc.frontiersHash());
  session.isHydrated = client.isHydrated();

  const suggestController: SuggestModeController = {
    getMode: () => session.mode,
    applyTextEdit: (containerId, start, end, text) =>
      isSessionLocked() ? null : client.applyWasmSuggestTextEdit(containerId, start, end, text),
    applyFormatEdit: (containerId, start, end, mark, op, attrs, id) =>
      isSessionLocked() ? null : client.applyWasmSuggestFormatEdit(containerId, start, end, mark, op, attrs, id),
    rejected: (reason) => suggestions.notify(t(`suggestions.${reason}`)),
    applyBlockEdit: (operation) => {
      if (isSessionLocked() || !session.isHydrated || !session.actorKey || session.mode !== "suggesting") return null;
      try {
        return operation(JSON.stringify({
          actor_key: session.actorKey, display_name: session.displayName, role: session.role,
        }), suggestionId(), Date.now());
      } catch (error) {
        suggestions.showError(error);
        return null;
      }
    },
  };
  activeSuggestController = suggestController;

  // Always start non-editable until initial server SyncStep2/FullReset hydration completes.
  const editor = new Editor({
    editable:
      session.isHydrated && initialMode !== "viewing" && !isSessionLocked(),
    editorProps: {
      attributes: {
        "aria-label": t("editor.bodyAria"),
      },
      clipboardTextSerializer: (slice) => clipboardText(slice.content),
    },
    extensions: [
      ...createParaphEditorExtensions(
        client.doc,
        client.ephemeralStore,
        imageUpload,
        suggestController,
        (authorId) => suggestions.authorSlot(authorId),
      ),
      WikiLinks.configure({
        enabled: () => session.mode !== "viewing" && !isSessionLocked(),
        canList: () => auth.authenticated || auth.devOpenAccess,
        navigate: slug => {
          // Keys pressed while the other document loads must not reach this one.
          editorRef.value?.view.dom.blur();
          void router.push("/d/" + slug);
        },
        insert(view, from, to, text) {
          if (isSessionLocked() || !view.editable) return;
          if (session.mode === "suggesting") runSuggestTextEdit(view, suggestController, from, to, text, "forward");
          else if (session.mode === "editing") view.dispatch(view.state.tr.insertText(text, from, to));
        },
        show: menu => { wikiMenu.value = menu; },
        error: error => showOperationError(t("editor.couldNotLoadDocuments"), error),
      }),
      SlashCommands.configure({
        isEnabled: () => session.mode === "editing",
        onChange: (menu) => { slashMenu.value = menu; },
      }),
    ],
    onTransaction: ({ editor: ed, transaction }) => {
      if (transaction.docChanged) outlineDoc.value = ed.state.doc;
      refreshUndoRedoFlags(ed);
      editorComments.onTransaction(ed);
    },
  });

  editorRef.value = editor;
  sourceDoc.value = client.doc;
  outlineDoc.value = editor.state.doc;
  suggestions.attach(client.doc, loroUndoPluginKey.getState(editor.state), (id) => {
    const range = suggestionRange(editor.state.doc, id);
    return range ? captureCommentAnchor(editor.state, range) : null;
  });
  refreshUndoRedoFlags(editor);
  syncEditorEditable();

  window.__PARAPH_TEST_HOOK__ = {
    editor,
    getHtml: () => editor.getHTML(),
    getJson: () => editor.getJSON(),
    getPeerId: () => client.peerId,
    getWsUrl: () => client.getWsUrl(),
    getActorKey: () => session.actorKey,
    getOpenSuggestionCount: suggestions.getOpenCount,
    exportSnapshot: () => Array.from(client.exportSnapshot()),
    getConnectionStatus: () => session.connectionStatus,
    isHydrated: () => session.isHydrated,
    isEditable: () => editor.isEditable,
    getRole: () => session.role,
    getMode: () => session.mode,
    hasUnsentEdits: () => client.hasUnsentEdits(),
    getSyncError: () => session.syncError,
    getAccessRevoked: () => session.accessRevoked,
    setOffline: (offline: boolean) => {
      session.simulateOffline = offline;
      client.setSimulateOffline(offline);
    },
    triggerUndo: () =>
      isSessionLocked()
        ? false
        : undo(editor.view.state, editor.view.dispatch, editor.view),
    triggerRedo: () =>
      isSessionLocked()
        ? false
        : redo(editor.view.state, editor.view.dispatch, editor.view),
    suggestTextEdit: (from: number, to: number, insertText: string) => {
      const loroState = loroSyncPluginKey.getState(editor.view.state);
      if (!loroState) {
        return null;
      }
      const resolved = resolvePmRangeToLoroText(
        loroState.doc,
        loroState.mapping,
        editor.view.state.doc,
        from,
        to,
      );
      if (!resolved) {
        return null;
      }
      return suggestController.applyTextEdit(
        resolved.containerId,
        resolved.startUtf16,
        resolved.endUtf16,
        insertText,
      );
    },
    suggestFormatEdit: (
      from: number,
      to: number,
      markType: WasmSuggestFormatMarkType,
      op: WasmSuggestFormatOp,
    ) => {
      const loroState = loroSyncPluginKey.getState(editor.view.state);
      if (!loroState) {
        return null;
      }
      const resolved = resolvePmRangeToLoroText(
        loroState.doc,
        loroState.mapping,
        editor.view.state.doc,
        from,
        to,
      );
      if (!resolved) {
        return null;
      }
      return suggestController.applyFormatEdit(
        resolved.containerId,
        resolved.startUtf16,
        resolved.endUtf16,
        markType,
        op,
        null,
      );
    },
    withdrawOwnSuggestion: (sugId: string) =>
      isSessionLocked() ? false : client.withdrawOwnSuggestion(sugId),
  };
  client.connectWebSocket(devOpenAccess ? undefined : socket);
}

function teardownSession(saveSource = true): void {
  pendingSocket?.cancel();
  pendingSocket = undefined;
  clearTimeout(approvalRefreshTimer);
  blockedDeepLinks.clear();
  versions.reset();
  approvals.reset();
  epochConflict.value = null;
  if (saveSource && sourceMode.value === "edit") source.value?.finishEditing();
  source.value?.dispose();
  markdown.value = false;
  sourceDoc.value = undefined;
  outlineDoc.value = undefined;
  suggestions.reset();
  editorComments.reset();
  metadataRequestToken += 1;
  if (window.__PARAPH_TEST_HOOK__) {
    delete window.__PARAPH_TEST_HOOK__;
  }
  activeSuggestController = null;
  editorRef.value?.destroy();
  editorRef.value = undefined;
  collabClient?.destroy();
  collabClient = null;
}

async function recoverOfflineCopy(slug?: string): Promise<void> {
  await collabClient?.discardLocalStateAndResync(async () => {
    epochConflict.value = null;
    if (slug) await router.push({ name: "document", params: { slug } });
    else await mountDocumentSession();
  });
}

watch(() => [session.docUuid, session.connectionStatus], () => {
  if (collabClient) approvals.documentChanged(collabClient.doc.frontiersHash());
  if (session.docUuid && session.connectionStatus === "connected") {
    void approvals.refresh(session.docUuid);
  }
});

function suggestLink(href: string | null) {
  const editor = editorRef.value;
  if (!editor?.isEditable || isSessionLocked() || !activeSuggestController || session.mode !== "suggesting") return false;
  return applySuggestFormatOnSelection(editor.view, activeSuggestController, "link", href ? { href } : null);
}

function handleSuggestFormat(
  markType: "bold" | "italic" | "strike" | "code",
): void {
  const ed = editorRef.value;
  if (
    isSessionLocked() ||
    !ed ||
    !activeSuggestController ||
    session.mode !== "suggesting"
  ) {
    return;
  }
  if (!applySuggestFormatOnSelection(ed.view, activeSuggestController, markType)) activeSuggestController.rejected("formatNeedsText");
  ed.commands.focus();
}

function handleSuggestBlock(type: WasmBlockConversion, attrs: WasmNodeAttrs) {
  const editor = editorRef.value;
  if (!editor || !activeSuggestController) return;
  suggestBlockStyle(editor.view, activeSuggestController, type, attrs);
  editor.view.focus();
}

function focusMarginCard(id: string, scroll = false) {
  if (!suggestions.byId.has(id)) {
    editorComments.focusThread(id);
    return;
  }
  if (!showRichForNavigation()) return;
  editorComments.activate(id);
  if (scroll) void nextTick(() => {
    editorCanvas.value?.querySelector(`[data-suggestion-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "center" });
  });
}

watch(
  () => {
    const { comment, suggestion, review } = route.query;
    const thread = typeof comment === "string" ? comments.threads.get(comment) : undefined;
    return {
      commentKey: typeof comment === "string" ? `comment:${comment}` : null,
      suggestionKey: typeof suggestion === "string" ? `suggestion:${suggestion}` : null,
      suggestion: typeof suggestion === "string" ? suggestion : null,
      review,
      thread,
      threadHasCard: !!thread && (!thread.suggestionId || suggestions.byId.has(thread.suggestionId)),
      hasSuggestion: typeof suggestion === "string" && suggestions.byId.has(suggestion),
      ready: !!editorRef.value && !!session.docUuid && session.isHydrated && !isSessionLocked(),
      roomSynced: session.connectionStatus === "connected",
      commentsLoaded: comments.loadedDocId === session.docUuid,
      draftDirty: source.value?.dirty,
    };
  },
  ({ commentKey, suggestionKey, suggestion, review, thread, threadHasCard, hasSuggestion, ready, roomSynced, commentsLoaded }) => {
    for (const key of blockedDeepLinks) {
      if (key !== commentKey && key !== suggestionKey) blockedDeepLinks.delete(key);
    }
    if (!ready || route.name !== "document" || (!commentKey && !suggestionKey && review !== "1")) return;
    const query = { ...route.query };
    function clearLink(kind: "comment" | "suggestion", key: string) {
      delete query[kind];
      blockedDeepLinks.delete(key);
    }

    if (commentKey) {
      if (thread && threadHasCard && showRichForNavigation(commentKey) && editorComments.focusThread(thread.id)) {
        if (thread.status === "open" || thread.suggestionId) comments.drawerOpen = false;
        clearLink("comment", commentKey);
      } else if (!threadHasCard && roomSynced && commentsLoaded) {
        suggestions.notify(t("editor.commentUnavailable"));
        clearLink("comment", commentKey);
      }
    }
    if (suggestionKey && suggestion !== null) {
      if (hasSuggestion && showRichForNavigation(suggestionKey)) {
        comments.drawerOpen = false;
        suggestions.showInViewing = true;
        editorComments.activate(suggestion);
        void nextTick(() => {
          if (suggestions.activeId !== suggestion) return;
          const card = document.querySelector(`[data-suggestion-card="${CSS.escape(suggestion)}"]`);
          card?.scrollIntoView({ block: "nearest" });
        });
        clearLink("suggestion", suggestionKey);
      } else if (!hasSuggestion && roomSynced) {
        suggestions.notify(t("editor.suggestionUnavailable"));
        clearLink("suggestion", suggestionKey);
      }
    }
    if (review === "1") {
      approvals.open = true;
      delete query.review;
    }
    if ((commentKey && !("comment" in query)) || (suggestionKey && !("suggestion" in query)) || review === "1") {
      void router.replace({ query, hash: route.hash });
    }
  },
  { flush: "post" },
);

// The document can hydrate before EditorContent mounts the view. Until then the editor reports itself
// as not editable, so keep the request until focus lands or the user moves it elsewhere.
function focusWhenReady() {
  cancelAnimationFrame(focusFrame);
  // Text typed while the document was opening goes in even if the focus has moved on.
  const typed = opening.active && opening.slug === route.params["slug"];
  if ((!focusOnHydration && !typed) || isUnmounted) return;
  const active = document.activeElement;
  const elsewhere = active && active !== document.body && active.id !== "main-content" && active !== opening.field;
  if (elsewhere && !typed) {
    focusOnHydration = false;
    return;
  }
  const editor = editorRef.value;
  if (!editor || !session.isHydrated || sourceMode.value === "readOnly" || markdown.value) return;
  if (editor.isEditable && editor.view.dom.isConnected) {
    const text = typed ? opening.take() : "";
    if (text === undefined) {
      focusFrame = requestAnimationFrame(focusWhenReady);
      return;
    }
    if (focusFirstEmpty) {
      let empty: number | undefined;
      editor.state.doc.descendants((node, pos) => {
        if (empty === undefined && node.isTextblock && node.content.size === 0) empty = pos + 1;
        return empty === undefined;
      });
      if (empty !== undefined) editor.commands.setTextSelection(empty);
      focusFirstEmpty = false;
    }
    if (!elsewhere) editor.view.focus();
    if (text) insertTypedText(editor, text);
    if (elsewhere || editor.view.hasFocus()) {
      focusOnHydration = false;
      return;
    }
  }
  focusFrame = requestAnimationFrame(focusWhenReady);
}
watch([editorRef, () => session.isHydrated, sourceMode], focusWhenReady, { flush: "post" });
watch(() => opening.active && opening.slug === route.params["slug"] && isSessionLocked(), (blocked) => {
  if (blocked) opening.fail(t("opening.notOpened"));
});

const emptyHint = computed(() => {
  const doc = outlineDoc.value;
  if (!doc || !session.isHydrated || sourceMode.value !== "edit") return undefined;
  const first = doc.firstChild;
  return doc.childCount === 1 && first?.type.name === "paragraph" && first.content.size === 0
    ? t("editor.emptyHint") : undefined;
});

function focusEmptySheet() {
  const editor = editorRef.value;
  if (editor?.isEditable && editor.isEmpty) editor.view.focus();
}

function handleCanvasClick(event: MouseEvent) {
  if (!window.getSelection()?.isCollapsed) return;
  const target = event.target instanceof Element ? event.target : null;
  const id = target?.closest<HTMLElement>(suggestionSelector)?.dataset.suggestionId;
  if (id && suggestions.visible) focusMarginCard(id);
  else editorComments.onCanvasClick(event);
}

function undoReview() {
  if (suggestions.undoDecision()) editorRef.value?.view.focus();
}

watch(() => suggestions.authorColors, () => {
  for (const span of editorCanvas.value?.querySelectorAll<HTMLElement>(suggestionSelector) ?? []) {
    const author = span.dataset.authorId;
    if (!author) continue;
    const slot = suggestions.authorSlot(author);
    for (const cssClass of span.classList) {
      if (/^a[1-8]$/.test(cssClass) && cssClass !== slot) span.classList.replace(cssClass, slot);
    }
  }
}, { flush: "post" });

watch(
  [() => suggestions.activeId, () => suggestions.hoveredId, () => suggestions.visible, outlineDoc],
  ([active, hovered, visible], [previousActive, previousHovered]) => {
    for (const id of new Set([active, hovered, previousActive, previousHovered])) {
      if (!id) continue;
      for (const span of editorCanvas.value?.querySelectorAll(`[data-suggestion-id="${CSS.escape(id)}"]`) ?? []) {
        span.classList.toggle("suggestion-highlighted", visible && (id === active || id === hovered));
      }
    }
  },
  { flush: "post" },
);

watch(() => session.mode, () => {
  if (editorRef.value) closeSlashMenu(editorRef.value.view);
  suggestions.showInViewing = false;
  if (session.mode === "viewing" && suggestions.byId.has(comments.activeId ?? "")) {
    comments.activeId = null;
    comments.sheetOpen = false;
  }
});

// The editor is a textbox, which has no expanded state, so the menus are announced instead.
const menuStatus = computed(() => {
  if (slashMenu.value) return t("editor.menuStatus", { name: t("slash.insertBlockAria"), count: slashMenu.value.items.length });
  if (wikiMenu.value) return t("editor.menuStatus", { name: t("editor.linkToDocument"), count: wikiMenu.value.items.length });
  return "";
});

function insertSlashCommand(command: SlashCommand): void {
  if (editorRef.value) runSlashCommand(editorRef.value, command);
}

function highlightSlashItem(index: number): void {
  if (editorRef.value) highlightSlashCommand(editorRef.value.view, index);
}

function handleToggleOffline(): void {
  if (!collabClient || isSessionLocked()) {
    return;
  }
  const next = !session.simulateOffline;
  session.simulateOffline = next;
  collabClient.setSimulateOffline(next);
}

function handleOpenShare(): void {
  if (
    !session.canManageSharing ||
    session.docUuid.length === 0 ||
    isSessionLocked()
  ) {
    return;
  }
  shareDialogOpen.value = true;
}

function handleSelectMode(nextMode: EditorInteractionMode): void {
  if (isSessionLocked() || nextMode === session.mode) {
    return;
  }
  if (nextMode === "editing" && !session.canEditRole) {
    return;
  }
  if (nextMode === "suggesting" && !session.canSuggestRole) {
    return;
  }
  if (source.value?.finishEditing() === false) return;
  const clamped = clampModeForRole(nextMode, session.role);
  session.mode = clamped;
  collabClient?.setMode(clamped);
  hapticLight();
  syncEditorEditable();
}

function showOperationError(message: string, error: unknown) {
  const detail = error instanceof Error ? error.message : String(error);
  suggestions.notify(detail ? `${message}. ${detail}` : message);
}

function notifyImported(stats: MarkdownDiffStats) {
  suggestions.notify(stats.warnings.length
    ? localizeMarkdownWarnings(stats.warnings).join(" ")
    : t("editor.importedSummary", { added: stats.blocksInserted, changed: stats.blocksModified, removed: stats.blocksDeleted }));
}

function handleAddImage() {
  if (editorRef.value) openImagePicker(editorRef.value, imageUpload);
}

function selectSurface(next: boolean, focus = false) {
  if (!sourceDoc.value || !session.isHydrated || isSessionLocked()) return false;
  if (next === markdown.value) return true;
  if (source.value?.finishEditing() === false) return false;
  if (!next && source.value?.warnings.length) suggestions.notify(localizeMarkdownWarnings(source.value.warnings).join(" "));
  focusMarkdown.value = next && focus;
  markdown.value = next;
  syncEditorEditable();
  if (!next && focus) void nextTick(() => editorRef.value?.view.focus());
  return true;
}

function showRichForNavigation(deepLinkKey?: string) {
  if (!markdown.value) return true;
  if (sourceMode.value === "suggest" && source.value?.dirty) {
    if (!deepLinkKey || !blockedDeepLinks.has(deepLinkKey)) {
      suggestions.notify(t("editor.submitOrDiscardDraft"));
      if (deepLinkKey) blockedDeepLinks.add(deepLinkKey);
    }
    return false;
  }
  return selectSurface(false);
}

async function jumpToHeading(pos: number, focusEditor = true) {
  if (!showRichForNavigation()) return;
  await nextTick();
  const editor = editorRef.value;
  const viewport = outlineViewport.value;
  const heading = editor?.view.nodeDOM(pos);
  if (!editor || !viewport || !(heading instanceof HTMLElement) ||
      editor.state.doc.nodeAt(pos)?.type.name !== "heading") return;
  if (focusEditor) {
    editor.commands.setTextSelection(pos + 1);
    editor.view.focus();
  }
  viewport.scrollTo({
    top: viewport.scrollTop + heading.getBoundingClientRect().top - viewport.getBoundingClientRect().top - 16,
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
  });
}

const unregisterPalette = palette.registerActions(() => {
  const actions: PaletteAction[] = [];
  if (!session.isHydrated || isSessionLocked()) return actions;
  actions.push({ id: "outline", label: t("palette.toggleOutline"), icon: PanelLeft, run: toggleOutline });
  if (docsSpace.value) actions.push({ id: "documents", label: t("palette.toggleDocuments"), icon: FolderTree, run: toggleDocs });
  for (const { pos, title, level } of outlineHeadings.value) {
    actions.push({
      id: `heading-${pos}`, label: title, group: "Jump to Heading", detail: `H${level}`,
      icon: Heading, run: () => jumpToHeading(pos),
    });
  }
  if (session.canEditRole && session.mode !== "editing") {
    actions.push({ id: "editing", label: t("palette.switchEditing"), icon: Pencil, run: () => handleSelectMode("editing") });
  }
  if (session.canSuggestRole && session.mode !== "suggesting") {
    actions.push({ id: "suggesting", label: t("palette.switchSuggesting"), icon: PenLine, run: () => handleSelectMode("suggesting") });
  }
  if (session.mode !== "viewing") {
    actions.push({ id: "viewing", label: t("palette.switchViewing"), icon: Eye, run: () => handleSelectMode("viewing") });
  }
  actions.push({
    id: "surface", label: t("palette.toggleRichMarkdown"), icon: CodeXml, detail: "⇧⌘M",
    run: () => { selectSurface(!markdown.value, true); },
  });
  if (suggestions.canReview && suggestions.openSuggestions.length > 0) {
    actions.push(
      { id: "accept-all", label: t("palette.acceptAllSuggestions"), icon: Check, run: suggestions.acceptAll },
      { id: "reject-all", label: t("palette.rejectAllSuggestions"), icon: X, run: suggestions.rejectAll },
    );
  }
  if (session.docUuid) {
    actions.push({
      id: "comment-history", label: t("palette.toggleCommentHistory"), icon: History,
      run: () => { comments.drawerOpen = !comments.drawerOpen; },
    });
    actions.push({
      id: "open-history", label: t("palette.openVersionHistory"), icon: History,
      run: () => { versions.open = true; },
    });
    if (approvals.report !== null) {
      actions.push({
        id: "open-review", label: t("palette.openReview"), icon: ShieldCheck,
        run: () => { approvals.open = true; },
      });
    }
    if (session.canManageSharing) actions.push({ id: "share", label: t("palette.openShare"), icon: Share2, detail: "⇧⌘S", run: handleOpenShare });
  }
  return actions;
});

function handleEditorKeydown(event: KeyboardEvent): void {
  const target = event.target instanceof Element ? event.target : null;
  if (event.key === "Escape" && !event.defaultPrevented && !event.isComposing && comments.drawerOpen &&
      target?.closest(".resolved-drawer, [data-testid='open-comment-history']") && !target.closest("input, textarea")) {
    comments.drawerOpen = false;
    document.querySelector<HTMLElement>("[data-testid='open-comment-history']")?.focus();
    return;
  }
  if (event.key === "Escape" && selection.value && !target?.closest(".selection-toolbar, input, textarea, dialog")) {
    editorComments.dismissSelection();
  }
  if (!event.defaultPrevented && !event.repeat && !event.isComposing &&
      (event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey &&
      event.key.toLowerCase() === "m" && !target?.closest('dialog, [role="dialog"]')) {
    if (selectSurface(!markdown.value, true)) event.preventDefault();
    return;
  }
  if (!markdown.value && session.mode !== "viewing" &&
      (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "z" &&
      !target?.closest('input, textarea, select, [role="textbox"]:not(.ProseMirror), dialog, [role="dialog"]') &&
      suggestions.toggleDecision(event.shiftKey)) {
    event.preventDefault();
    event.stopPropagation();
    editorRef.value?.view.focus();
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.altKey && !event.shiftKey &&
      event.code === "KeyM" && !markdown.value && editorComments.startDraft()) {
    event.preventDefault();
    return;
  }
  if (
    (event.metaKey || event.ctrlKey) &&
    event.shiftKey &&
    !event.altKey &&
    event.key.toLowerCase() === "s"
  ) {
    if (
      session.canManageSharing &&
      session.docUuid.length > 0 &&
      !isSessionLocked()
    ) {
      event.preventDefault();
      shareDialogOpen.value = true;
    }
  }
}

watch(sourceMode, (mode, previous) => {
  if (mode !== previous && !epochConflict.value && source.value?.dirty) collabClient?.rescueDraft();
}, { flush: "sync" });

function hasDraft() {
  return (opening.slug === route.params["slug"] && opening.text !== "") || source.value?.dirty || epochConflict.value !== null || collabClient?.hasUnsentEdits();
}

async function confirmLeave(): Promise<boolean> {
  if (sourceMode.value === "edit") source.value?.finishEditing();
  // Give the ordinary batch a chance to commit before prompting about a recent keystroke.
  if (session.connectionStatus === "connected" && collabClient?.hasUnsentEdits()) {
    await collabClient.waitForSave();
  }
  return !hasDraft() || window.confirm(t("editor.leaveConfirm"));
}

function warnBeforeUnload(event: BeforeUnloadEvent) {
  // Hand a recent Markdown keystroke to the document instead of leaving it in the source draft.
  if (sourceMode.value === "edit") source.value?.finishEditing();
  if (!hasDraft()) return;
  event.preventDefault();
  event.returnValue = true;
}

function sessionKey(location: RouteLocationNormalized) {
  const { name, role, color } = location.query;
  return JSON.stringify([location.params.slug, name, role, color]);
}

onBeforeRouteLeave(confirmLeave);
onBeforeRouteUpdate((to, from) => sessionKey(to) === sessionKey(from) || confirmLeave());
watch(() => sessionKey(route), () => { void mountDocumentSession(); });

watch(locale, () => {
  editorRef.value?.view.dom.setAttribute("aria-label", t("editor.bodyAria"));
});

const compactHeaderQuery = typeof window !== "undefined" ? window.matchMedia("(width < 1024px)") : null;
const compactHeader = ref(compactHeaderQuery?.matches ?? false);
function updateCompactHeader() {
  compactHeader.value = compactHeaderQuery?.matches ?? false;
}

onMounted(() => {
  window.addEventListener("beforeunload", warnBeforeUnload);
  compactHeaderQuery?.addEventListener("change", updateCompactHeader);
  isUnmounted = false;
  session.setTheme(session.theme);
  window.addEventListener("keydown", handleEditorKeydown, true);
  void mountDocumentSession();
});

onBeforeUnmount(() => {
  window.removeEventListener("beforeunload", warnBeforeUnload);
  compactHeaderQuery?.removeEventListener("change", updateCompactHeader);
  unregisterPalette();
  isUnmounted = true;
  cancelAnimationFrame(focusFrame);
  mountSequence += 1;
  window.removeEventListener("keydown", handleEditorKeydown, true);
  teardownSession();
});
</script>

<template>
  <div class="paraph-shell editor-shell">
    <EditorHeader
      :mobile="mobile"
      :compact-utilities="compactHeader"
      :outline-open="outlineVisible"
      :can-toggle-outline="session.isHydrated && !isSessionLocked()"
      :docs-open="docsOpen"
      :can-toggle-docs="docsSpace !== null && !isSessionLocked()"
      @toggle-outline="toggleOutline"
      @toggle-docs="toggleDocs"
      @toggle-offline="handleToggleOffline"
      @open-share="handleOpenShare"
      @imported="notifyImported"
    />

    <OfflineRescueBanner
      v-if="epochConflict"
      :conflict="epochConflict"
      :title="session.docTitle"
      :discard="recoverOfflineCopy"
      :open-copy="recoverOfflineCopy"
    />

    <VersionHistoryDrawer v-if="versions.open" :can-write="canWriteHistory" />
    <ReviewSignOffPanel
      v-if="approvals.open"
      :doc="sourceDoc"
      :can-request="canWriteHistory && auth.user !== null"
      :can-decide="canDecideReview"
    />

    <div v-if="session.syncError?.code === 'DEMO_BUSY'" class="doc-trashed-banner" role="alert">
      {{ session.syncError.reason }}
      <RouterLink to="/" class="btn">{{ t("common.backToDocuments") }}</RouterLink>
    </div>

    <div
      v-if="session.docTrashed"
      class="doc-trashed-banner"
      role="status"
      data-testid="doc-trashed-banner"
    >
      <span>{{ t("editor.docMovedToTrash") }}</span>
      <RouterLink to="/" class="btn" data-testid="btn-trashed-back-home">
        {{ t("common.backToDocuments") }}
      </RouterLink>
    </div>

    <div
      v-if="session.accessRevoked"
      class="doc-trashed-banner"
      role="alert"
      data-testid="access-revoked-banner"
    >
      <span>
        {{ session.accessRevokedReason
          ? t("editor.accessRevokedWithReason", { reason: session.accessRevokedReason })
          : t("editor.accessRevoked") }}
      </span>
      <RouterLink to="/" class="btn" data-testid="btn-revoked-back-home">
        {{ t("common.backToDocuments") }}
      </RouterLink>
    </div>

    <div
      v-if="session.accessDenied"
      class="doc-trashed-banner"
      role="alert"
      data-testid="access-denied-banner"
    >
      <span>{{ t("editor.accessDenied") }}</span>
      <RouterLink to="/" class="btn" data-testid="btn-denied-back-home">
        {{ t("common.backToDocuments") }}
      </RouterLink>
    </div>

    <div v-if="session.loadFailure" class="doc-trashed-banner" role="alert" data-testid="doc-load-failure">
      <span>{{ session.loadFailure === "notFound" ? t("editor.docNotFound") : t("editor.docLoadFailed") }}</span>
      <button v-if="session.loadFailure === 'error'" type="button" class="btn" data-testid="btn-retry-load" @click="mountDocumentSession()">
        {{ t("common.retry") }}
      </button>
      <RouterLink to="/" class="btn">{{ t("common.backToDocuments") }}</RouterLink>
    </div>

    <span hidden data-testid="wasm-status">{{ session.wasmReady ? `v${session.wasmVersion}` : "loading" }}</span>

    <section v-if="!epochConflict" class="editor-toolbar-region" :aria-label="t('toolbar.formattingAria')">
      <EditorToolbar
        :editor="editorRef"
        :markdown="markdown"
        :can-upload-image="imageUpload.canUpload()"
        :can-add-comment="canComment && !markdown"
        :selection="!slashMenu && !wikiMenu && !coarse && canComment && !markdown ? selection : null"
        :mobile="mobile"
        :suggest-link="suggestLink"
        :has-comment-selection="selection !== null || comments.draftAnchor !== null"
        @select-surface="selectSurface($event, true)"
        @add-image="handleAddImage"
        @add-comment="editorComments.startDraft()"
        @select-mode="handleSelectMode"
        @suggest-format="handleSuggestFormat"
        @suggest-block="handleSuggestBlock"
      />
    </section>

    <div v-if="reviewRequested" class="signoff-banner" role="status">
      <strong>{{ t("editor.reviewRequestedBanner") }}</strong>
      <button type="button" class="btn" @click="approvals.open = true">{{ t("editor.reviewDocument") }}</button>
    </div>
    <ReviewBar v-if="!epochConflict" @focus="focusMarginCard($event, true)" @undo="undoReview" />
    <main id="main-content" tabindex="-1" class="editor-workspace" :class="{ 'with-drawer': comments.drawerOpen }">
      <h1 v-if="markdown" class="sr-only">{{ session.docTitle || session.docId }}</h1>
      <DocumentSidebar v-if="docsSpace && docsOpen && !isSessionLocked()" :key="docsSpace.teamId ?? 'personal'"
        :team-id="docsSpace.teamId" :name="docsSpace.name" @close="toggleDocs" />
      <RawMarkdownEditor
        v-if="markdown && sourceDoc"
        ref="source"
        :loro-doc="sourceDoc"
        :focus-on-mount="focusMarkdown"
        :actor="sourceActor"
        :mode="sourceMode"
        :comments="sourceComments"
        :anchored-texts="anchoredTexts"
        :undo-manager="editorRef && loroUndoPluginKey.getState(editorRef.state)?.undoManager"
        @error="showOperationError(t('editor.couldNotSaveMarkdown'), $event)"
      />
      <DocumentOutlineRail v-if="outlineVisible" :editor="editorRef" :viewport="outlineViewport"
        :headings="outlineHeadings" :words="outlineWords"
        @jump="jumpToHeading($event, false)" @close="toggleOutline" />
      <div v-show="!markdown" ref="outlineViewport" class="workspace-split">
        <div class="document-sheet">
          <section class="reading-col" @click.self="focusEmptySheet">
            <div class="reading-measure">
              <DocumentTitle in-page />
              <h1 class="print-document-title">{{ session.docTitle || session.docId }}</h1>
              <div v-if="session.docUuid" class="doc-meta-row">
                <span v-for="tag in session.docTags" :key="tag" class="doc-meta-tag">#{{ tag }}</span>
                <span v-if="session.docOwnerName"><strong>{{ t("editor.ownerPrefix") }}</strong> {{ localizeSystemName(session.docOwnerName) }}</span>
                <time v-if="session.docUpdatedAt" :datetime="session.docUpdatedAt" class="tabular">
                  {{ t("time.updated", { time: formatRelativeTime(session.docUpdatedAt) }) }}
                </time>
              </div>
            </div>
            <div
              :class="[
                'reading-measure',
                'prose',
                session.mode === 'viewing' && !suggestions.visible ? 'viewing-clean' : '',
              ]"
              ref="editorCanvas"
              data-testid="editor-canvas"
              @click="handleCanvasClick"
            >
              <EditorContent :editor="editorRef" :data-empty-hint="emptyHint" />
              <BlockControls v-if="collabClient && editorRef && editorCanvas && !markdown && sourceMode === 'edit' && !slashMenu && !wikiMenu"
                :editor="editorRef" :canvas="editorCanvas" :presence="collabClient.ephemeralStore" />
              <ImageAltEditor v-if="editorRef && editorCanvas" :key="session.docId" :editor="editorRef" :canvas="editorCanvas"
                :enabled="!markdown && sourceMode === 'edit'" />
            </div>
            <DocumentBacklinks v-if="session.docUuid && !session.accessDenied && !session.accessRevoked && !session.docTrashed" :doc-id="session.docUuid" />
          </section>
          <CommentRail :canvas="editorCanvas" :can-comment="canComment" :mobile="mobile" :can-reply="canReplyToSuggestion" @activate="editorComments.activate" />
        </div>
      </div>
      <CommentInspector :mobile="mobile" :can-comment="canComment" :can-reply="canReplyToSuggestion" @focus="focusMarginCard($event, true)" />
    </main>

    <p class="sr-only" role="status">{{ menuStatus }}</p>
    <section v-if="wikiMenu" :aria-label="t('editor.linkToDocument')">
    <div id="wiki-options" class="slash-menu wiki-menu" role="listbox" :aria-label="t('editor.linkToDocument')"
      :style="{ left: wikiMenu.left + 'px', top: wikiMenu.top + 'px' }" @mousedown.prevent>
      <button v-for="(item, i) in wikiMenu.items" :key="item.slug" :id="'wiki-option-' + item.slug" role="option" tabindex="-1"
        :aria-selected="wikiMenu.index === i" @click="wikiMenu.choose(item)"><strong>{{ item.title }}</strong><small>{{ item.slug }}</small></button>
    </div>
    </section>
    <section v-if="slashMenu && editorRef" :aria-label="t('slash.insertBlockAria')">
      <SlashCommandMenu
        :menu="slashMenu"
        :view="editorRef.view"
        @highlight="highlightSlashItem"
        @select="insertSlashCommand"
      />
    </section>
    <p v-if="comments.error" class="comment-service-error" role="alert">{{ comments.error }}</p>
    <ShareDialog
      v-if="shareDialogRequested"
      v-model:open="shareDialogOpen"
      :doc-id="session.docUuid"
      :doc-title="session.docTitle || session.docId"
      :can-manage="session.canManageSharing"
    />
  </div>
</template>
