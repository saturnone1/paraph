<script setup lang="ts" generic="T extends ApiTokenRecord">
import { ref } from "vue";
import type { ApiTokenRecord } from "../api/client";
import { formatLocalizedDate, roleLabel, t } from "../i18n";

const props = defineProps<{
  items: T[];
  busy: boolean;
  revoke: (id: string) => Promise<{ revoked: boolean }>;
}>();
const emit = defineEmits<{ revoked: [id: string] }>();
defineSlots<{ owner?(props: { token: T }): unknown }>();

type Revocation =
  | { id: string; phase: "confirm" | "pending" }
  | { id: string; phase: "error"; message: string };

const revocation = ref<Revocation>();

function formatDate(iso: string) {
  return formatLocalizedDate(iso, { dateStyle: "medium" });
}

function scopeLabel(token: ApiTokenRecord) {
  switch (token.scopeType) {
    case "all": return t("tokens.scopeAll");
    case "team": return token.scopeTeamName ? t("tokens.scopeTeamNamed", { name: token.scopeTeamName }) : t("common.team");
    case "doc": return token.scopeDocTitle ? t("tokens.scopeDocNamed", { title: token.scopeDocTitle }) : t("common.document");
  }
}

async function revokeToken(id: string) {
  revocation.value = { id, phase: "pending" };
  try {
    const result = await props.revoke(id);
    if (!result.revoked) throw new Error(t("tokens.errCannotRevoke"));
    revocation.value = undefined;
    emit("revoked", id);
  } catch (err) {
    revocation.value = {
      id,
      phase: "error",
      message: err instanceof Error ? err.message : t("tokens.errRevoke"),
    };
  }
}
</script>

<template>
  <div class="admin-table-wrap token-table-wrap" :aria-busy="busy">
    <table class="admin-table token-table tabular">
      <thead>
        <tr>
          <th v-if="$slots.owner" scope="col">{{ t("common.user") }}</th>
          <th scope="col">{{ t("tokens.colToken") }}</th>
          <th scope="col">{{ t("tokens.colRoleCeiling") }}</th>
          <th scope="col">{{ t("tokens.colScope") }}</th>
          <th v-if="!$slots.owner" scope="col">{{ t("tokens.colCreated") }}</th>
          <th scope="col">{{ t("tokens.colLastUsed") }}</th>
          <th scope="col">{{ t("tokens.colExpires") }}</th>
          <th scope="col">{{ t("tokens.colStatus") }}</th>
          <th scope="col"><span class="sr-only">{{ t("common.actions") }}</span></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="token in items" :key="token.id">
          <td v-if="$slots.owner" :data-label="t('common.user')"><slot name="owner" :token="token" /></td>
          <td :data-label="t('tokens.colToken')">
            <strong>{{ token.name }}</strong>
            <code class="token-detail">{{ token.tokenPrefix }}...</code>
          </td>
          <td :data-label="t('tokens.colRoleCeiling')">
            <span class="badge token-role">{{ roleLabel(token.roleCeiling) }}</span>
            <span v-if="token.allowAdmin" class="badge badge-warn">{{ t("common.admin") }}</span>
          </td>
          <td :data-label="t('tokens.colScope')"><span class="badge token-scope">{{ scopeLabel(token) }}</span></td>
          <td v-if="!$slots.owner" :data-label="t('tokens.colCreated')">
            <time :datetime="token.createdAt" :title="token.createdAt">{{ formatDate(token.createdAt) }}</time>
          </td>
          <td :data-label="t('tokens.colLastUsed')">
            <time v-if="token.lastUsedAt" :datetime="token.lastUsedAt" :title="token.lastUsedAt">{{ formatDate(token.lastUsedAt) }}</time>
            <span v-else class="admin-muted">{{ t("common.never") }}</span>
          </td>
          <td :data-label="t('tokens.colExpires')">
            <time v-if="token.expiresAt" :datetime="token.expiresAt" :title="token.expiresAt">{{ formatDate(token.expiresAt) }}</time>
            <span v-else class="admin-muted">{{ t("common.never") }}</span>
          </td>
          <td :data-label="t('tokens.colStatus')">
            <span class="badge" :class="token.revokedAt ? '' : 'badge-ok'">
              {{ token.revokedAt ? t("common.revoked") : t("common.active") }}
            </span>
          </td>
          <td>
            <template v-if="!token.revokedAt">
              <div v-if="revocation?.id === token.id" class="token-revoke">
                <span v-if="revocation.phase === 'pending'" role="status">{{ t("tokens.revoking") }}</span>
                <template v-else>
                  <span v-if="revocation.phase === 'error'" class="admin-danger" role="alert">{{ revocation.message }}</span>
                  <span v-else>{{ t("tokens.confirmRevoke") }}</span>
                  <div class="admin-actions">
                    <button type="button" class="btn btn-sm admin-danger" :disabled="busy" @click="revokeToken(token.id)">
                      {{ t("common.confirm") }}
                    </button>
                    <button type="button" class="btn btn-sm btn-ghost" @click="revocation = undefined">{{ t("common.cancel") }}</button>
                  </div>
                </template>
              </div>
              <button
                v-else
                type="button"
                class="btn btn-sm btn-ghost"
                :aria-label="t('tokens.revokeAria', { name: token.name })"
                :disabled="busy || revocation?.phase === 'pending'"
                @click="revocation = { id: token.id, phase: 'confirm' }"
              >{{ t("share.revoke") }}</button>
            </template>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
