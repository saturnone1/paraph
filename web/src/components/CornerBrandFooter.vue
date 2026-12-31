<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { t } from "../i18n";
import { useDocSessionStore } from "../stores/session";

withDefaults(defineProps<{
  variant?: "auth" | "sidebar" | "page";
}>(), {
  variant: "page",
});

const session = useDocSessionStore();
const artworkEnabled = import.meta.env.VITE_LIG_ARTWORK === "true";
const artworkFailed = ref(false);

const ligLogoSrc = computed(() =>
  session.theme === "dark"
    ? "/brand/lig/private/lig-dna-short-white.png"
    : "/brand/lig/private/lig-dna-short-blue.png",
);

watch(ligLogoSrc, () => {
  artworkFailed.value = false;
});
</script>

<template>
  <footer
    :class="['corner-brand-footer', `corner-brand-footer--${variant}`]"
    data-testid="corner-brand-footer"
  >
    <span class="corner-brand-lig">
      <img
        v-if="artworkEnabled && !artworkFailed"
        :src="ligLogoSrc"
        alt="LIG Defense &amp; Aerospace"
        class="corner-brand-lig-img"
        decoding="async"
        @error="artworkFailed = true"
      />
      <span v-else class="corner-brand-lig-text">LIG Defense &amp; Aerospace</span>
    </span>
    <span class="corner-brand-legacy">
      <svg width="12" height="12" aria-hidden="true">
        <use href="#icon-paraph-legacy" />
      </svg>
      <span>{{ t("brand.formerlyParaph") }}</span>
    </span>
  </footer>
</template>
