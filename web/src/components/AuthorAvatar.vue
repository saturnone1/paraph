<script setup lang="ts">
import { computed } from "vue";
import { t } from "../i18n";
import { localizeSystemName } from "../i18n/translate-server";
import { authorAttribution, initialsFor } from "../utils/presentation";

const props = defineProps<{ name: string; agent: boolean; self?: boolean }>();
const author = computed(() => authorAttribution(props.agent ? props.name : localizeSystemName(props.name), props.agent));
// Initials come from the stored name, as they do everywhere else.
const initials = computed(() => {
  const { person, tool } = authorAttribution(props.name, props.agent);
  return initialsFor(person || tool);
});
</script>

<template>
  <span
    class="avatar" role="img"
    :aria-label="agent ? author.label + t('author.agentSr') : author.label"
    :title="author.label + (self ? t('author.youSuffix') : '')"
  >{{ initials }}</span>
</template>
