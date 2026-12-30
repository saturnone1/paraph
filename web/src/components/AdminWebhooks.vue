<script setup lang="ts">
import { Mail, Webhook, X } from "lucide-vue-next";
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  createAdminWebhook,
  deleteAdminWebhook,
  listAdminWebhooks,
  notificationKinds,
  testAdminWebhook,
  updateAdminWebhook,
  webhookFormats,
  type NotificationKind,
  type WebhookFormat,
  type WebhookItem,
} from "../api/client";
import { formatLocalizedDate, t } from "../i18n";
import { notificationLabel } from "../utils/notification-labels";
import ApiTokenCopyButton from "./ApiTokenCopyButton.vue";

function formatLabel(value: WebhookFormat): string {
  switch (value) {
    case "generic": return t("admin.genericJson");
    case "slack": return "Slack";
    case "discord": return "Discord";
  }
}

const name = ref("");
const url = ref("");
const format = ref<WebhookFormat>("generic");
const events = ref<NotificationKind[]>([]);
const nameError = ref("");
const urlError = ref("");
const eventsError = ref("");
const createError = ref("");
const creating = ref(false);
const secret = ref<{ webhookId: string; value: string }>();
const secretBanner = ref<HTMLElement>();
const createButton = ref<HTMLButtonElement>();

watch(secret, (value) => {
  if (value) secretBanner.value?.focus();
}, { flush: "post" });

function dismissSecret() {
  secret.value = undefined;
  createButton.value?.focus();
}

const hooks = ref<WebhookItem[]>([]);
const smtpEnabled = ref<boolean>();
const loading = ref(true);
const loadError = ref("");
const busyId = ref("");
const deleteId = ref("");
const feedback = ref(new Map<string, { ok: boolean; message: string }>());
let mounted = true;

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

async function load() {
  loading.value = true;
  loadError.value = "";
  try {
    const result = await listAdminWebhooks();
    hooks.value = result.items;
    smtpEnabled.value = result.smtpEnabled;
  } catch (err) {
    loadError.value = errorMessage(err, t("admin.errLoadWebhooks"));
  } finally {
    loading.value = false;
  }
}

function validUrl(value: string) {
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    const parsed = new URL(value);
    return !!parsed.hostname && !parsed.username && !parsed.password && !value.includes("#");
  } catch {
    return false;
  }
}

async function createWebhook() {
  const trimmedName = name.value.trim();
  const trimmedUrl = url.value.trim();
  nameError.value = trimmedName ? "" : t("admin.errWebhookName");
  urlError.value = validUrl(trimmedUrl) ? "" : t("admin.errWebhookUrl");
  eventsError.value = events.value.length ? "" : t("admin.errWebhookEvents");
  createError.value = "";
  if (nameError.value || urlError.value || eventsError.value || creating.value) return;

  creating.value = true;
  try {
    const created = await createAdminWebhook({
      name: trimmedName, url: trimmedUrl, format: format.value, events: events.value,
    });
    if (!mounted) return;
    hooks.value = [created.webhook, ...hooks.value];
    secret.value = { webhookId: created.webhook.id, value: created.signingSecret };
    name.value = "";
    url.value = "";
    format.value = "generic";
    events.value = [];
  } catch (err) {
    createError.value = errorMessage(err, t("admin.errCreateWebhook"));
  } finally {
    creating.value = false;
  }
}

async function manage(hook: WebhookItem, action: "test" | "toggle" | "delete") {
  if (busyId.value) return;
  busyId.value = hook.id;
  feedback.value.delete(hook.id);

  try {
    if (action === "delete") {
      await deleteAdminWebhook(hook.id);
      hooks.value = hooks.value.filter(({ id }) => id !== hook.id);
      deleteId.value = "";
      if (secret.value?.webhookId === hook.id) secret.value = undefined;
      return;
    }

    if (action === "test") {
      const result = await testAdminWebhook(hook.id);
      hooks.value = hooks.value.map((item) => item.id === hook.id ? result.webhook : item);
      const status = result.statusCode === null ? "" : ` (HTTP ${result.statusCode})`;
      const detail = result.error ? `. ${result.error}` : "";
      feedback.value.set(hook.id, {
        ok: result.ok,
        message: `${result.ok ? t("admin.testPassed") : t("admin.testFailed")}${status}${detail}`,
      });
    } else {
      const { webhook } = await updateAdminWebhook(hook.id, { enabled: !hook.enabled });
      hooks.value = hooks.value.map((item) => item.id === hook.id ? webhook : item);
    }
  } catch (err) {
    feedback.value.set(hook.id, { ok: false, message: errorMessage(err, t("admin.errWebhookAction")) });
  } finally {
    busyId.value = "";
  }
}

function formatDeliveryDate(value: string) {
  return formatLocalizedDate(value, { dateStyle: "medium", timeStyle: "short" });
}

onMounted(load);
onBeforeUnmount(() => {
  mounted = false;
  secret.value = undefined;
});
</script>

<template>
  <div class="webhook-layout">
    <section class="admin-card webhook-smtp" aria-labelledby="webhook-smtp-title">
      <div class="webhook-heading">
        <Mail :size="17" aria-hidden="true" />
        <h2 id="webhook-smtp-title">{{ t("admin.emailSmtp") }}</h2>
        <span v-if="smtpEnabled !== undefined" class="badge" :class="{ 'badge-ok': smtpEnabled }">
          {{ smtpEnabled ? t("common.enabled") : t("common.disabled") }}
        </span>
        <span v-else class="admin-muted">{{ loading ? t("admin.checking") : t("admin.unavailable") }}</span>
      </div>
      <p class="admin-muted">{{ t("admin.smtpConfigPrefix") }}<code>[smtp]</code>{{ t("admin.smtpConfigMiddle") }}<code>PARAPH__SMTP__*</code>{{ t("admin.smtpConfigSuffix") }}</p>
    </section>

    <section class="admin-card" aria-labelledby="create-webhook-title">
      <div class="webhook-heading">
        <Webhook :size="17" aria-hidden="true" />
        <h2 id="create-webhook-title">{{ t("admin.createWebhook") }}</h2>
      </div>
      <form class="admin-form" novalidate @submit.prevent="createWebhook">
        <fieldset class="webhook-fields" :disabled="creating">
          <label class="admin-field">
            {{ t("exportImport.name") }}
            <input v-model="name" type="text" class="text-input" maxlength="200" required :aria-invalid="!!nameError"
              :aria-describedby="nameError ? 'webhook-name-error' : undefined" @input="nameError = ''" />
            <span v-if="nameError" id="webhook-name-error" class="webhook-field-error">{{ nameError }}</span>
          </label>
          <label class="admin-field">
            {{ t("admin.url") }}
            <input v-model="url" type="url" class="text-input" required :aria-invalid="!!urlError"
              :aria-describedby="urlError ? 'webhook-url-error' : undefined" @input="urlError = ''" />
            <span v-if="urlError" id="webhook-url-error" class="webhook-field-error">{{ urlError }}</span>
          </label>
          <label class="admin-field">
            {{ t("admin.format") }}
            <select v-model="format" class="role-select">
              <option v-for="value in webhookFormats" :key="value" :value="value">{{ formatLabel(value) }}</option>
            </select>
          </label>
        </fieldset>
        <fieldset class="webhook-events" :disabled="creating" :aria-describedby="eventsError ? 'webhook-events-error' : undefined">
          <legend>{{ t("admin.events") }}</legend>
          <div class="webhook-event-options">
            <label v-for="kind in notificationKinds" :key="kind">
              <input v-model="events" type="checkbox" :value="kind" @change="eventsError = ''" />
              {{ notificationLabel(kind) }}
            </label>
          </div>
          <p v-if="eventsError" id="webhook-events-error" class="webhook-field-error">{{ eventsError }}</p>
        </fieldset>
        <p v-if="createError" class="admin-danger" role="alert">{{ createError }}</p>
        <div class="admin-actions">
          <button ref="createButton" type="submit" class="btn btn-primary" :disabled="creating || loading || !!loadError">
            {{ creating ? t("share.creating") : t("admin.createWebhook") }}
          </button>
        </div>
      </form>
    </section>

    <section v-if="secret" ref="secretBanner" class="admin-card webhook-secret" tabindex="-1"
      role="status" aria-live="polite" aria-labelledby="webhook-secret-title">
      <div class="webhook-heading">
        <h2 id="webhook-secret-title">{{ t("admin.signingSecret") }}</h2>
        <button type="button" class="btn btn-ghost btn-icon" :aria-label="t('admin.dismissSecretAria')" @click="dismissSecret">
          <X :size="16" aria-hidden="true" />
        </button>
      </div>
      <p>{{ t("admin.secretOnceHint") }}</p>
      <div class="admin-actions">
        <code>{{ secret.value }}</code>
        <ApiTokenCopyButton :value="secret.value" :label="t('admin.signingSecretLabel')" />
      </div>
      <p class="admin-muted">
        {{ t("admin.secretVerifyPrefix") }}<code>X-Paraph-Timestamp</code>{{ t("admin.secretVerifyMiddle") }}<code>X-Paraph-Signature-256: sha256=HMAC_SHA256(secret, "{timestamp}.{body}")</code>{{ t("admin.secretVerifySuffix") }}
      </p>
    </section>

    <section class="admin-card" aria-labelledby="webhook-list-title">
      <h2 id="webhook-list-title">{{ t("admin.webhooksHeading") }}</h2>
      <p v-if="loading" class="admin-muted" role="status">{{ t("admin.loadingWebhooks") }}</p>
      <div v-else-if="loadError" class="admin-actions" role="alert">
        <p class="admin-danger">{{ loadError }}</p>
        <button type="button" class="btn btn-sm" @click="load">{{ t("common.retry") }}</button>
      </div>
      <p v-else-if="!hooks.length" class="admin-muted">{{ t("admin.noWebhooks") }}</p>
      <ul v-else class="webhook-list">
        <li v-for="hook in hooks" :key="hook.id" class="webhook-row">
          <div class="webhook-details">
            <div class="webhook-heading">
              <h3>{{ hook.name }}</h3>
              <span class="badge" :class="{ 'badge-ok': hook.enabled }">{{ hook.enabled ? t("common.enabled") : t("common.disabled") }}</span>
              <span class="badge">{{ formatLabel(hook.format) }}</span>
            </div>
            <p class="admin-muted webhook-url">{{ hook.url }}</p>
            <div class="admin-chips" :aria-label="t('admin.subscribedEventsAria')">
              <span v-for="kind in hook.events" :key="kind" class="badge">{{ notificationLabel(kind) }}</span>
            </div>
            <p class="webhook-delivery">
              <strong>{{ t("admin.lastDelivery") }}</strong>
              <span v-if="hook.lastStatusCode !== null">HTTP {{ hook.lastStatusCode }}</span>
              <time v-if="hook.lastDeliveredAt" :datetime="hook.lastDeliveredAt">{{ formatDeliveryDate(hook.lastDeliveredAt) }}</time>
              <span v-if="hook.lastError" class="admin-danger">{{ hook.lastError }}</span>
              <span v-if="hook.lastDeliveredAt === null && hook.lastStatusCode === null && hook.lastError === null">{{ t("admin.noneYet") }}</span>
            </p>
            <p v-if="feedback.has(hook.id)" role="status" :class="feedback.get(hook.id)?.ok ? 'admin-feedback' : 'admin-danger'">
              {{ feedback.get(hook.id)?.message }}
            </p>
          </div>
          <div class="admin-actions webhook-actions">
            <template v-if="deleteId === hook.id">
              <button type="button" class="btn btn-sm admin-danger" :disabled="!!busyId" @click="manage(hook, 'delete')">{{ t("common.confirmDelete") }}</button>
              <button type="button" class="btn btn-ghost btn-sm" :disabled="!!busyId" @click="deleteId = ''">{{ t("common.cancel") }}</button>
            </template>
            <template v-else>
              <button type="button" class="btn btn-sm" :disabled="!!busyId" @click="manage(hook, 'test')">{{ t("admin.test") }}</button>
              <button type="button" class="btn btn-sm" :disabled="!!busyId" @click="manage(hook, 'toggle')">
                {{ hook.enabled ? t("admin.disable") : t("admin.enable") }}
              </button>
              <button type="button" class="btn btn-ghost btn-sm admin-danger" :disabled="!!busyId" @click="deleteId = hook.id">{{ t("common.delete") }}</button>
            </template>
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.webhook-layout { display: grid; gap: var(--sp-5); }
.webhook-heading { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); }
.webhook-heading > svg { color: var(--ink-secondary); }
.webhook-heading h2, .webhook-heading h3 { margin: 0; overflow-wrap: anywhere; }
.webhook-smtp p, .webhook-secret p { margin: var(--sp-3) 0 0; }
.webhook-fields, .webhook-events { min-width: 0; margin: 0; padding: 0; border: 0; }
.webhook-fields { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) minmax(0, 1fr); gap: var(--sp-4); }
.webhook-events legend { padding: 0; font-size: 12px; font-weight: 600; }
.webhook-event-options { display: flex; flex-wrap: wrap; gap: var(--sp-3) var(--sp-5); margin-top: var(--sp-3); }
.webhook-event-options label { display: inline-flex; align-items: center; gap: var(--sp-2); }
.webhook-event-options input { appearance: auto; accent-color: var(--accent); }
.webhook-field-error { display: block; margin: var(--sp-2) 0 0; color: var(--status-danger-fg); }
.webhook-secret { border-color: var(--accent-border); }
.webhook-secret .webhook-heading { justify-content: space-between; }
.webhook-secret .admin-actions { margin-top: var(--sp-4); }
.webhook-secret code { overflow-wrap: anywhere; }
.webhook-list { margin: var(--sp-4) 0 0; padding: 0; list-style: none; }
.webhook-row { display: flex; flex-wrap: wrap; align-items: flex-start; gap: var(--sp-4); padding-block: var(--sp-4); border-top: 1px solid var(--border-subtle); }
.webhook-row:last-child { padding-bottom: 0; }
.webhook-details { flex: 1 1 340px; min-width: 0; overflow-wrap: anywhere; }
.webhook-url { margin: var(--sp-2) 0 var(--sp-3); }
.webhook-delivery { display: flex; flex-wrap: wrap; column-gap: var(--sp-3); margin: var(--sp-3) 0 0; color: var(--ink-secondary); font-variant-numeric: tabular-nums; }
.webhook-actions { flex-shrink: 0; }

@media (max-width: 680px) {
  .webhook-fields { grid-template-columns: minmax(0, 1fr); }
}
</style>
