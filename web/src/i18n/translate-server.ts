import { locale, t } from "./index";

const KO_API_ERROR_BY_CODE: Readonly<Record<string, string>> = {
  APPROVAL_NOT_FOUND: "검토 요청을 찾을 수 없습니다.",
  CANNOT_DELETE_ROOT_MESSAGE: "스레드의 첫 댓글은 삭제할 수 없습니다.",
  CANNOT_MODIFY_OWNER: "문서 소유자의 권한은 변경할 수 없습니다.",
  CANNOT_REMOVE_OWNER: "문서 소유자는 제거할 수 없습니다.",
  COMMENT_MESSAGE_NOT_FOUND: "댓글을 찾을 수 없습니다.",
  COMMENT_NOT_FOUND: "댓글을 찾을 수 없습니다.",
  DATABASE_BUSY: "데이터베이스가 사용 중입니다. 잠시 후 다시 시도해 주세요.",
  DOCUMENT_CHANGED: "문서가 변경되었습니다. 최신 내용을 확인한 뒤 다시 시도해 주세요.",
  DOCUMENT_TOO_LARGE: "문서 크기가 허용 한도를 초과했습니다.",
  FOLDER_CYCLE: "폴더를 자신의 하위 폴더로 이동할 수 없습니다.",
  FOLDER_DEPTH_EXCEEDED: "폴더를 더 깊이 중첩할 수 없습니다.",
  FOLDER_NOT_FOUND: "폴더를 찾을 수 없습니다.",
  FRONTIERS_CONFLICT: "문서가 변경되었습니다. 최신 내용을 확인한 뒤 다시 시도해 주세요.",
  INVALID_COLOR: "색상 값이 올바르지 않습니다.",
  INVALID_COMMENT_BODY: "댓글 내용이 비어 있거나 너무 깁니다.",
  INVALID_DESCRIPTION: "설명이 너무 깁니다. 500자 이내로 입력해 주세요.",
  INVALID_FOLDER_NAME: "폴더 이름이 비어 있거나 너무 깁니다.",
  INVALID_REVIEWER: "검토자로 지정할 수 없는 사용자가 있습니다.",
  INVALID_SLUG: "슬러그는 영문, 숫자, '-', '_'만 사용해 128자 이내로 입력해 주세요.",
  INVALID_STATUS: "상태 값이 올바르지 않습니다.",
  INVALID_TAGS: "태그가 너무 많거나 너무 깁니다.",
  INVALID_TEAM_NAME: "팀 이름은 1자 이상 80자 이내로 입력해 주세요.",
  INVALID_TIMESTAMP: "날짜 형식이 올바르지 않습니다.",
  INVALID_TITLE: "제목이 비어 있거나 너무 깁니다. 200자 이내로 입력해 주세요.",
  OIDC_GROUP_CONFLICT: "이 OIDC 그룹은 이미 다른 팀에 연결되어 있습니다.",
  PATCH_TARGET_CONFLICT: "변경할 내용이 이미 달라졌습니다. 문서를 확인한 뒤 다시 시도해 주세요.",
  REVIEW_NOT_REQUESTED: "요청된 검토가 없습니다.",
  SHARE_LINK_EXPIRED: "만료된 공유 링크입니다.",
  SUGGESTION_CONFLICT: "제안이 문서의 최근 변경 사항과 충돌합니다.",
  TEAM_SLUG_CONFLICT: "이미 사용 중인 팀 슬러그입니다. 다른 슬러그를 입력해 주세요.",
  VERSION_NOT_FOUND: "버전을 찾을 수 없습니다.",
  VERSION_UNCHANGED: "마지막 버전 이후 변경된 내용이 없습니다.",
  ADMIN_REQUIRED: "인스턴스 관리자 권한이 필요합니다.",
  ATTACHMENT_NOT_FOUND: "첨부 파일을 찾을 수 없습니다.",
  ATTACHMENT_TOO_LARGE: "첨부 파일 크기가 허용 한도를 초과했습니다.",
  AUTH_UPSTREAM_ERROR: "인증 공급자 통신 중 오류가 발생했습니다.",
  COMMENTS_TOO_LARGE: "댓글 내용이 허용 크기를 초과했습니다.",
  DB_UNAVAILABLE: "데이터베이스에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.",
  DEMO_FULL: "공개 데모 저장 공간 또는 접속 정원이 가득 찼습니다.",
  DEMO_QUOTA: "공개 데모의 요청 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.",
  DEMO_RESTRICTED: "공개 데모에서는 이 작업을 수행할 수 없습니다.",
  DOC_NOT_FOUND: "문서를 찾을 수 없습니다.",
  DOC_TOO_LARGE: "문서 크기가 허용 한도를 초과했습니다.",
  DOC_TRASHED: "문서가 휴지통에 있습니다. 편집하려면 먼저 복원해 주세요.",
  DOCUMENT_ACCESS_CHANGED: "문서 접근 권한이 변경되었습니다.",
  FOLDER_SCOPE_MISMATCH: "같은 공간 안의 폴더로만 이동할 수 있습니다.",
  FORBIDDEN: "이 작업을 수행할 권한이 없습니다.",
  GROUP_NOT_ALLOWED: "허용된 그룹에 속해 있지 않습니다.",
  INTERNAL_ERROR: "서버 내부 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
  INVALID_API_TOKEN: "API 토큰이 유효하지 않거나 만료되었습니다.",
  INVALID_API_TOKEN_INPUT: "토큰 설정 값이 올바르지 않습니다.",
  INVALID_APPROVAL_NOTE: "검토 메모 형식이 올바르지 않습니다.",
  INVALID_ATTACHMENT: "지원하지 않거나 손상된 이미지 파일입니다.",
  INVALID_COMMENT_CURSOR: "댓글 위치 정보가 올바르지 않습니다.",
  INVALID_COMPARE_TO: "비교 대상 버전이 올바르지 않습니다.",
  INVALID_CREDENTIALS: "이메일 또는 비밀번호가 올바르지 않습니다.",
  INVALID_DOC_ID: "문서 ID가 올바르지 않습니다.",
  INVALID_EXPIRY: "만료 기간이 올바르지 않습니다.",
  INVALID_EXPORT_FORMAT: "지원하지 않는 내보내기 형식입니다.",
  INVALID_FILENAME: "파일 이름이 올바르지 않습니다.",
  INVALID_FORMAT: "형식이 올바르지 않습니다.",
  INVALID_INPUT: "입력 값이 올바르지 않습니다.",
  INVALID_JSON: "요청 데이터(JSON) 형식이 올바르지 않습니다.",
  INVALID_LABEL: "라벨 형식이 올바르지 않습니다.",
  INVALID_LINK_ID: "공유 링크 ID가 올바르지 않습니다.",
  INVALID_LINK_PASSWORD: "링크 비밀번호가 올바르지 않습니다.",
  INVALID_MARKDOWN_IMPORT: "마크다운 파일을 가져올 수 없습니다.",
  INVALID_MARKDOWN_REVISION: "마크다운 수정본이 올바르지 않습니다.",
  INVALID_MAX_USES: "최대 사용 횟수가 올바르지 않습니다.",
  INVALID_ORIGIN: "허용되지 않은 요청 출처입니다.",
  INVALID_PATH: "요청 경로가 올바르지 않습니다.",
  INVALID_QUERY: "검색 또는 조회 조건이 올바르지 않습니다.",
  INVALID_QUOTED_TEXT: "인용 텍스트가 올바르지 않습니다.",
  INVALID_REDIRECT: "리디렉션 주소가 올바르지 않습니다.",
  INVALID_REVIEWERS: "검토자 목록이 올바르지 않습니다.",
  INVALID_ROLE: "권한 값이 올바르지 않습니다.",
  INVALID_SUGGESTION_ID: "제안 ID가 올바르지 않습니다.",
  INVALID_TOKEN_SCOPE: "토큰 적용 범위가 올바르지 않습니다.",
  INVALID_USER_ID: "사용자 ID가 올바르지 않습니다.",
  INVALID_VERSION_LABEL: "버전 이름이 올바르지 않습니다.",
  INVALID_WEBHOOK: "웹훅 설정이 올바르지 않습니다.",
  LAST_ADMIN: "마지막 인스턴스 관리자는 관리자 권한을 유지해야 합니다.",
  LOCAL_AUTH_DISABLED: "로컬 계정 로그인이 비활성화되어 있습니다.",
  MARKDOWN_IMPORT_CONFLICT: "다른 변경 사항과 충돌하여 마크다운을 가져올 수 없습니다. 다시 시도해 주세요.",
  MARKDOWN_IMPORT_TIMEOUT: "마크다운 가져오기 시간이 초과되었습니다. 다시 시도해 주세요.",
  MARKDOWN_IMPORT_UNCONFIRMED: "마크다운 가져오기 반영 여부를 확인할 수 없습니다.",
  MARKDOWN_TOO_LARGE: "마크다운 크기가 허용 한도를 초과했습니다.",
  MEMBER_NOT_FOUND: "문서 멤버를 찾을 수 없습니다.",
  NOT_FOUND: "요청한 항목을 찾을 수 없습니다.",
  OIDC_EMAIL_CONFLICT: "이 이메일은 다른 로그인 방식의 계정에 이미 등록되어 있습니다.",
  OIDC_EMAIL_UNVERIFIED: "이메일 인증이 완료된 OIDC 계정만 로그인할 수 있습니다.",
  OIDC_NOT_CONFIGURED: "OIDC 인증이 설정되어 있지 않습니다.",
  ORIGIN_NOT_ALLOWED: "허용되지 않은 출처에서의 요청입니다.",
  PENDING_LINK_MISSING: "공유 링크 세션이 만료되었습니다. 링크를 다시 열어 주세요.",
  RATE_LIMITED: "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",
  SHARE_LINK_EXHAUSTED: "이 공유 링크의 최대 사용 횟수에 도달했습니다.",
  SHARE_LINK_INVALID: "유효하지 않은 공유 링크입니다.",
  SHARE_LINK_NOT_FOUND: "공유 링크를 찾을 수 없습니다.",
  SHARE_LINK_REVOKED: "폐기된 공유 링크입니다.",
  SHARE_LINK_UNAVAILABLE: "이 공유 링크를 사용할 수 없습니다.",
  SLUG_CONFLICT: "이미 사용 중인 문서 주소(슬러그)입니다.",
  TEAM_MEMBERSHIP_REQUIRED: "해당 팀의 멤버만 이 작업을 수행할 수 있습니다.",
  TEMPLATE_BUILTIN: "기본 제공 템플릿은 수정하거나 삭제할 수 없습니다.",
  TEMPLATE_NOT_FOUND: "템플릿을 찾을 수 없습니다.",
  TOKEN_APPROVAL_REQUIRES_EDIT: "승인 작업에는 편집 이상의 권한이 필요합니다.",
  TOKEN_SCOPE_DENIED: "현재 토큰의 허용 범위를 벗어난 요청입니다.",
  TOKEN_SELF_MINT_FORBIDDEN: "API 토큰으로는 새 토큰을 발급할 수 없습니다.",
  UNAUTHORIZED: "로그인이 필요합니다.",
  UNSUPPORTED_MEDIA_TYPE: "지원하지 않는 파일 형식입니다.",
  USER_NOT_FOUND: "사용자를 찾을 수 없습니다.",
  ZIP_EXPORT_BUSY: "현재 다른 ZIP 내보내기가 진행 중입니다. 잠시 후 다시 시도해 주세요.",
  ZIP_TOO_LARGE: "내보낼 번들 크기가 허용 한도를 초과했습니다.",
};

export function localizeApiError(code: string, status: number, serverMessage: string): string {
  if (locale.value !== "ko") {
    return serverMessage || `Request failed with status ${status}`;
  }
  const mapped = KO_API_ERROR_BY_CODE[code];
  if (mapped) return mapped;
  if (status === 401) return "로그인이 필요합니다.";
  if (status === 403) return "이 작업을 수행할 권한이 없습니다.";
  if (status === 404) return "요청한 항목을 찾을 수 없습니다.";
  if (status === 429) return "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.";
  if (status >= 500) return `서버 오류가 발생했습니다 (HTTP ${status}).`;
  return `요청을 처리할 수 없습니다 (${code}).`;
}

const KO_MARKDOWN_WARNINGS: Readonly<Record<string, string>> = {
  "Front matter is interpreted as Markdown body content. Metadata is not preserved.":
    "프런트 매터는 마크다운 본문으로 처리되며 메타데이터는 보존되지 않습니다.",
  "Dollar-delimited math is treated as Markdown. Use a fenced math block to keep TeX source.":
    "$ 기호로 감싼 수식은 일반 마크다운으로 처리됩니다. TeX 수식을 유지하려면 코드 펜스(```math) 블록을 사용하세요.",
  "Links without a label are omitted.":
    "라벨이 없는 링크는 생략되었습니다.",
  "Image alt text is kept as plain text without nested markup.":
    "이미지의 대체 텍스트(alt)는 중첩 서식 없이 일반 텍스트로 유지됩니다.",
  "Blocked link destinations are removed. Only the label is kept.":
    "차단된 링크 주소는 제거되고 링크 텍스트만 유지됩니다.",
  "Formatting around images is removed.":
    "이미지 주변의 서식은 제거됩니다.",
  "Blocked image sources are removed. Only the alt text is kept.":
    "차단된 이미지 출처는 제거되고 대체 텍스트만 유지됩니다.",
  "Formatting around footnote references is removed.":
    "각주 참조 주변의 서식은 제거됩니다.",
  "Raw HTML is saved as escaped text.":
    "원시 HTML은 이스케이프된 일반 텍스트로 저장됩니다.",
  "Unused link definitions are omitted.":
    "사용되지 않은 링크 정의는 생략되었습니다.",
};

export function localizeMarkdownWarnings(warnings: readonly string[]): string[] {
  if (locale.value !== "ko") return [...warnings];
  return warnings.map((warning) => KO_MARKDOWN_WARNINGS[warning] ?? warning);
}

const KO_CONFLICTS: Readonly<Record<string, string>> = {
  "This suggestion conflicts with changes to its source block. Reject it and suggest the change again.":
    "이 제안은 원본 블록의 변경 사항과 충돌합니다. 거절한 뒤 다시 제안해 주세요.",
  "The text marked for deletion has changed. Reject this suggestion and select the text again.":
    "삭제 대상으로 지정된 텍스트가 변경되었습니다. 이 제안을 거절하고 텍스트를 다시 선택해 주세요.",
  "Another suggestion covers this text. Review the overlapping suggestions before deleting it.":
    "다른 제안이 이 텍스트와 겹쳐 있습니다. 삭제하기 전에 겹치는 제안을 먼저 검토해 주세요.",
  "This block contains another suggestion. Review it before changing the block.":
    "이 블록 안에 다른 제안이 포함되어 있습니다. 블록을 변경하기 전에 먼저 검토해 주세요.",
};

export function localizeSuggestionConflict(conflict: string | undefined): string | undefined {
  if (!conflict || locale.value !== "ko") return conflict;
  return KO_CONFLICTS[conflict] ?? conflict;
}

const SUGGESTION_ERRORS: readonly [string, Parameters<typeof t>[0]][] = [
  ["conflicts with changes to its source block", "suggestions.conflictApplyFailed"],
  ["conflict: ", "suggestions.conflictApplyFailed"],
  ["This block contains another suggestion", "suggestions.pendingBlock"],
  ["pending structural suggestion", "suggestions.pendingBlock"],
  ["covers several suggestions", "suggestions.severalSuggestions"],
  ["cannot withdraw", "suggestions.withdrawBlocked"],
  ["was not found", "suggestions.changed"],
];

/** Explains a failed change. The core's own messages are for logs, so none is shown as it is. */
export function localizeSuggestionError(message: string): string {
  return t(SUGGESTION_ERRORS.find(([part]) => message.includes(part))?.[1] ?? "suggestions.notPossible");
}

/** A reason from the server's sync protocol. These are English only, so Korean shows a general sentence. */
export function localizeSyncReason(reason: string | null | undefined): string {
  return reason && (locale.value !== "ko" || /[가-힣]/.test(reason)) ? reason : t("editor.serverRejectedChange");
}

const KO_BLOCK_EDIT_ERRORS: Readonly<Record<string, string>> = {
  "The block is no longer available.": "해당 블록을 더 이상 찾을 수 없습니다.",
  "This change would detach a comment or suggestion.":
    "이 변경으로 인해 댓글 또는 제안의 위치가 분리될 수 있어 실행할 수 없습니다.",
};

export function localizeBlockEditError(message: string): string {
  if (locale.value !== "ko") return message;
  const cleaned = message.replace(/^invalid input: /, "");
  return KO_BLOCK_EDIT_ERRORS[cleaned] ?? cleaned;
}

const KO_BLOCK_TYPES: Readonly<Record<string, string>> = {
  paragraph: "문단",
  heading: "제목",
  blockquote: "인용구",
  bulletList: "글머리 기호 목록",
  orderedList: "번호 매기기 목록",
  taskList: "할 일 목록",
  listItem: "목록 항목",
  taskItem: "할 일 항목",
  codeBlock: "코드 블록",
  table: "표",
  tableRow: "표 행",
  tableCell: "표 셀",
  tableHeader: "표 머리글",
  horizontalRule: "구분선",
  hardBreak: "줄바꿈",
  footnoteReference: "각주 참조",
  footnoteDefinition: "각주",
  image: "이미지",
};

export function localizeBlockType(type: string | undefined): string {
  if (!type) return "";
  if (locale.value === "ko") {
    return KO_BLOCK_TYPES[type] ?? type;
  }
  const words = type.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function localizeBlockFormatToken(token: string): string {
  const trimmed = token.trim();
  if (trimmed === "Paragraph") return "문단";
  if (trimmed === "Blockquote") return "인용구";
  if (trimmed === "Bullet list") return "글머리 기호 목록";
  if (trimmed === "Task list") return "할 일 목록";
  if (trimmed === "Checked") return "완료됨";
  if (trimmed === "Unchecked") return "미완료";
  const heading = /^Heading (\d+)$/.exec(trimmed);
  if (heading) return `제목 ${heading[1]}`;
  const ordered = /^Ordered list from (\d+)$/.exec(trimmed);
  if (ordered) return `번호 목록 (${ordered[1]}부터)`;
  const taskFrom = /^Task list from (\d+)$/.exec(trimmed);
  if (taskFrom) return `할 일 목록 (${taskFrom[1]}부터)`;
  const code = /^Code \((.*)\)$/.exec(trimmed);
  if (code) return `코드 (${code[1] || "일반 텍스트"})`;
  const align = /^Alignment \((.*)\)$/.exec(trimmed);
  if (align) {
    const dir = ({ left: "왼쪽", center: "가운데", right: "오른쪽" } as Record<string, string>)[align[1] ?? ""] ?? align[1];
    return `정렬 (${dir || "기본"})`;
  }
  return trimmed;
}

const KO_MARK_NAMES: Readonly<Record<string, string>> = {
  bold: "굵게",
  italic: "기울임",
  strike: "취소선",
  code: "코드",
};

function localizeFormatChanges(raw: string): string {
  return raw.split(", ").map((part) => {
    const linkMatch = /^Link (.+) → (.+)$/.exec(part);
    if (linkMatch) {
      const [, from, to] = linkMatch;
      if (from === "no link") return `링크 추가 (${to})`;
      if (to === "no link") return `링크 삭제 (${from})`;
      return `링크 변경 (${from} → ${to})`;
    }
    const markMatch = /^([a-z]+) (on|off) → (on|off)$/.exec(part);
    if (markMatch) {
      const mark = KO_MARK_NAMES[markMatch[1]!] ?? markMatch[1];
      const from = markMatch[2] === "on" ? "적용" : "해제";
      const to = markMatch[3] === "on" ? "적용" : "해제";
      return `${mark} ${from} → ${to}`;
    }
    return part;
  }).join(", ");
}

export interface LocalizedSuggestionSummary {
  label: string;
  deleted?: string;
  inserted?: string;
  detail?: string;
  fullText: string;
}

export function localizeSuggestionSummary(
  text: string,
  kind: string,
): LocalizedSuggestionSummary {
  if (locale.value !== "ko") {
    const replacement = /^Replace: ("(?:[^"\\]|\\.)*") -> ("(?:[^"\\]|\\.)*")$/.exec(text);
    if (replacement) return { label: "Replace:", deleted: replacement[1], inserted: replacement[2], fullText: text };
    if (kind === "insert" || kind === "delete") {
      const detail = text.slice(text.indexOf(": ") + 2);
      return kind === "insert"
        ? { label: "Add:", inserted: detail, fullText: text }
        : { label: "Delete:", deleted: detail, fullText: text };
    }
    const [label, ...rest] = text.split(": ");
    if (!rest.length) return { label: text, detail: "", fullText: text };
    return { label: `${label}:`, detail: rest.join(": "), fullText: text };
  }

  // Handle combined "... · Format: ..." suffix
  const formatSplit = text.indexOf(" · Format: ");
  const mainPart = formatSplit >= 0 ? text.slice(0, formatSplit) : text;
  const formatSuffix = formatSplit >= 0
    ? ` · 서식: ${localizeFormatChanges(text.slice(formatSplit + " · Format: ".length))}`
    : "";

  const described = (label: string, text?: string): LocalizedSuggestionSummary => ({
    label: text ? `${label}:` : label,
    detail: `${text ?? ""}${formatSuffix}` || undefined,
    fullText: `${label}${text ? `: ${text}` : ""}${formatSuffix}`,
  });

  const replacement = /^Replace: ("(?:[^"\\]|\\.)*") -> ("(?:[^"\\]|\\.)*")$/.exec(mainPart);
  if (replacement) {
    return {
      label: "교체:",
      deleted: replacement[1],
      inserted: replacement[2],
      detail: formatSuffix || undefined,
      fullText: `교체: ${replacement[1]} → ${replacement[2]}${formatSuffix}`,
    };
  }
  if (kind === "insert" && mainPart.startsWith("Add: ")) {
    const inserted = mainPart.slice(5);
    return {
      label: "추가:",
      inserted,
      detail: formatSuffix || undefined,
      fullText: `추가: ${inserted}${formatSuffix}`,
    };
  }
  if (kind === "delete" && mainPart.startsWith("Delete: ")) {
    const deleted = mainPart.slice(8);
    return {
      label: "삭제:",
      deleted,
      detail: formatSuffix || undefined,
      fullText: `삭제: ${deleted}${formatSuffix}`,
    };
  }
  if (mainPart === "Split paragraph") {
    const label = "문단 나누기";
    return { label, detail: formatSuffix || undefined, fullText: `${label}${formatSuffix}` };
  }
  if (mainPart === "Join blocks") {
    const label = "블록 합치기";
    return { label, detail: formatSuffix || undefined, fullText: `${label}${formatSuffix}` };
  }
  if (mainPart === "Change block formatting") {
    const label = "블록 서식 변경";
    return { label, detail: formatSuffix || undefined, fullText: `${label}${formatSuffix}` };
  }
  if (mainPart === "Insert block") {
    const label = "블록 삽입";
    return { label, detail: formatSuffix || undefined, fullText: `${label}${formatSuffix}` };
  }
  if (mainPart === "Delete block") {
    const label = "블록 삭제";
    return { label, detail: formatSuffix || undefined, fullText: `${label}${formatSuffix}` };
  }
  if (mainPart === "Format text") {
    const label = "텍스트 서식 변경";
    return { label, detail: formatSuffix || undefined, fullText: `${label}${formatSuffix}` };
  }

  const listMove = /^(Indent|Outdent|Remove) (?:list item|(\d+) list items)(?: from the list)?(?:: (".*"))?$/s.exec(mainPart);
  if (listMove) {
    const count = listMove[2] ? ` ${listMove[2]}개` : "";
    const label = listMove[1] === "Remove" ? `목록에서${count || " 항목"} 빼기`
      : `목록 항목${count} ${listMove[1] === "Indent" ? "들여쓰기" : "내어쓰기"}`;
    return described(label, listMove[3]);
  }
  const codeMove = /^(Indent|Outdent) (\d+) code lines?$/.exec(mainPart);
  if (codeMove) return described(`코드 ${codeMove[2]}줄 ${codeMove[1] === "Indent" ? "들여쓰기" : "내어쓰기"}`);
  const taskState = /^(Check|Uncheck) task(?:: (".*"))?$/s.exec(mainPart);
  if (taskState) return described(taskState[1] === "Check" ? "할 일 완료로 표시" : "할 일 미완료로 표시", taskState[2]);

  const blockCountOp = /^(Insert|Delete|Replace) (\d+) blocks$/.exec(mainPart);
  if (blockCountOp) {
    const verb = ({ Insert: "삽입", Delete: "삭제", Replace: "교체" } as Record<string, string>)[blockCountOp[1]!]!;
    const label = `블록 ${blockCountOp[2]}개 ${verb}`;
    return { label, detail: formatSuffix || undefined, fullText: `${label}${formatSuffix}` };
  }

  const blockAttrFormat = /^Format: (.+) \(was (.+)\)$/.exec(mainPart);
  if (blockAttrFormat) {
    const next = blockAttrFormat[1]!.split(", ").map(localizeBlockFormatToken).join(", ");
    const prev = blockAttrFormat[2]!.split(", ").map(localizeBlockFormatToken).join(", ");
    const detail = `${next} (기존: ${prev})${formatSuffix}`;
    return { label: "서식:", detail, fullText: `서식: ${detail}` };
  }

  if (mainPart.startsWith("Format: ")) {
    const detail = localizeFormatChanges(mainPart.slice("Format: ".length));
    return { label: "서식:", detail, fullText: `서식: ${detail}` };
  }

  const [label, ...rest] = mainPart.split(": ");
  if (!rest.length) {
    return { label: mainPart, detail: formatSuffix || undefined, fullText: `${mainPart}${formatSuffix}` };
  }
  const detail = `${rest.join(": ")}${formatSuffix}`;
  return { label: `${label}:`, detail, fullText: `${label}: ${detail}` };
}

const KO_BUILTIN_TEMPLATES: Readonly<Record<string, { name: string; description: string; bodyMd?: string }>> = {
  "builtin:blank": {
    name: "빈 문서",
    description: "빈 페이지에서 바로 시작합니다.",
  },
  "builtin:rfc": {
    name: "RFC / 기술 명세서",
    description: "배경, 아키텍처 다이어그램, 롤아웃 계획이 포함된 체계적인 기술 제안서입니다.",
    bodyMd: [
      "# RFC: 제안 제목",
      "",
      "## 배경",
      "",
      "해결하려는 문제와 영향을 받는 대상, 변경이 필요한 근거를 설명하세요.",
      "",
      "## 제안 내용",
      "",
      "### 아키텍처",
      "",
      "```mermaid",
      "flowchart LR",
      "    Client[클라이언트] --> API",
      "    API --> Queue[작업 큐]",
      "    Queue --> Worker[워커]",
      "```",
      "",
      "### 인터페이스",
      "",
      "```typescript",
      "type JobReceipt = { id: string; acceptedAt: string };",
      "```",
      "",
      "### 트레이드오프",
      "",
      "| 대안 | 장점 | 단점 |",
      "| --- | --- | --- |",
      "| 비동기 큐 처리 | 트래픽 급증 흡수 | 완료 지연 발생 |",
      "| 동기 인라인 처리 | 즉시 결과 반환 | 요청 스레드 점유 |",
      "",
      "## 롤아웃 계획",
      "",
      "- [ ] 성공 지표에 합의합니다.",
      "- [ ] 한 팀을 대상으로 시범 적용합니다.",
      "- [ ] 확대 적용 전 결과를 검토합니다.",
    ].join("\n"),
  },
  "builtin:adr": {
    name: "아키텍처 결정 기록 (ADR)",
    description: "배경, 결정 사항, 상태 및 영향을 문서화합니다.",
    bodyMd: [
      "# 아키텍처 결정 기록",
      "",
      "| 상태 | 결정 책임자 | 날짜 |",
      "| --- | --- | --- |",
      "| 제안됨 | | |",
      "",
      "## 배경",
      "",
      "제약 조건과 결정이 필요한 핵심 문제를 설명하세요.",
      "",
      "## 결정 사항",
      "",
      "선택한 접근 방식과 함께 검토한 대안들을 기록하세요.",
      "",
      "## 결과 및 영향",
      "",
      "기대 효과, 비용, 그리고 재검토가 필요한 조건을 정리하세요.",
    ].join("\n"),
  },
  "builtin:meeting-notes": {
    name: "회의록",
    description: "참석자, 안건, 결정 사항 및 후속 조치를 기록합니다.",
    bodyMd: [
      "# 회의록",
      "",
      "## 참석자",
      "",
      "| 이름 | 역할 |",
      "| --- | --- |",
      "| | |",
      "",
      "## 안건",
      "",
      "1. 미결 사항을 검토합니다.",
      "2. 다음 진행 단계를 결정합니다.",
      "",
      "## 결정 사항",
      "",
      "각 결정 내용과 그 배경을 기록하세요.",
      "",
      "## 후속 조치",
      "",
      "- [ ] 각 작업의 담당자와 기한을 지정하세요.",
    ].join("\n"),
  },
  "builtin:postmortem": {
    name: "장애 회고 (포스트모템)",
    description: "비난 없는 장애 요약, 타임라인 표, 근본 원인 및 후속 조치를 정리합니다.",
    bodyMd: [
      "# 장애 회고 (포스트모템)",
      "",
      "## 요약",
      "",
      "사용자 영향, 지속 시간, 복구 과정을 요약하세요.",
      "",
      "## 타임라인",
      "",
      "| 시각 (KST) | 관측 또는 조치 내용 |",
      "| --- | --- |",
      "| | 최초 이상 징후 감지 |",
      "| | 서비스 영향 해소 |",
      "",
      "## 근본 원인",
      "",
      "장애가 발생하게 된 시스템 조건과 원인을 객관적으로 기술하세요.",
      "",
      "## 재발 방지 조치",
      "",
      "- [ ] 각 예방 조치에 담당자를 지정하세요.",
      "- [ ] 모의 훈련으로 감지와 복구 절차를 검증하세요.",
    ].join("\n"),
  },
};

export function localizeBuiltinTemplate<T extends { id: string; builtin: boolean; name: string; description: string; bodyMd?: string }>(
  item: T,
): T {
  if (locale.value !== "ko" || !item.builtin) return item;
  const localized = KO_BUILTIN_TEMPLATES[item.id];
  if (!localized) return item;
  return {
    ...item,
    name: localized.name,
    description: localized.description,
    ...(localized.bodyMd !== undefined ? { bodyMd: localized.bodyMd } : {}),
  };
}

const KO_SYSTEM_NAMES: Readonly<Record<string, string>> = {
  "Instance Admin": "인스턴스 관리자",
  "Workspace Owner": "워크스페이스 소유자",
};

export function localizeSystemName(name: string): string {
  if (locale.value !== "ko") return name;
  return KO_SYSTEM_NAMES[name] ?? name;
}

/** The stored name of a built-in account whose name on the screen contains the typed text. */
export function storedSystemName(typed: string): string | undefined {
  const needle = typed.normalize("NFC").trim();
  if (locale.value !== "ko" || !needle) return undefined;
  return Object.keys(KO_SYSTEM_NAMES).find((name) => KO_SYSTEM_NAMES[name]!.includes(needle));
}

const KO_AUDIT_ACTIONS: Readonly<Record<string, string>> = {
  "approval.requested": "검토 요청",
  "approval.submitted": "검토 결정",
  "comment.create": "댓글 작성",
  "comment.reply": "댓글 답글",
  "comment.edit": "댓글 수정",
  "comment.delete": "댓글 삭제",
  "comment.resolve": "댓글 해결",
  "comment.reopen": "댓글 다시 열기",
  "comment.reanchor": "댓글 위치 재지정",
  "export.all": "전체 문서 내보내기",
  "review.approved": "검토 승인",
  "review.requested": "검토 요청",
  "sync.auth_violation": "권한 없는 동기화 차단",
  "version.restored": "버전 복원",
  "acl.member_removed": "문서 구성원 제거",
  "acl.member_role_updated": "문서 구성원 권한 변경",
  "acl.member_upsert": "문서 구성원 추가/수정",
  "admin.sessions.revoke": "사용자 세션 만료",
  "admin.user.update": "관리자 사용자 정보 변경",
  "attachment.uploaded": "첨부 파일 업로드",
  "auth.login": "로그인",
  "auth.login_failed": "로그인 실패",
  "auth.logout": "로그아웃",
  "auth.oidc_login": "OIDC 로그인",
  "auth.demo_signin": "데모 입장",
  "doc.create": "문서 생성",
  "doc.update": "문서 수정",
  "doc.updated": "문서 수정",
  "doc.trash": "문서 휴지통 이동",
  "doc.trashed": "문서 휴지통 이동",
  "doc.restore": "문서 복원",
  "doc.delete": "문서 삭제",
  "doc.import": "마크다운 가져오기",
  "doc.imported_markdown": "마크다운 가져오기",
  "doc.export": "문서 내보내기",
  "doc.exported": "문서 내보내기",
  "doc.team.add": "팀 문서 권한 추가",
  "doc.team.update": "팀 문서 권한 변경",
  "doc.team.remove": "팀 문서 권한 제거",
  "member.add": "구성원 추가",
  "member.update": "구성원 권한 변경",
  "member.remove": "구성원 제거",
  "share_link.create": "공유 링크 생성",
  "share_link.redeem": "공유 링크 사용",
  "share_link.revoke": "공유 링크 폐기",
  "share_link.unlock": "공유 링크 잠금 해제",
  "share_link.unlock_failed": "공유 링크 비밀번호 실패",
  "team.create": "팀 생성",
  "team.update": "팀 수정",
  "team.delete": "팀 삭제",
  "team.member.add": "팀 구성원 추가",
  "team.member.remove": "팀 구성원 제거",
  "team.member_add": "팀 구성원 추가",
  "team.member_remove": "팀 구성원 제거",
  "team.grant_upsert": "팀 문서 권한 설정",
  "team.grant_remove": "팀 문서 권한 해제",
  "token.create": "API 토큰 생성",
  "token.created": "API 토큰 생성",
  "token.revoke": "API 토큰 폐기",
  "token.revoked": "API 토큰 폐기",
  "webhook.create": "웹훅 생성",
  "webhook.created": "웹훅 생성",
  "webhook.update": "웹훅 수정",
  "webhook.updated": "웹훅 수정",
  "webhook.delete": "웹훅 삭제",
  "webhook.deleted": "웹훅 삭제",
  "webhook.test": "웹훅 테스트",
  "webhook.tested": "웹훅 테스트",
  "approval.request": "검토 요청",
  "approval.decide": "검토 결정",
  "version.create": "버전 저장",
  "version.restore": "버전 복원",
  "template.create": "템플릿 저장",
  "template.created": "템플릿 저장",
  "template.updated": "템플릿 수정",
  "template.delete": "템플릿 삭제",
  "template.deleted": "템플릿 삭제",
  "folder.create": "폴더 생성",
  "folder.created": "폴더 생성",
  "folder.update": "폴더 수정",
  "folder.updated": "폴더 수정",
  "folder.delete": "폴더 삭제",
  "folder.deleted": "폴더 삭제",
  "user.set_admin": "관리자 권한 변경",
  "user.revoke_sessions": "사용자 세션 만료",
};

export function localizeAuditAction(action: string): string {
  if (locale.value !== "ko") return action;
  return KO_AUDIT_ACTIONS[action] ?? action;
}
