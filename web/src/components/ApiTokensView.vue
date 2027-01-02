<script setup lang="ts">
import { teamLabel } from "../utils/teams";
import { ArrowLeft, Bot, Check, Moon, ShieldCheck, Sun } from "lucide-vue-next";
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import {
  createApiToken,
  listApiTokens,
  listDocs,
  listTeams,
  revokeApiToken,
  type ApiTokenRoleCeiling,
  type ApiTokenScopeType,
  type CreatedApiTokenResponse,
} from "../api/client";
import { useApiTokenList } from "../composables/useApiTokenList";
import { locale, roleLabel, t } from "../i18n";
import { useAuthStore } from "../stores/auth";
import { useDocSessionStore } from "../stores/session";
import ApiTokenCopyButton from "./ApiTokenCopyButton.vue";
import ApiTokenTable from "./ApiTokenTable.vue";
import BrandLockup from "./BrandLockup.vue";
import CornerBrandFooter from "./CornerBrandFooter.vue";

const auth = useAuthStore();
const session = useDocSessionStore();
const router = useRouter();
const { list, loading, error, refresh } = useApiTokenList(listApiTokens);

const roleOptions = computed(() => [
  { value: "view", label: roleLabel("view") },
  { value: "comment", label: roleLabel("comment") },
  { value: "suggest", label: roleLabel("suggest") },
  { value: "edit", label: roleLabel("edit") },
  { value: "owner", label: roleLabel("owner") },
] satisfies { value: ApiTokenRoleCeiling; label: string }[]);
const name = ref("");
const roleCeiling = ref<ApiTokenRoleCeiling>("suggest");
const scopeType = ref<ApiTokenScopeType>("all");
const scopeId = ref("");
const docQuery = ref("");
const expiresInDays = ref<number | null>(null);
const allowAdmin = ref(false);
const mayAllowAdmin = computed(() => auth.user?.isInstanceAdmin && roleCeiling.value === "owner" && scopeType.value === "all");
const scopeLabel = computed(() => scopeType.value === "team" ? t("common.team") : t("common.document"));
const nameLength = computed(() => Array.from(name.value.trim()).length);

const scopeOptions = ref<{ id: string; label: string }[]>([]);
const scopeLoading = ref(false);
const scopeError = ref("");
const scopeRetry = ref(0);
const canCreate = computed(() => nameLength.value >= 1 && nameLength.value <= 80 &&
  (scopeType.value === "all" || (Boolean(scopeId.value) && !scopeLoading.value && !scopeError.value)));
const authError = ref("");
const creating = ref(false);
const createError = ref("");
const revealed = ref<CreatedApiTokenResponse>();
const revealHeading = ref<HTMLHeadingElement>();
const createName = ref<HTMLInputElement>();
const endpoint = computed(() => revealed.value?.mcpEndpointUrl || list.value?.mcpEndpointUrl || "");

watch(mayAllowAdmin, (allowed) => {
  if (!allowed) allowAdmin.value = false;
}, { flush: "sync" });

watch([
  scopeType,
  () => scopeType.value === "doc" ? docQuery.value.trim() : "",
  () => scopeType.value === "team" && Boolean(auth.user?.isInstanceAdmin),
  scopeRetry,
], ([type, query, isAdmin], [previousType, previousQuery, wasAdmin], onCleanup) => {
  if (type !== "doc") docQuery.value = "";
  if (type !== previousType || isAdmin !== wasAdmin) {
    scopeId.value = "";
    scopeOptions.value = [];
  }
  scopeError.value = "";
  scopeLoading.value = type !== "all";
  if (type === "all") return;

  let current = true;
  const delay = type === "doc" && type === previousType && query !== previousQuery ? 200 : 0;
  const timer = window.setTimeout(async () => {
    try {
      const options = type === "team"
        ? (await listTeams({ scope: isAdmin ? "all" : "mine" })).map((team, _, all) => ({ id: team.id, label: teamLabel(team, all) }))
        : (await listDocs({ q: query || undefined, limit: 100 })).items.map((doc) => ({ id: doc.id, label: doc.title }));
      if (!current) return;
      scopeOptions.value = options;
      if (!options.some((option) => option.id === scopeId.value)) scopeId.value = "";
    } catch (err) {
      if (current) scopeError.value = err instanceof Error ? err.message : t("tokens.errScope");
    } finally {
      if (current) scopeLoading.value = false;
    }
  }, delay);
  onCleanup(() => {
    current = false;
    window.clearTimeout(timer);
  });
});

watch(() => auth.loaded && !auth.authenticated && !auth.devOpenAccess, (shouldSignIn) => {
  if (!shouldSignIn) return;
  revealed.value = undefined;
  void router.replace({ name: "login", query: { next: "/settings/tokens" } });
}, { immediate: true });

watch(locale, () => {
  document.title = t("tokens.pageTitle");
});

onMounted(() => {
  document.title = t("tokens.pageTitle");
  session.setTheme(session.theme);
  void loadSettings();
});

async function loadSettings() {
  authError.value = "";
  try {
    await auth.loadMe();
  } catch (err) {
    authError.value = err instanceof Error ? err.message : t("admin.errSession");
    return;
  }
  if (auth.authenticated || auth.devOpenAccess) void refresh();
}

async function createToken() {
  if (!canCreate.value || creating.value) return;
  creating.value = true;
  createError.value = "";
  const userId = auth.user?.id;
  try {
    const response = await createApiToken({
      name: name.value.trim(),
      roleCeiling: roleCeiling.value,
      scopeType: scopeType.value,
      scopeTeamId: scopeType.value === "team" ? scopeId.value : null,
      scopeDocId: scopeType.value === "doc" ? scopeId.value : null,
      allowAdmin: Boolean(mayAllowAdmin.value && allowAdmin.value),
      expiresInDays: expiresInDays.value,
    });
    if (auth.user?.id !== userId || (!auth.authenticated && !auth.devOpenAccess)) return;
    revealed.value = response;
    name.value = "";
    allowAdmin.value = false;
    void refresh();
    await nextTick();
    revealHeading.value?.focus();
  } catch (err) {
    createError.value = err instanceof Error ? err.message : t("tokens.errCreate");
  } finally {
    creating.value = false;
  }
}

function dismissReveal() {
  revealed.value = undefined;
  createName.value?.focus();
}

function onRevoke(tokenId: string) {
  if (revealed.value?.token.id === tokenId) revealed.value = undefined;
  void refresh();
}

function shellQuote(value: string) {
  return "'" + value.replaceAll("'", "'\"'\"'") + "'";
}

const setupSnippets = computed(() => {
  const url = endpoint.value;
  const token = revealed.value?.rawToken ?? "<YOUR_PARAPH_TOKEN>";
  const authorization = `Bearer ${token}`;
  const protocolVersion = "2025-03-26";
  const curlHeaders = [
    `  -H ${shellQuote(`Authorization: ${authorization}`)}`,
    "  -H 'Accept: application/json, text/event-stream'",
    "  -H 'Content-Type: application/json'",
  ];
  const curl = (message: Record<string, unknown>) => [
    `curl -fsS ${shellQuote(url)}`,
    ...curlHeaders,
    `  -H 'MCP-Protocol-Version: ${protocolVersion}'`,
    `  --data ${shellQuote(JSON.stringify({ jsonrpc: "2.0", ...message }))}`,
  ].join(" \\\n");

  return [
    {
      label: "Streamable HTTP",
      text: JSON.stringify({
        mcpServers: { paraph: { type: "http", url, headers: { Authorization: authorization } } },
      }, null, 2),
    },
    {
      label: "CLI stdio",
      text: `paraph mcp --url ${shellQuote(url.replace(/\/mcp\/?$/, ""))} --token ${shellQuote(token)}`,
    },
    {
      label: "curl",
      text: [
        curl({ id: 1, method: "initialize", params: { protocolVersion, capabilities: {}, clientInfo: { name: "curl", version: "1.0" } } }),
        curl({ method: "notifications/initialized" }),
        curl({ id: 2, method: "tools/list" }),
      ].join("\n\n"),
    },
  ];
});
</script>

<template>
  <div class="paraph-shell">
    <header class="app-header home-header">
      <div class="header-left">
        <BrandLockup to="/" />
        <span class="crumb-sep">/</span>
        <span class="home-crumb">{{ t("common.apiMcp") }}</span>
      </div>
      <div class="header-right">
        <RouterLink to="/" class="btn btn-ghost"><ArrowLeft :size="14" /> {{ t("common.documents") }}</RouterLink>
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          :aria-label="session.theme === 'light' ? t('theme.switchToDark') : t('theme.switchToLight')"
          @click="session.toggleTheme()"
        >
          <Moon v-if="session.theme === 'light'" :size="14" />
          <Sun v-else :size="14" />
        </button>
      </div>
    </header>

    <div class="token-page-scroll">
      <main id="main-content" tabindex="-1" class="admin-wrap token-page">
        <h1 class="home-title">{{ t("tokens.heading") }}</h1>
        <div v-if="authError" class="token-error-row">
          <p class="docs-error-banner" role="alert">{{ authError }}</p>
          <button type="button" class="btn btn-sm" @click="loadSettings">{{ t("common.retry") }}</button>
        </div>
        <p v-else-if="!auth.loaded" class="admin-muted" role="status">{{ t("tokens.checkingSession") }}</p>
        <div v-else-if="auth.authenticated || auth.devOpenAccess" class="token-stack">
          <section v-if="revealed" class="admin-card token-reveal" aria-labelledby="token-reveal-heading">
            <div class="token-section-heading">
              <h2 id="token-reveal-heading" ref="revealHeading" tabindex="-1">{{ t("tokens.tokenCreated") }}</h2>
              <button type="button" class="btn btn-sm btn-ghost" @click="dismissReveal">{{ t("tokens.hideToken") }}</button>
            </div>
            <p>{{ t("tokens.copyOnceHint") }}</p>
            <div class="token-code-line">
              <code>{{ revealed.rawToken }}</code>
              <ApiTokenCopyButton :value="revealed.rawToken" :label="t('tokens.tokenLabel')" />
            </div>
          </section>

          <section class="admin-card mcp-overview" aria-labelledby="mcp-overview-heading">
            <div class="mcp-overview-head">
              <span class="mcp-overview-icon" aria-hidden="true"><Bot :size="18" /></span>
              <div>
                <h2 id="mcp-overview-heading">{{ t("tokens.mcpOverviewTitle") }}</h2>
                <p>{{ t("tokens.mcpOverviewBody") }}</p>
              </div>
            </div>
            <div v-if="endpoint" class="mcp-endpoint-line">
              <span class="badge badge-ok">Streamable HTTP</span>
              <code>{{ endpoint }}</code>
              <ApiTokenCopyButton :value="endpoint" :label="t('tokens.mcpEndpointLabel')" />
            </div>
            <p v-else-if="loading" class="admin-muted" role="status">{{ t("tokens.loadingSetup") }}</p>
            <ul class="mcp-capability-list">
              <li><ShieldCheck :size="14" aria-hidden="true" />{{ t("tokens.mcpCapabilitySuggest") }}</li>
              <li><Check :size="14" aria-hidden="true" />{{ t("tokens.mcpCapabilityScope") }}</li>
              <li><Check :size="14" aria-hidden="true" />{{ t("tokens.mcpCapabilityAudit") }}</li>
            </ul>
          </section>

          <div class="token-setup-grid">
            <section class="admin-card" aria-labelledby="create-token-heading">
              <h2 id="create-token-heading">{{ t("tokens.createToken") }}</h2>
              <form class="admin-form" @submit.prevent="createToken">
                <fieldset class="token-fields" :disabled="creating">
                  <label class="admin-field">
                    {{ t("tokens.toolName") }}
                    <input ref="createName" v-model="name" class="text-input" required autocomplete="off"
                      :placeholder="t('tokens.toolNamePlaceholder')" :aria-invalid="nameLength > 80"
                      :aria-describedby="nameLength > 80 ? 'token-name-error' : undefined" />
                    <span v-if="nameLength > 80" id="token-name-error" class="admin-filter-error">{{ t("tokens.maxCharsError") }}</span>
                  </label>
                  <label class="admin-field">
                    {{ t("tokens.roleCeiling") }}
                    <select v-model="roleCeiling" class="role-select" aria-describedby="token-role-hint">
                      <option v-for="role in roleOptions" :key="role.value" :value="role.value">{{ role.label }}</option>
                    </select>
                  </label>
                  <p id="token-role-hint" class="token-field-hint">{{ t("tokens.roleHint") }}</p>
                  <label class="admin-field">
                    {{ t("tokens.scope") }}
                    <select v-model="scopeType" class="role-select">
                      <option value="all">{{ t("tokens.scopeAll") }}</option>
                      <option value="team">{{ t("tokens.scopeTeam") }}</option>
                      <option value="doc">{{ t("tokens.scopeDoc") }}</option>
                    </select>
                  </label>
                  <template v-if="scopeType !== 'all'">
                    <label v-if="scopeType === 'doc'" class="admin-field">
                      {{ t("tokens.filterDocuments") }}
                      <input v-model="docQuery" type="search" class="text-input" autocomplete="off" />
                    </label>
                    <label class="admin-field">
                      {{ scopeLabel }}
                      <select v-model="scopeId" class="role-select" required :disabled="scopeLoading || !!scopeError || !scopeOptions.length">
                        <option value="" disabled>{{ scopeType === "team" ? t("tokens.chooseTeam") : t("tokens.chooseDocument") }}</option>
                        <option v-for="option in scopeOptions" :key="option.id" :value="option.id">{{ option.label }}</option>
                      </select>
                    </label>
                    <p v-if="scopeLoading" class="token-field-hint" role="status">{{ t("tokens.loadingChoices") }}</p>
                    <div v-else-if="scopeError" class="token-error-row">
                      <p class="docs-error-banner" role="alert">{{ scopeError }}</p>
                      <button type="button" class="btn btn-sm" @click="scopeRetry += 1">{{ t("common.retry") }}</button>
                    </div>
                    <p v-else-if="!scopeOptions.length" class="token-field-hint">
                      {{ scopeType === "team" ? t("tokens.noTeamsAvailable") : docQuery.trim() ? t("tokens.noMatchingDocs") : t("tokens.noActiveDocs") }}
                    </p>
                  </template>
                  <label class="admin-field">
                    {{ t("tokens.expiry") }}
                    <select v-model="expiresInDays" class="role-select">
                      <option :value="null">{{ t("common.never") }}</option>
                      <option v-for="days in [7, 30, 90, 365]" :key="days" :value="days">{{ t("tokens.daysOption", { days }) }}</option>
                    </select>
                  </label>
                  <label v-if="mayAllowAdmin" class="token-checkbox">
                    <input v-model="allowAdmin" type="checkbox" /> {{ t("tokens.allowAdmin") }}
                  </label>
                </fieldset>
                <p v-if="createError" class="docs-error-banner" role="alert">{{ createError }}</p>
                <div>
                  <button type="submit" class="btn btn-primary" :disabled="creating || !canCreate">
                    {{ creating ? t("tokens.creating") : t("tokens.createToken") }}
                  </button>
                </div>
              </form>
            </section>

            <section class="admin-card" aria-labelledby="mcp-quick-setup-heading">
              <h2 id="mcp-quick-setup-heading">{{ t("tokens.mcpQuickSetup") }}</h2>
              <div v-if="endpoint" class="token-snippets">
                <section v-for="snippet in setupSnippets" :key="snippet.label" class="token-snippet">
                  <div class="token-section-heading">
                    <h3>{{ snippet.label }}</h3>
                    <ApiTokenCopyButton :value="snippet.text" :label="t('tokens.snippetLabel', { label: snippet.label })" />
                  </div>
                  <pre tabindex="0" :aria-label="t('tokens.snippetLabel', { label: snippet.label })"><code>{{ snippet.text }}</code></pre>
                </section>
              </div>
              <p v-else-if="loading" class="admin-muted" role="status">{{ t("tokens.loadingSetup") }}</p>
              <p v-else-if="error" class="admin-muted">{{ t("tokens.reloadForEndpoint") }}</p>
            </section>
          </div>

          <section class="admin-card" aria-labelledby="api-token-list-heading">
            <h2 id="api-token-list-heading">{{ t("tokens.yourTokens") }}</h2>
            <div v-if="error" class="token-error-row">
              <p class="docs-error-banner" role="alert">{{ error }}</p>
              <button type="button" class="btn btn-sm" @click="refresh">{{ t("common.retry") }}</button>
            </div>
            <ApiTokenTable v-if="list?.items.length" :items="list.items" :busy="loading || !!error" :revoke="revokeApiToken" @revoked="onRevoke" />
            <p v-else-if="loading" class="admin-muted" role="status">{{ t("tokens.loadingTokens") }}</p>
            <p v-else-if="!error" class="admin-muted">{{ t("tokens.noTokensYet") }}</p>
          </section>
        </div>
        <CornerBrandFooter variant="page" />
      </main>
    </div>
  </div>
</template>
