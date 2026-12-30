<script setup lang="ts">
import { computed } from "vue";
import { t } from "../i18n";
import { authorAttribution, initialsFor } from "../utils/presentation";

const props = defineProps<{ name: string; agent: boolean; self?: boolean }>();
const author = computed(() => authorAttribution(props.name, props.agent));
</script>

<template>
  <span
    class="avatar" role="img"
    :aria-label="agent ? author.label + t('author.agentSr') : author.label"
    :title="author.label + (self ? t('author.youSuffix') : '')"
  >{{ initialsFor(author.person || author.tool) }}</span>
</template>
