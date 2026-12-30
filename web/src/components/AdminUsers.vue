<script setup lang="ts">
import { ref, watch } from "vue";
import {
  ApiClientError,
  listAdminUsers,
  revokeAdminUserSessions,
  updateAdminUser,
  type AdminUserRecord,
} from "../api/client";
import { t } from "../i18n";
import { localizeSystemName } from "../i18n/translate-server";
import { useAuthStore } from "../stores/auth";
import { initialsFor, slotClass } from "../utils/presentation";
import { teamLabel } from "../utils/teams";

const auth = useAuthStore();
const users = ref<AdminUserRecord[]>([]);
const total = ref(0);
const query = ref("");
const offset = ref(0);
const revision = ref(0);
const loading = ref(true);
const busy = ref(false);
const lookupError = ref("");
const actionError = ref("");
const feedback = ref("");
const pageSize = 25;

watch([query, offset, revision], ([q, start], previous, onCleanup) => {
  if (previous?.[0] !== q && start !== 0) {
    offset.value = 0;
    return;
  }
  let current = true;
  loading.value = true;
  lookupError.value = "";
  async function loadUsers() {
    try {
      const result = await listAdminUsers({ q, limit: pageSize, offset: start });
      if (current) {
        users.value = result.items;
        total.value = result.total;
      }
    } catch (err) {
      if (current) lookupError.value = err instanceof Error ? err.message : t("admin.errLoadUsers");
    } finally {
      if (current) loading.value = false;
    }
  }

  const queryChanged = previous[0] !== undefined && previous[0] !== q;
  const timer = queryChanged ? setTimeout(loadUsers, 180) : undefined;
  if (!queryChanged) void loadUsers();
  onCleanup(() => {
    current = false;
    clearTimeout(timer);
  });
}, { immediate: true });

function authLabel(method: AdminUserRecord["authMethod"]): string {
  switch (method) {
    case "oidc": return "OIDC";
    case "local": return t("admin.authLocal");
    case "both": return t("admin.authBoth");
  }
}

async function save(operation: () => Promise<void>, message: string) {
  if (busy.value) return;
  busy.value = true;
  actionError.value = "";
  feedback.value = "";
  try {
    await operation();
    revision.value += 1;
    feedback.value = message;
  } catch (err) {
    actionError.value = err instanceof ApiClientError && err.code === "LAST_ADMIN"
      ? t("admin.lastAdminError")
      : err instanceof Error ? err.message : t("admin.errUpdateUser");
  } finally {
    busy.value = false;
  }
}

function toggleAdmin(user: AdminUserRecord) {
  return save(async () => {
    await updateAdminUser(user.id, { isInstanceAdmin: !user.isInstanceAdmin });
    if (user.id === auth.user?.id) await auth.loadMe(true);
  }, t("admin.adminUpdated", { name: localizeSystemName(user.displayName) }));
}

function revokeSessions(user: AdminUserRecord) {
  const isSelf = user.id === auth.user?.id;
  const confirmation = isSelf
    ? t("admin.confirmRevokeSelf")
    : t("admin.confirmRevokeOther", { name: localizeSystemName(user.displayName) });
  if (!window.confirm(confirmation)) return;
  return save(async () => {
    await revokeAdminUserSessions(user.id);
    if (isSelf) await auth.loadMe(true);
  }, t("admin.sessionsRevoked", { name: localizeSystemName(user.displayName) }));
}
</script>

<template>
  <section class="admin-card">
    <label class="admin-field admin-search">{{ t("admin.searchUsers") }}
      <input v-model="query" class="text-input" type="search" :placeholder="t('admin.nameOrEmail')" />
    </label>
    <p v-if="lookupError || actionError" class="docs-error-banner" role="alert">{{ lookupError || actionError }}</p>
    <p v-if="feedback" class="admin-feedback" role="status">{{ feedback }}</p>
    <p v-if="loading" class="admin-muted" role="status">{{ t("admin.loadingUsers") }}</p>
    <p v-else-if="!users.length && !lookupError" class="admin-muted">{{ t("admin.noMatchingUsers") }}</p>
    <div v-if="users.length && !lookupError" class="admin-table-wrap" :aria-busy="loading">
      <table class="admin-table">
        <thead><tr><th>{{ t("common.user") }}</th><th>{{ t("admin.colAuth") }}</th><th>{{ t("admin.colTeams") }}</th><th>{{ t("admin.colActiveSessions") }}</th><th>{{ t("admin.colInstanceAdmin") }}</th><th><span class="sr-only">{{ t("common.actions") }}</span></th></tr></thead>
        <tbody>
          <tr v-for="user in users" :key="user.id">
            <td>
              <div class="member-info">
                <span :class="['avatar', slotClass(user.colorIndex)]" aria-hidden="true">{{ initialsFor(user.displayName) }}</span>
                <div><strong>{{ localizeSystemName(user.displayName) }}</strong><div class="member-email">{{ user.email }}</div></div>
              </div>
            </td>
            <td :data-label="t('admin.colAuth')"><span class="badge">{{ authLabel(user.authMethod) }}</span></td>
            <td :data-label="t('admin.colTeams')"><span v-if="!user.teams.length" class="admin-muted">{{ t("common.none") }}</span><div v-else class="admin-chips">
              <span v-for="team in user.teams" :key="team.id" class="badge team-chip">
                <span :class="['team-dot', slotClass(team.colorIndex)]" aria-hidden="true" />{{ teamLabel(team, user.teams) }}
              </span>
            </div></td>
            <td class="tabular" :data-label="t('admin.colActiveSessions')">{{ user.activeSessionCount }}</td>
            <td :data-label="t('admin.colInstanceAdmin')">
              <button type="button" class="btn btn-sm" role="switch" :aria-checked="user.isInstanceAdmin"
                :aria-label="t('admin.instanceAdminAria', { name: localizeSystemName(user.displayName) })" :disabled="busy || loading"
                @click="toggleAdmin(user)">{{ user.isInstanceAdmin ? t("common.on") : t("common.off") }}</button>
            </td>
            <td><button type="button" class="btn btn-sm" :disabled="busy || loading || !user.activeSessionCount"
              @click="revokeSessions(user)">{{ t("admin.revokeSessions") }}</button></td>
          </tr>
        </tbody>
      </table>
    </div>
    <nav v-if="total > pageSize" class="admin-pagination" :aria-label="t('admin.userPagesAria')">
      <button type="button" class="btn btn-sm" :disabled="loading || offset === 0" @click="offset -= pageSize">{{ t("common.previous") }}</button>
      <span class="tabular">{{ t("admin.pageOf", { current: Math.floor(offset / pageSize) + 1, total: Math.ceil(total / pageSize) }) }}</span>
      <button type="button" class="btn btn-sm" :disabled="loading || offset + pageSize >= total" @click="offset += pageSize">{{ t("common.next") }}</button>
    </nav>
  </section>
</template>
