<script setup lang="ts">
import { ArrowLeft, Moon, Sun } from "lucide-vue-next";
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from "reka-ui";
import { computed, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { fetchAdminOverview, type AdminOverview } from "../api/client";
import { intlLocale, locale, t } from "../i18n";
import { useAuthStore } from "../stores/auth";
import { useDocSessionStore } from "../stores/session";
import AdminAuditLogs from "./AdminAuditLogs.vue";
import AdminTeams from "./AdminTeams.vue";
import AdminTokens from "./AdminTokens.vue";
import AdminUsers from "./AdminUsers.vue";
import AdminWebhooks from "./AdminWebhooks.vue";
import BrandLockup from "./BrandLockup.vue";
import CornerBrandFooter from "./CornerBrandFooter.vue";

const auth = useAuthStore();
const session = useDocSessionStore();
const router = useRouter();
const activeTab = ref("overview");
const overview = ref<AdminOverview>();
const authError = ref("");
const overviewError = ref("");
const tabs = computed(() => [
  { id: "overview", label: t("admin.tabOverview") },
  { id: "users", label: t("admin.tabUsers") },
  { id: "teams", label: t("admin.tabTeams") },
  { id: "audit", label: t("admin.tabAudit") },
  { id: "tokens", label: t("admin.tabTokens") },
  { id: "webhooks", label: t("admin.tabWebhooks") },
]);

async function loadAuth() {
  try {
    await auth.loadMe();
  } catch (err) {
    authError.value = err instanceof Error ? err.message : t("admin.errSession");
  }
}

watch(locale, () => {
  document.title = t("admin.pageTitle");
});

onMounted(() => {
  document.title = t("admin.pageTitle");
  session.setTheme(session.theme);
  void loadAuth();
});

watch(() => auth.loaded && !auth.authenticated && !auth.devOpenAccess, (shouldSignIn) => {
  if (shouldSignIn) void router.replace({ name: "login", query: { next: "/admin" } });
}, { immediate: true });

watch([() => auth.user?.isInstanceAdmin, activeTab], async ([isAdmin, tab], _, onCleanup) => {
  if (!isAdmin || tab !== "overview") return;
  let current = true;
  onCleanup(() => { current = false; });
  overviewError.value = "";
  try {
    const data = await fetchAdminOverview();
    if (current) overview.value = data;
  } catch (err) {
    if (current) overviewError.value = err instanceof Error ? err.message : t("admin.errOverview");
  }
}, { immediate: true });
</script>

<template>
  <div class="paraph-shell admin-shell">
    <header class="app-header home-header">
      <div class="header-left">
        <BrandLockup to="/" />
        <span class="crumb-sep">/</span>
        <span class="home-crumb">{{ t("common.admin") }}</span>
      </div>
      <div class="header-right">
        <RouterLink to="/" class="btn btn-ghost"><ArrowLeft :size="14" /> {{ t("common.documents") }}</RouterLink>
        <button type="button" class="btn btn-ghost btn-icon"
          :aria-label="session.theme === 'light' ? t('theme.switchToDark') : t('theme.switchToLight')"
          @click="session.toggleTheme()">
          <Moon v-if="session.theme === 'light'" :size="14" />
          <Sun v-else :size="14" />
        </button>
      </div>
    </header>
    <main id="main-content" tabindex="-1" class="admin-wrap">
      <h1 class="home-title">{{ t("admin.consoleTitle") }}</h1>
      <p v-if="authError" class="docs-error-banner" role="alert">{{ authError }}</p>
      <p v-else-if="!auth.loaded" class="admin-muted" role="status">{{ t("admin.checkingAccess") }}</p>
      <section v-else-if="!auth.user?.isInstanceAdmin" class="admin-card">
        <h2>{{ t("admin.accessDenied") }}</h2>
        <p>{{ t("admin.accessDeniedBody") }}</p>
        <RouterLink to="/" class="btn">{{ t("common.backToDocuments") }}</RouterLink>
      </section>
      <TabsRoot v-else v-model="activeTab" class="admin-tabs">
        <TabsList class="share-tabs-list admin-tabs-list" :aria-label="t('admin.sectionsAria')">
          <TabsTrigger v-for="tab in tabs" :key="tab.id" :value="tab.id" class="share-tab-trigger">
            {{ tab.label }}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" class="admin-panel">
          <p v-if="overviewError" class="docs-error-banner" role="alert">{{ overviewError }}</p>
          <template v-else-if="overview">
            <dl class="admin-kpis">
              <div class="admin-card"><dt>{{ t("admin.kpiUsers") }}</dt><dd>{{ overview.userCount.toLocaleString(intlLocale()) }}</dd></div>
              <div class="admin-card"><dt>{{ t("admin.kpiActiveSessions") }}</dt><dd>{{ overview.activeSessionCount.toLocaleString(intlLocale()) }}</dd></div>
              <div class="admin-card"><dt>{{ t("admin.kpiDocuments") }}</dt><dd>{{ overview.docCount.toLocaleString(intlLocale()) }}</dd></div>
              <div class="admin-card"><dt>{{ t("admin.kpiTeams") }}</dt><dd>{{ overview.teamCount.toLocaleString(intlLocale()) }}</dd></div>
            </dl>
            <section class="admin-card">
              <h2>{{ t("admin.authOidcHeading") }}</h2>
              <dl class="admin-facts">
                <div><dt>{{ t("admin.oidcProvider") }}</dt><dd>{{ overview.oidcEnabled ? overview.oidcDisplayName || t("common.enabled") : t("common.disabled") }}</dd></div>
                <div><dt>{{ t("admin.groupsClaim") }}</dt><dd>{{ overview.oidcGroupsClaim || t("admin.unset") }}</dd></div>
                <div><dt>{{ t("admin.adminGroups") }}</dt><dd>{{ overview.oidcAdminGroups.join(", ") || t("common.none") }}</dd></div>
                <div><dt>{{ t("admin.syncGroupsToTeams") }}</dt><dd>{{ overview.oidcSyncGroupsToTeams ? t("common.on") : t("common.off") }}</dd></div>
                <div><dt>{{ t("admin.localAuth") }}</dt><dd>{{ overview.localAuthEnabled ? t("common.enabled") : t("common.disabled") }}</dd></div>
                <div><dt>{{ t("admin.devOpenAccess") }}</dt><dd>{{ overview.devOpenAccess ? t("common.enabled") : t("common.disabled") }}</dd></div>
                <div><dt>{{ t("admin.database") }}</dt><dd>{{ overview.dbBackend === "postgres" ? "PostgreSQL" : "SQLite" }}</dd></div>
              </dl>
            </section>
          </template>
          <p v-else class="admin-muted" role="status">{{ t("admin.loadingOverview") }}</p>
        </TabsContent>
        <TabsContent value="users" class="admin-panel"><AdminUsers v-if="activeTab === 'users'" /></TabsContent>
        <TabsContent value="teams" class="admin-panel"><AdminTeams v-if="activeTab === 'teams'" /></TabsContent>
        <TabsContent value="audit" class="admin-panel"><AdminAuditLogs v-if="activeTab === 'audit'" /></TabsContent>
        <TabsContent value="tokens" class="admin-panel"><AdminTokens v-if="activeTab === 'tokens'" /></TabsContent>
        <TabsContent value="webhooks" class="admin-panel"><AdminWebhooks v-if="activeTab === 'webhooks'" /></TabsContent>
      </TabsRoot>
      <CornerBrandFooter variant="page" />
    </main>
  </div>
</template>
