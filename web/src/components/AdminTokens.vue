<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { listAdminApiTokens, revokeAdminApiToken } from "../api/client";
import { useApiTokenList } from "../composables/useApiTokenList";
import { t } from "../i18n";
import { localizeSystemName } from "../i18n/translate-server";
import ApiTokenCopyButton from "./ApiTokenCopyButton.vue";
import ApiTokenTable from "./ApiTokenTable.vue";

const includeRevoked = ref(false);
const { list, loading, error, refresh } = useApiTokenList(() => listAdminApiTokens({ includeRevoked: includeRevoked.value }));
const items = computed(() => (list.value?.items ?? []).filter((token) => includeRevoked.value || !token.revokedAt));

watch(includeRevoked, refresh, { immediate: true });
</script>

<template>
  <div class="token-stack">
    <section class="admin-card" aria-labelledby="admin-mcp-heading">
      <h2 id="admin-mcp-heading">{{ t("admin.mcpEndpoint") }}</h2>
      <div v-if="list?.mcpEndpointUrl" class="token-code-line">
        <code>{{ list.mcpEndpointUrl }}</code>
        <ApiTokenCopyButton :value="list.mcpEndpointUrl" :label="t('admin.mcpEndpoint')" />
      </div>
      <p v-else-if="loading" class="admin-muted" role="status">{{ t("admin.loadingEndpoint") }}</p>
    </section>

    <section class="admin-card" aria-labelledby="admin-tokens-heading">
      <div class="token-section-heading">
        <h2 id="admin-tokens-heading">{{ t("admin.workspaceTokens") }}</h2>
        <label class="token-checkbox"><input v-model="includeRevoked" type="checkbox" /> {{ t("admin.showRevoked") }}</label>
      </div>
      <div v-if="error" class="token-error-row">
        <p class="docs-error-banner" role="alert">{{ error }}</p>
        <button type="button" class="btn btn-sm" @click="refresh">{{ t("common.retry") }}</button>
      </div>
      <ApiTokenTable v-if="items.length" :items="items" :busy="loading || !!error" :revoke="revokeAdminApiToken" @revoked="refresh">
        <template #owner="{ token }">
          <strong>{{ localizeSystemName(token.userDisplayName) }}</strong>
          <span class="token-detail">{{ token.userEmail }}</span>
        </template>
      </ApiTokenTable>
      <p v-else-if="loading" class="admin-muted" role="status">{{ t("admin.loadingWorkspaceTokens") }}</p>
      <p v-else-if="!error" class="admin-muted">{{ includeRevoked ? t("admin.noWorkspaceTokens") : t("admin.noActiveTokens") }}</p>
    </section>
  </div>
</template>
