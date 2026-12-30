import { hapticSuccess, hapticWarning } from "../mobile/native";
import { defineStore } from "pinia";
import { computed, ref, shallowRef } from "vue";
import { t } from "../i18n";
import {
  ApiClientError, getApprovalDiff, listApprovals, listDocMembers, requestDocReview, submitApproval,
  type ApprovalDecision, type ApprovalReport, type DiffBlock, type DocMemberRecord, type RequestDocReviewInput,
} from "../api/client";

export const useApprovalsStore = defineStore("approvals", () => {
  const open = ref(false);
  const members = shallowRef<DocMemberRecord[]>([]);
  const memberError = ref("");
  const report = shallowRef<ApprovalReport | null>(null);
  const diff = shallowRef<DiffBlock[] | null>(null);
  const loading = ref(false);
  const saving = ref(false);
  const loadingDiff = ref(false);
  const error = ref("");
  const reviewStatus = computed(() => report.value?.reviewStatus ?? "draft");
  const reviewers = computed(() => report.value?.reviewers ?? []);
  const signed = computed(() => reviewers.value.filter((reviewer) => reviewer.status === "approved").length);
  const label = computed(() => {
    const params = { signed: signed.value, total: reviewers.value.length };
    switch (reviewStatus.value) {
      case "in_review": return t("review.labelInReview", params);
      case "approved": return t("review.labelApproved", params);
      case "approved_outdated": {
        const freshness = report.value?.freshness;
        if (freshness?.status !== "outdated") return t("review.labelApprovedOutdated");
        return freshness.editCount === 1
          ? t("review.labelApprovedOutdatedOne")
          : t("review.labelApprovedOutdatedMany", { count: freshness.editCount });
      }
      case "changes_requested": return t("review.labelChangesRequested");
      case "draft": return t("review.labelDraft");
    }
  });

  const revision = ref("");
  const showDiff = ref(false);
  const reviewAgain = ref(false);
  let generation = 0;
  let reportRequest = 0;
  let diffRequest = 0;

  function reset() {
    generation += 1;
    revision.value = "";
    showDiff.value = false;
    reviewAgain.value = false;
    reportRequest += 1;
    diffRequest += 1;
    open.value = false;
    report.value = null;
    members.value = [];
    memberError.value = "";
    diff.value = null;
    loading.value = false;
    saving.value = false;
    loadingDiff.value = false;
    error.value = "";
  }

  async function refresh(docId: string) {
    const request = ++reportRequest;
    const previousError = error.value;
    loading.value = true;
    try {
      const result = await listApprovals(docId);
      if (request === reportRequest) {
        report.value = result;
        if (result.reviewStatus !== "approved_outdated") showDiff.value = false;
        if (open.value && showDiff.value && !diff.value) void loadDiff(docId);
        if (error.value === previousError) error.value = "";
      }
    } catch (err) {
      if (request === reportRequest) error.value = err instanceof Error ? err.message : t("review.errLoadReviewers");
    } finally {
      if (request === reportRequest) loading.value = false;
    }
  }

  async function loadMembers(docId: string) {
    const token = generation;
    memberError.value = "";
    try {
      const items = await listDocMembers(docId);
      if (token === generation) members.value = items;
    } catch (err) {
      if (token === generation) memberError.value = err instanceof Error ? err.message : t("review.errLoadMembers");
    }
  }

  function documentChanged(hash: string) {
    revision.value = hash;
    ++diffRequest;
    ++reportRequest;
    loading.value = false;
    diff.value = null;
    loadingDiff.value = false;
  }

  async function loadDiff(docId: string) {
    if (!revision.value) return;
    showDiff.value = true;
    const request = ++diffRequest;
    loadingDiff.value = true;
    error.value = "";
    try {
      const blocks = await getApprovalDiff(docId, revision.value);
      if (request === diffRequest) diff.value = blocks;
    } catch (err) {
      if (request === diffRequest) error.value = err instanceof Error ? err.message : t("review.errLoadDiff");
    } finally {
      if (request === diffRequest) loadingDiff.value = false;
    }
  }

  function onApprovalUpdated(docId: string) {
    diffRequest += 1;
    diff.value = null;
    loadingDiff.value = false;
    void refresh(docId);
  }

  async function save(docId: string, operation:
    | ({ kind: "request" } & RequestDocReviewInput)
    | { kind: "decision"; status: ApprovalDecision; note?: string },
  ) {
    if (saving.value) return false;
    if (operation.kind === "decision" && operation.status === "approved" && (!revision.value || (showDiff.value && !diff.value))) return false;
    reviewAgain.value = false;
    const token = generation;
    saving.value = true;
    error.value = "";
    try {
      const result = operation.kind === "request"
        ? await requestDocReview(docId, { reviewerIds: operation.reviewerIds, teamIds: operation.teamIds })
        : await submitApproval(docId, operation.status, revision.value, operation.note);
      if (token !== generation) return false;
      report.value = result;
      onApprovalUpdated(docId);
      if (operation.kind === "decision") {
        if (operation.status === "approved") hapticSuccess();
        else hapticWarning();
      }
      return true;
    } catch (err) {
      if (token !== generation) return false;
      if (err instanceof ApiClientError && err.code === "FRONTIERS_CONFLICT") {
        reviewAgain.value = true;
        showDiff.value = true;
        onApprovalUpdated(docId);
      } else if (err instanceof ApiClientError && err.code === "REVIEW_NOT_REQUESTED") {
        error.value = t("review.errNotRequested");
      } else if (err instanceof ApiClientError && err.code === "INVALID_REVIEWER") {
        error.value = t("review.errInvalidReviewer");
        void loadMembers(docId);
      } else if (err instanceof ApiClientError && err.status === 403) {
        error.value = operation.kind === "request"
          ? t("review.errNoPermissionRequest")
          : t("review.errNotEligibleDecide");
      } else {
        error.value = err instanceof Error ? err.message : t("review.errSave");
      }
      return false;
    } finally {
      if (token === generation) saving.value = false;
    }
  }

  return { open, report, revision, showDiff, reviewAgain, documentChanged, members, memberError, loadMembers, diff, loading, saving, loadingDiff, error, reviewStatus, reviewers, signed, label,
    reset, refresh, loadDiff, onApprovalUpdated, save };
});
