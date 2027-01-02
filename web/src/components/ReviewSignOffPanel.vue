<script setup lang="ts">
import AuthorAvatar from "./AuthorAvatar.vue";
import AuthorName from "./AuthorName.vue";
import { AlertTriangle, Bot, Check, Clock3, ShieldCheck, X } from "lucide-vue-next";
import { DialogClose, DialogContent, DialogDescription, DialogPortal, DialogRoot, DialogTitle } from "reka-ui";
import { computed, onMounted, ref, watch } from "vue";
import { listDocTeams, type ApprovalDecision, type ApprovalReviewer, type DocTeamGrantRecord } from "../api/client";
import { memberCountLabel, roleLabel, t } from "../i18n";
import { localizeSystemName } from "../i18n/translate-server";
import { useApprovalsStore } from "../stores/approvals";
import { useAuthStore } from "../stores/auth";
import { useDocSessionStore } from "../stores/session";
import { useVersionsStore } from "../stores/versions";
import { formatRelativeTime, initialsFor, slotClass } from "../utils/presentation";
import { diffProsemirrorVersions, type LoroDoc } from "loro-prosemirror/wasm";
import AuthorDiff from "./AuthorDiff.vue";

const props = defineProps<{ canRequest: boolean; canDecide: boolean; doc?: LoroDoc }>();
const session = useDocSessionStore();
const auth = useAuthStore();
const approvals = useApprovalsStore();
const history = useVersionsStore();
const filter = ref("");
const selected = ref<string[]>(approvals.reviewers.map(reviewer => reviewer.reviewerId));
const note = ref("");
const reviewed = ref<{ hash: string; json: string }>();
const changedSinceClick = computed(() => {
  const before = reviewed.value;
  if (!approvals.reviewAgain || !before || !props.doc || before.hash === approvals.revision) return null;
  return diffProsemirrorVersions(before.json, props.doc.exportPmJson(false), "[]");
});
const selectedTeams = ref<string[]>([]);
const grants = ref<DocTeamGrantRecord[]>([]);
const teamError = ref("");
const eligibleTeams = computed(() => grants.value.filter((grant) => grant.role !== "view" && grant.memberCount > 0));
const teamCandidates = computed(() => eligibleTeams.value.filter((grant) => {
  const query = filter.value.trim().toLowerCase();
  return grant.teamName.toLowerCase().includes(query) || grant.teamSlug.toLowerCase().includes(query);
}));
const requestedTeams = computed(() => selectedTeams.value.filter((id) =>
  eligibleTeams.value.some((grant) => grant.teamId === id)));
const eligible = computed(() => approvals.members.filter(member => member.role !== "view"));
const candidates = computed(() => eligible.value.filter(member =>
  [member.displayName, localizeSystemName(member.displayName)].some((name) =>
    name.toLowerCase().includes(filter.value.trim().toLowerCase())),
));
const requested = computed(() => selected.value.filter(id => eligible.value.some(member => member.userId === id)));
const isReviewer = computed(() => approvals.reviewers.some(reviewer => reviewer.reviewerId === auth.user?.id));
const progressPercent = computed(() => approvals.reviewers.length
  ? Math.round((approvals.signed / approvals.reviewers.length) * 100)
  : 0);

const statuses = computed<Record<ApprovalReviewer["status"], { label: string; style: string }>>(() => ({
  pending: { label: t("review.pending"), style: "" },
  approved: { label: t("review.approved"), style: "badge-ok" },
  changes_requested: { label: t("review.changesRequested"), style: "badge-danger" },
}));

function versionReference(id: string) {
  const version = history.versions.find(version => version.id === id);
  return version ? `v${version.versionNum}` : id.slice(0, 8);
}

async function request() {
  if (!props.canRequest || (!requested.value.length && !requestedTeams.value.length)) return;
  const saved = await approvals.save(session.docUuid, {
    kind: "request", reviewerIds: requested.value, teamIds: requestedTeams.value,
  });
  if (saved) selectedTeams.value = [];
}

async function decide(status: ApprovalDecision) {
  if (!props.canDecide || !isReviewer.value) return;
  if (status === "approved" && props.doc) {
    reviewed.value = { hash: approvals.revision, json: props.doc.exportPmJson(false) };
  }
  if (await approvals.save(session.docUuid, { kind: "decision", status, note: note.value.trim() || undefined })) {
    note.value = "";
    if (status === "approved") void history.load(session.docUuid);
  }
}

watch(() => approvals.reviewers.map(reviewer => reviewer.reviewerId).sort().join(","), () => {
  selected.value = approvals.reviewers.map(reviewer => reviewer.reviewerId);
});
watch([() => props.canRequest, () => approvals.open, () => session.docUuid],
  async ([canRequest, open, docId], _, onCleanup) => {
    if (!canRequest || !open || !docId) return;
    let current = true;
    onCleanup(() => { current = false; });
    void approvals.loadMembers(docId);
    teamError.value = "";
    grants.value = [];
    try {
      const result = await listDocTeams(docId);
      if (current) grants.value = result;
    } catch (err) {
      if (current) teamError.value = err instanceof Error ? err.message : t("review.errLoadTeams");
    }
  }, { immediate: true });

onMounted(() => {
  void approvals.refresh(session.docUuid);
  void history.load(session.docUuid);
});
</script>

<template>
  <DialogRoot v-model:open="approvals.open" :modal="false">
    <DialogPortal>
      <DialogContent class="signoff-panel" data-testid="review-sign-off-panel">
        <div class="signoff-header">
          <DialogTitle><ShieldCheck :size="17" /> {{ t("review.title") }}</DialogTitle>
          <DialogClose as-child>
            <button class="btn btn-ghost btn-icon" type="button" :aria-label="t('review.closeAria')"><X :size="16" /></button>
          </DialogClose>
        </div>
        <DialogDescription class="sr-only">{{ t("review.description") }}</DialogDescription>

        <div class="signoff-body">
          <div class="signoff-status">
            <span class="badge signoff-status-badge" :class="{
              'badge-review': approvals.reviewStatus === 'in_review' || approvals.reviewStatus === 'approved_outdated',
              'badge-ok': approvals.reviewStatus === 'approved',
              'badge-danger': approvals.reviewStatus === 'changes_requested',
            }">
              <Check v-if="approvals.reviewStatus === 'approved'" :size="12" aria-hidden="true" />
              <AlertTriangle v-else-if="approvals.reviewStatus === 'approved_outdated' || approvals.reviewStatus === 'changes_requested'" :size="12" aria-hidden="true" />
              <ShieldCheck v-else :size="12" aria-hidden="true" />
              {{ approvals.label }}
            </span>
            <button
              v-if="approvals.reviewStatus === 'approved_outdated'"
              type="button"
              class="btn signoff-diff-button"
              :aria-pressed="approvals.showDiff"
              :disabled="approvals.loadingDiff"
              @click="approvals.loadDiff(session.docUuid)"
            ><AlertTriangle :size="13" aria-hidden="true" />{{ t("review.diffSinceApproval") }}</button>
          </div>
          <p v-if="approvals.reviewAgain" class="signoff-stale-notice" role="alert"><AlertTriangle :size="14" aria-hidden="true" /><span>{{ t("review.changedAgain") }}</span></p>
          <p v-if="approvals.error" class="history-muted badge-danger" role="alert">{{ approvals.error }}</p>
          <AuthorDiff v-if="changedSinceClick && !approvals.showDiff" :blocks="changedSinceClick" />
          <AuthorDiff v-if="approvals.diff" :blocks="approvals.diff" />

          <form v-if="isReviewer && canDecide" class="signoff-card" @submit.prevent="decide('approved')">
            <label for="signoff-note">{{ t("review.yourReview") }}</label>
            <textarea id="signoff-note" v-model="note" class="text-input signoff-note" maxlength="2000" :placeholder="t('review.optionalNote')" />
            <div class="signoff-actions">
              <button class="btn signoff-request-changes" type="button" :disabled="approvals.saving" @click="decide('changes_requested')">
                <AlertTriangle :size="14" /> {{ t("review.requestChanges") }}
              </button>
              <button class="btn btn-primary" type="submit" :disabled="approvals.saving || !approvals.revision || (approvals.showDiff && !approvals.diff)"><Check :size="14" /> {{ t("review.approve") }}</button>
            </div>
          </form>

          <section class="signoff-card">
            <div class="signoff-row">
              <h3>{{ t("review.reviewers") }}</h3>
              <span v-if="approvals.reviewers.length" class="count-pill">{{ t("review.signedCount", { signed: approvals.signed, total: approvals.reviewers.length }) }}</span>
            </div>
            <p v-if="!approvals.reviewers.length && !approvals.loading" class="history-muted">{{ t("review.noReviewRequested") }}</p>
            <div v-if="approvals.reviewers.length" class="signoff-progress" role="progressbar" :aria-label="t('review.progressAria')"
              aria-valuemin="0" :aria-valuemax="approvals.reviewers.length" :aria-valuenow="approvals.signed">
              <span :style="{ width: progressPercent + '%' }" />
            </div>
            <div v-for="reviewer in approvals.reviewers" :key="reviewer.id" class="signoff-reviewer" :class="'signoff-reviewer--' + reviewer.status">
              <div class="signoff-row">
                <span class="signoff-person">
                  <AuthorAvatar aria-hidden="true" class="avatar-sm" :class="slotClass(reviewer.colorIndex)" :name="reviewer.reviewerName" :agent="!!reviewer.decidedByTokenId" />
                  <AuthorName :name="reviewer.reviewerName" :agent="!!reviewer.decidedByTokenId" />
                  <span v-if="reviewer.decidedByTokenId" class="badge agent-badge"><Bot :size="10" aria-hidden="true" />{{ t("common.agent") }}</span>
                </span>
                <span class="badge signoff-reviewer-status" :class="statuses[reviewer.status].style">
                  <Clock3 v-if="reviewer.status === 'pending'" :size="12" aria-hidden="true" />
                  <Check v-else-if="reviewer.status === 'approved'" :size="12" aria-hidden="true" />
                  <AlertTriangle v-else :size="12" aria-hidden="true" />
                  {{ statuses[reviewer.status].label }}
                </span>
              </div>
              <div class="signoff-meta history-muted">
                <span v-if="reviewer.versionId">{{ t("review.approvedVersionPrefix") }}<code :title="reviewer.versionId">{{ versionReference(reviewer.versionId) }}</code> · </span>
                <time :datetime="reviewer.decidedAt ?? reviewer.requestedAt" :title="reviewer.decidedAt ?? reviewer.requestedAt">
                  {{ formatRelativeTime(reviewer.decidedAt ?? reviewer.requestedAt) }}
                </time>
              </div>
              <blockquote v-if="reviewer.note" class="signoff-meta">{{ reviewer.note }}</blockquote>
            </div>
          </section>

          <form v-if="canRequest" class="signoff-card" @submit.prevent="request">
            <h3>{{ t("review.requestReview") }}</h3>
            <input v-model="filter" class="text-input" :placeholder="t('review.filterReviewers')" :aria-label="t('review.filterReviewers')" @keydown.enter.prevent />
            <p v-if="approvals.memberError" class="history-muted" role="alert">{{ approvals.memberError }}</p>
            <p v-if="filter.trim() && !candidates.length && !teamCandidates.length" class="history-muted">{{ t("review.noMatchingReviewers") }}</p>
            <div v-if="candidates.length" class="signoff-candidates">
              <label v-for="member in candidates" :key="member.userId" class="signoff-row">
                <span class="signoff-person">
                  <input v-model="selected" type="checkbox" :value="member.userId" />
                  <span :class="['avatar', 'avatar-sm', slotClass(member.colorIndex)]" aria-hidden="true">{{ initialsFor(member.displayName) }}</span>
                  {{ localizeSystemName(member.displayName) }}
                </span>
                <span class="history-muted signoff-role">{{ roleLabel(member.role) }}</span>
              </label>
            </div>
            <p v-if="teamError" class="history-muted" role="alert">{{ teamError }}</p>
            <div v-if="teamCandidates.length" class="signoff-candidates" role="group" :aria-label="t('common.teams')">
              <label v-for="team in teamCandidates" :key="team.teamId" class="signoff-row">
                <span class="signoff-person">
                  <input v-model="selectedTeams" type="checkbox" :value="team.teamId" />
                  <span :class="['team-dot', slotClass(team.colorIndex)]" aria-hidden="true" />
                  {{ team.teamName }} <span class="badge">{{ t("common.team") }}</span>
                </span>
                <span class="history-muted tabular">{{ memberCountLabel(team.memberCount) }}</span>
              </label>
            </div>
            <p class="history-muted">{{ t("review.requestReplacesNote") }}</p>
            <div class="signoff-actions">
              <span class="history-muted" role="status">{{ t("review.selectedCount", { count: requested.length + requestedTeams.length }) }}</span>
              <button class="btn btn-primary" type="submit" :disabled="(!requested.length && !requestedTeams.length) || approvals.saving">{{ t("review.requestReview") }}</button>
            </div>
          </form>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
