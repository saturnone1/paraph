<script setup lang="ts">
import { KeyRound, Lock, Moon, Sun } from "lucide-vue-next";
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ApiClientError, enterDemo, loginLocal } from "../api/client";
import { locale, t, type MessageKey } from "../i18n";
import { httpsRequiredMessage, isNativeMobile } from "../mobile/native";
import { signInWithNativeOidc } from "../mobile/navigation";
import { useAuthStore } from "../stores/auth";
import { useDocSessionStore } from "../stores/session";
import { sanitizeSafeNextPath } from "../utils/redirect";

const LOGIN_ERROR_KEYS: Readonly<Record<string, MessageKey>> = {
  oidc_failed: "auth.err.oidc_failed",
  oidc_provider_error: "auth.err.oidc_provider_error",
  group_denied: "auth.err.group_denied",
  email_conflict: "auth.err.email_conflict",
  email_unverified: "auth.err.email_unverified",
  invalid_state: "auth.err.invalid_state",
  auth_required: "auth.err.auth_required",
  share_unavailable: "auth.err.share_unavailable",
};

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const session = useDocSessionStore();

const email = ref<string>("");
const password = ref<string>("");
const submitting = ref<boolean>(false);
const signingInWithSso = ref(false);
const submitError = ref<string | null>(null);

const nextPath = computed(() => sanitizeSafeNextPath(route.query["next"]));

const oidcRequired = computed(() => route.query.oidc === "required");
const queryError = computed(() => {
  const raw = route.query["error"];
  if (typeof raw !== "string") {
    return null;
  }
  const code = raw.trim().toLowerCase();
  if (code === "secure_cookie_rejected") return isNativeMobile() ? httpsRequiredMessage() : null;
  if (code === "share_unavailable" && !isNativeMobile()) return null;
  const key = LOGIN_ERROR_KEYS[code];
  return key ? t(key) : null;
});

const displayedError = computed(() => submitError.value ?? queryError.value);

function navigateToTarget(target: string): void {
  const safe = sanitizeSafeNextPath(target);
  if (safe === "/s/resume") {
    if (isNativeMobile()) void router.replace(safe);
    else window.location.assign("/s/resume");
    return;
  }
  if (safe.startsWith("/s/") || safe.startsWith("/api/")) {
    void router.replace("/");
    return;
  }
  void router.replace(safe);
}

async function startOidcLogin(): Promise<void> {
  if (isNativeMobile()) {
    if (signingInWithSso.value) return;
    signingInWithSso.value = true;
    submitError.value = null;
    try {
      await signInWithNativeOidc(router, nextPath.value);
    } catch (error) {
      submitError.value = error instanceof Error ? error.message : t("auth.ssoFailed");
    } finally {
      signingInWithSso.value = false;
    }
    return;
  }
  const dest = `/api/v1/auth/oidc/login?next=${encodeURIComponent(nextPath.value)}`;
  window.location.assign(dest);
}

async function handleLogin(): Promise<void> {
  if (submitting.value) {
    return;
  }
  const trimmedEmail = email.value.trim();
  if (!auth.demo && (trimmedEmail.length === 0 || password.value.length === 0)) {
    submitError.value = t("auth.emailPasswordRequired");
    return;
  }
  submitting.value = true;
  submitError.value = null;
  try {
    const user = auth.demo ? await enterDemo() : await loginLocal(trimmedEmail, password.value);
    auth.setAuthenticatedUser(user);
    password.value = "";
    navigateToTarget(nextPath.value);
  } catch (err) {
    if (err instanceof ApiClientError) {
      submitError.value = err.message;
    } else if (err instanceof Error) {
      submitError.value = err.message;
    } else {
      submitError.value = t("auth.signInFailed");
    }
  } finally {
    submitting.value = false;
  }
}

watch(locale, () => {
  document.title = t("auth.pageTitle");
});

onMounted(async () => {
  document.title = t("auth.pageTitle");
  session.setTheme(session.theme);
  try {
    await auth.loadMe();
  } catch (err) {
    submitError.value =
      err instanceof Error ? err.message : t("auth.authStateError");
    return;
  }
  if ((auth.authenticated || auth.devOpenAccess) && !queryError.value && !oidcRequired.value) {
    navigateToTarget(nextPath.value);
  }
});
</script>

<template>
  <div class="paraph-shell">
    <header class="app-header">
      <div class="header-left">
        <span class="brand-lockup" aria-label="Paraph">
          <svg width="20" height="20" aria-hidden="true"><use href="#icon-paraph" /></svg>
          <span>Paraph</span>
        </span>
      </div>
      <div class="header-right">
        <RouterLink
          v-if="isNativeMobile()"
          :to="{ name: 'connect', query: { next: nextPath } }"
          class="btn btn-ghost native-switch"
        >{{ t("auth.switchServer") }}</RouterLink>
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
      </div>
    </header>

    <main id="main-content" tabindex="-1" class="auth-stage">
      <section class="auth-card" aria-labelledby="login-heading">
        <div class="auth-card-head">
          <h1 id="login-heading" class="auth-title">{{ t("auth.signIn") }}</h1>
        </div>

        <div
          v-if="displayedError"
          class="auth-error-alert"
          role="alert"
          data-testid="login-error"
        >
          {{ displayedError }}
        </div>

        <button v-if="auth.demo" class="btn btn-primary auth-btn-full" data-testid="enter-demo"
          :disabled="submitting" @click="handleLogin">{{ t("auth.enterDemo") }}</button>

        <p v-if="!auth.demo && oidcRequired && auth.loaded && !auth.oidcEnabled" role="alert">
          {{ t("auth.oidcUnavailable") }}
        </p>

        <div v-if="auth.oidcEnabled" class="auth-section">
          <button
            type="button"
            class="btn btn-primary auth-btn-full"
            data-testid="btn-oidc-login"
            :disabled="signingInWithSso"
            @click="startOidcLogin"
          >
            <KeyRound :size="14" />
            <span>{{ t("auth.signInWith", { provider: auth.oidcDisplayName?.trim() || "SSO" }) }}</span>
          </button>
        </div>

        <div
          v-if="auth.oidcEnabled && auth.localAuthEnabled && !oidcRequired"
          class="auth-divider"
          role="separator"
        >
          <span>{{ t("auth.localAccount") }}</span>
        </div>

        <form
          v-if="auth.localAuthEnabled && !oidcRequired"
          class="auth-form"
          @submit.prevent="handleLogin"
        >
          <label class="auth-field">
            <span class="auth-label">{{ t("auth.email") }}</span>
            <input
              v-model="email"
              type="email"
              autocomplete="username"
              required
              class="text-input auth-input"
              placeholder="admin@example.com"
              data-testid="local-login-email"
            />
          </label>

          <label class="auth-field">
            <span class="auth-label">{{ t("auth.password") }}</span>
            <input
              v-model="password"
              type="password"
              autocomplete="current-password"
              required
              class="text-input auth-input"
              data-testid="local-login-password"
            />
          </label>

          <button
            type="submit"
            :class="[
              'btn',
              'auth-btn-full',
              auth.oidcEnabled ? '' : 'btn-primary',
            ]"
            :disabled="submitting"
            data-testid="btn-local-login"
          >
            <Lock :size="14" />
            <span>{{ submitting ? t("auth.signingIn") : t("auth.signIn") }}</span>
          </button>
        </form>
      </section>
    </main>
  </div>
</template>
