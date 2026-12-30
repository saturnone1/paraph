<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import {
  addAdminTeamMember,
  createAdminTeam,
  deleteAdminTeam,
  getTeam,
  listAdminUsers,
  listTeams,
  removeAdminTeamMember,
  updateAdminTeam,
  type AdminUserRecord,
  type TeamDetail,
  type TeamMemberRecord,
  type TeamSummary,
} from "../api/client";
import { memberCountLabel, t } from "../i18n";
import { localizeSystemName } from "../i18n/translate-server";
import { useTeamsStore } from "../stores/teams";
import { slotClass } from "../utils/presentation";
import { sameTeamName } from "../utils/teams";

const teamCache = useTeamsStore();
const teams = ref<TeamSummary[]>([]);
const selection = ref("");
const detail = ref<TeamDetail>();
const editId = ref<string>();
const teamNameInput = ref<HTMLInputElement>();
const memberHeading = ref<HTMLHeadingElement>();
const blankDraft = () => ({ name: "", slug: "", description: "", colorIndex: 0, oidcGroupName: "" });
const draft = ref(blankDraft());
const colors = [0, 1, 2, 3, 4, 5, 6, 7];
const loading = ref(true);
const busy = ref(false);
const error = ref("");
const feedback = ref("");
const memberError = ref("");
const memberLoading = ref(false);
const query = ref("");
const selectedUserId = ref("");
const userMatches = ref<AdminUserRecord[]>([]);
const matches = computed(() => userMatches.value.filter((user) =>
  !detail.value?.members.some((member) => member.userId === user.id)));
let detailRequest = 0;

function report(err: unknown) {
  error.value = err instanceof Error ? err.message : t("admin.errUpdateTeams");
}

async function refreshTeams() {
  teams.value = await listTeams({ scope: "all" });
}

onMounted(async () => {
  try {
    await refreshTeams();
  } catch (err) {
    report(err);
  } finally {
    loading.value = false;
  }
});

function edit(team: TeamSummary) {
  editId.value = team.id;
  draft.value = {
    name: team.name,
    slug: team.slug,
    description: team.description,
    colorIndex: team.colorIndex,
    oidcGroupName: team.oidcGroupName ?? "",
  };
  void nextTick(() => teamNameInput.value?.focus());
}

function resetForm() {
  editId.value = undefined;
  draft.value = blankDraft();
}

async function save(operation: () => Promise<void>, message: string) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  feedback.value = "";
  try {
    await operation();
    await refreshTeams();
    teamCache.reset();
    feedback.value = message;
  } catch (err) {
    report(err);
  } finally {
    busy.value = false;
  }
}

function saveTeam() {
  const name = draft.value.name.trim();
  if (!name) return;
  const id = editId.value;
  const others = teams.value.filter((team) => team.id !== id);
  const renamed = teams.value.find((team) => team.id === id)?.name !== name;
  if (renamed && others.some((team) => sameTeamName(team.name, name)) &&
      !window.confirm(t("admin.confirmDuplicateTeam", { name }))) return;
  const { slug, description, colorIndex, oidcGroupName } = draft.value;
  const input = { name, description: description.trim(), colorIndex, oidcGroupName: oidcGroupName.trim() || null };
  return save(async () => {
    if (id) await updateAdminTeam(id, input);
    else await createAdminTeam({ ...input, slug: slug.trim() || undefined });
    resetForm();
    if (id && selection.value === id) await loadMembers(id);
  }, id ? t("admin.teamUpdated") : t("admin.teamCreated"));
}

function deleteTeam(team: TeamSummary) {
  if (!window.confirm(t("admin.confirmDeleteTeam", { name: team.name }))) return;
  return save(async () => {
    await deleteAdminTeam(team.id);
    if (editId.value === team.id) resetForm();
    if (selection.value === team.id) closeMembers();
  }, t("admin.teamDeleted"));
}

async function loadMembers(id: string) {
  const request = ++detailRequest;
  memberLoading.value = true;
  memberError.value = "";
  try {
    const result = await getTeam(id);
    if (request === detailRequest) detail.value = result;
  } catch (err) {
    if (request === detailRequest) {
      memberError.value = err instanceof Error ? err.message : t("admin.errLoadMembers");
    }
  } finally {
    if (request === detailRequest) memberLoading.value = false;
  }
}

function selectMembers(id: string) {
  selection.value = id;
  detail.value = undefined;
  query.value = "";
  selectedUserId.value = "";
  void loadMembers(id);
  void nextTick(() => memberHeading.value?.focus());
}

function closeMembers() {
  detailRequest += 1;
  selection.value = "";
  detail.value = undefined;
}

watch([selection, query], ([id, term], _, onCleanup) => {
  selectedUserId.value = "";
  userMatches.value = [];
  if (!id || !term.trim()) return;
  let current = true;
  const timer = setTimeout(async () => {
    try {
      const result = await listAdminUsers({ q: term, limit: 20 });
      if (current) userMatches.value = result.items;
    } catch (err) {
      if (current) memberError.value = err instanceof Error ? err.message : t("admin.errFindUsers");
    }
  }, 180);
  onCleanup(() => {
    current = false;
    clearTimeout(timer);
  });
});

function addMember() {
  const id = selection.value;
  const userId = selectedUserId.value;
  if (!id || !userId) return;
  return save(async () => {
    await addAdminTeamMember(id, { userId });
    selectedUserId.value = "";
    query.value = "";
    await loadMembers(id);
  }, t("admin.memberAdded"));
}

function removeMember(member: TeamMemberRecord) {
  const id = selection.value;
  if (!id || member.source !== "manual") return;
  return save(async () => {
    await removeAdminTeamMember(id, member.userId);
    await loadMembers(id);
  }, t("admin.memberRemoved"));
}
</script>

<template>
  <div class="admin-team-layout">
    <section class="admin-card">
      <h2>{{ editId ? t("admin.editTeam") : t("admin.createTeam") }}</h2>
      <form class="admin-form" @submit.prevent="saveTeam">
        <label class="admin-field">{{ t("exportImport.name") }}<input ref="teamNameInput" v-model="draft.name" class="text-input" type="text" required /></label>
        <label v-if="!editId" class="admin-field">{{ t("admin.slug") }} <span class="admin-muted">{{ t("common.optionalParen") }}</span>
          <input v-model="draft.slug" class="text-input" type="text" aria-describedby="team-slug-hint" />
          <span id="team-slug-hint" class="admin-muted">{{ t("admin.slugHint") }}</span>
        </label>
        <label class="admin-field">{{ t("exportImport.description") }}<textarea v-model="draft.description" class="text-input" rows="2" /></label>
        <label class="admin-field">{{ t("admin.oidcGroup") }} <span class="admin-muted">{{ t("common.optionalParen") }}</span>
          <input v-model="draft.oidcGroupName" class="text-input" type="text" />
        </label>
        <fieldset class="admin-colors">
          <legend>{{ t("admin.color") }}</legend>
          <label v-for="color in colors" :key="color" class="admin-color">
            <input v-model="draft.colorIndex" type="radio" name="team-color" :value="color" :aria-label="t('admin.colorAria', { index: color + 1 })" />
            <span :class="['team-dot', slotClass(color)]" aria-hidden="true" />
          </label>
        </fieldset>
        <div class="admin-actions">
          <button class="btn btn-primary" type="submit" :disabled="busy || !draft.name.trim()">{{ editId ? t("admin.saveTeam") : t("admin.createTeam") }}</button>
          <button v-if="editId" class="btn" type="button" :disabled="busy" @click="resetForm">{{ t("common.cancel") }}</button>
        </div>
      </form>
    </section>

    <section class="admin-card">
      <h2>{{ t("common.teams") }}</h2>
      <p v-if="error" class="docs-error-banner" role="alert">{{ error }}</p>
      <p v-if="feedback" class="admin-feedback" role="status">{{ feedback }}</p>
      <p v-if="loading" class="admin-muted" role="status">{{ t("admin.loadingTeams") }}</p>
      <p v-else-if="!teams.length && !error" class="admin-muted">{{ t("admin.noTeamsYet") }}</p>
      <ul v-if="teams.length" class="admin-team-list">
        <li v-for="team in teams" :key="team.id" class="admin-team-row">
          <div>
            <strong class="team-chip"><span :class="['team-dot', slotClass(team.colorIndex)]" aria-hidden="true" />{{ team.name }}</strong>
            <div class="admin-muted tabular">{{ team.slug }} · {{ memberCountLabel(team.memberCount) }}</div>
            <p v-if="team.description">{{ team.description }}</p>
            <span v-if="team.oidcGroupName" class="badge" :title="t('admin.oidcGroupTitle', { name: team.oidcGroupName })">{{ team.oidcGroupName }}</span>
          </div>
          <div class="admin-actions">
            <button class="btn btn-sm" type="button" :disabled="busy" :aria-expanded="selection === team.id"
              @click="selectMembers(team.id)">{{ t("admin.members") }}</button>
            <button class="btn btn-sm" type="button" :disabled="busy" @click="edit(team)">{{ t("common.edit") }}</button>
            <button class="btn btn-sm admin-danger" type="button" :disabled="busy" @click="deleteTeam(team)">{{ t("common.delete") }}</button>
          </div>
        </li>
      </ul>
    </section>

    <section v-if="selection" class="admin-card admin-members" aria-labelledby="team-members-title">
      <div class="admin-member-header">
        <h2 id="team-members-title" ref="memberHeading" tabindex="-1">{{ detail ? t("admin.teamMembersNamed", { name: detail.name }) : t("admin.teamMembersTitle") }}</h2>
        <button type="button" class="btn btn-sm" :disabled="busy" @click="closeMembers">{{ t("common.close") }}</button>
      </div>
      <p v-if="memberError" class="docs-error-banner" role="alert">{{ memberError }}</p>
      <p v-if="memberLoading" class="admin-muted" role="status">{{ t("admin.loadingMembers") }}</p>
      <template v-if="detail">
        <form class="admin-filter-bar" @submit.prevent="addMember">
          <label class="admin-field">{{ t("admin.findUser") }}<input v-model="query" class="text-input" type="search" :placeholder="t('admin.nameOrEmail')" :disabled="busy" /></label>
          <label class="admin-field">{{ t("admin.userToAdd") }}
            <select v-model="selectedUserId" class="role-select" :disabled="busy || !matches.length">
              <option value="" disabled>{{ t("admin.selectUser") }}</option>
              <option v-for="user in matches" :key="user.id" :value="user.id">{{ localizeSystemName(user.displayName) }} ({{ user.email }})</option>
            </select>
          </label>
          <button type="submit" class="btn btn-primary" :disabled="busy || memberLoading || !selectedUserId">{{ t("admin.addMember") }}</button>
        </form>
        <p v-if="!detail.members.length && !memberLoading" class="admin-muted">{{ t("admin.noMembersYet") }}</p>
        <ul class="admin-team-list">
          <li v-for="member in detail.members" :key="member.userId" class="admin-team-row">
            <div><strong>{{ localizeSystemName(member.displayName) }}</strong><div class="member-email">{{ member.email }}</div></div>
            <div class="admin-actions">
              <span class="badge">{{ member.source === "oidc" ? "OIDC" : t("admin.manual") }}</span>
              <button v-if="member.source === 'manual'" type="button" class="btn btn-sm admin-danger"
                :aria-label="t('share.removeMemberAria', { name: localizeSystemName(member.displayName) })" :disabled="busy || memberLoading"
                @click="removeMember(member)">{{ t("common.remove") }}</button>
            </div>
          </li>
        </ul>
      </template>
    </section>
  </div>
</template>
