<script setup lang="ts">
import { RouterLink, type RouteLocationRaw } from "vue-router";

withDefaults(defineProps<{
  to?: RouteLocationRaw;
  size?: number;
}>(), {
  size: 22,
});
</script>

<template>
  <RouterLink
    v-if="to !== undefined"
    :to="to"
    class="brand-lockup brand-link"
    aria-label="Calliope"
  >
    <svg :width="size" :height="size" aria-hidden="true">
      <use href="#icon-calliope" />
    </svg>
    <span class="brand-lockup-wordmark">CALLIOPE</span>
  </RouterLink>
  <span v-else class="brand-lockup">
    <svg :width="size" :height="size" aria-hidden="true">
      <use href="#icon-calliope" />
    </svg>
    <span class="brand-lockup-wordmark">CALLIOPE</span>
  </span>
</template>
