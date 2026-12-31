<script setup lang="ts">
import { onMounted } from "vue";
import { RouterLink } from "vue-router";
import { t } from "../i18n";
import { useDocSessionStore } from "../stores/session";
import BrandLockup from "./BrandLockup.vue";
import CornerBrandFooter from "./CornerBrandFooter.vue";

const session = useDocSessionStore();
onMounted(() => {
  document.title = t("notFound.pageTitle");
  session.setTheme(session.theme);
});
</script>

<template>
  <div class="paraph-shell">
    <header class="app-header home-header">
      <div class="header-left">
        <BrandLockup to="/" />
      </div>
    </header>
    <main id="main-content" tabindex="-1" class="auth-stage" data-testid="not-found">
      <section class="auth-card" aria-labelledby="not-found-heading">
        <h1 id="not-found-heading" class="auth-title">{{ t("notFound.heading") }}</h1>
        <p>{{ t("notFound.body") }}</p>
        <RouterLink to="/" class="btn btn-primary">{{ t("common.backToDocuments") }}</RouterLink>
      </section>
    </main>
    <CornerBrandFooter variant="auth" />
  </div>
</template>
