import { onBeforeUnmount, onMounted, watch } from "vue";
import { DRAFT_COMMENT_ID, useCommentsStore } from "../stores/comments";
import { useSuggestionsStore } from "../stores/suggestions";

const AREAS = ".margin-rail, .mob-sheet, .resolved-drawer, .review-strip, .suggestion-toast";

interface FocusPlace {
  element: HTMLElement;
  /** The card that held the focus, and the others of its kind, nearest first. */
  card?: string;
  others: string[];
  inDrawer: boolean;
}

function cardFor(id: string | null | undefined) {
  return id ? document.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(id)}"]`) : null;
}

/** The cards after this one from top to bottom, then those before it from bottom to top. */
function otherCards(card: HTMLElement): string[] {
  const kind = card.matches(".suggestion-card") ? ".suggestion-card" : ".comment-card";
  const area = card.closest(AREAS);
  const cards = [...area?.querySelectorAll<HTMLElement>(kind) ?? []]
    .map((element) => ({ element, top: element.getBoundingClientRect().top }))
    .sort((a, b) => a.top - b.top)
    .map(({ element }) => element);
  const index = cards.indexOf(card);
  return [...cards.slice(index + 1), ...cards.slice(0, index).reverse()]
    .flatMap(({ dataset }) => dataset.cardId && dataset.cardId !== DRAFT_COMMENT_ID ? [dataset.cardId] : []);
}

/**
 * Reviewing removes the control that was used: the card closes, or the form goes away.
 * Moves the focus to the next card, or back to the document, so that the keyboard keeps its place.
 */
export function useReviewFocus(focusDocument: () => void) {
  const suggestions = useSuggestionsStore();
  const comments = useCommentsStore();
  let last: FocusPlace | null = null;
  let observer: MutationObserver | undefined;
  let pendingFrame: number | null = null;

  function clearPending() {
    if (pendingFrame !== null) {
      cancelAnimationFrame(pendingFrame);
      pendingFrame = null;
    }
  }

  function remember(event: FocusEvent) {
    clearPending();
    const element = event.target;
    if (!(element instanceof HTMLElement) || !element.closest(AREAS)) {
      last = null;
      return;
    }
    const card = element.closest<HTMLElement>("[data-card-id]");
    last = {
      element,
      card: card?.dataset.cardId,
      others: card ? otherCards(card) : [],
      inDrawer: !!element.closest(".resolved-drawer"),
    };
  }

  /** Clicking an empty place takes the focus away on purpose. */
  function forget(event: PointerEvent) {
    if (last && event.target instanceof Node && !last.element.contains(event.target)) {
      clearPending();
      last = null;
    }
  }

  function restore(allowWait = true) {
    // While a decision is on its way, the buttons are hidden and the outcome is not known.
    if (!last || last.element.isConnected || suggestions.deciding) return;
    const active = document.activeElement;
    if (active && active !== document.body) {
      clearPending();
      last = null;
      return;
    }
    const { card, others, inDrawer } = last;
    const targetId = card === DRAFT_COMMENT_ID ? comments.activeId : card;
    const targetCard = cardFor(targetId);
    // A newly posted comment card mounts after comment highlight ranges refresh in a microtask.
    if (allowWait && card === DRAFT_COMMENT_ID && targetId && targetId !== DRAFT_COMMENT_ID &&
        !targetCard && comments.threads.has(targetId)) {
      if (pendingFrame === null) {
        pendingFrame = requestAnimationFrame(() => {
          pendingFrame = null;
          restore(false);
        });
      }
      return;
    }
    clearPending();
    last = null;
    const target = targetCard
      ?? others.map(cardFor).find((element) => element !== null)
      ?? (inDrawer ? document.querySelector<HTMLElement>(".resolved-drawer button, [data-testid='open-comment-history']") : null)
      ?? (card && suggestions.openSuggestions.length ? document.querySelector<HTMLElement>(".review-strip button") : null);
    if (target) target.focus();
    if (document.activeElement === document.body) focusDocument();
  }

  watch(() => suggestions.deciding, () => restore(), { flush: "post" });
  onMounted(() => {
    observer = new MutationObserver(() => restore());
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("focusin", remember);
    document.addEventListener("pointerdown", forget, true);
  });
  onBeforeUnmount(() => {
    clearPending();
    observer?.disconnect();
    document.removeEventListener("focusin", remember);
    document.removeEventListener("pointerdown", forget, true);
  });
}
