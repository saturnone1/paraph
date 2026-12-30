import { ref, type Ref } from "vue";

/** A Korean syllable stays unfinished until the next key, so a paused one is ended after this time. */
const PAUSED_SYLLABLE_MS = 1500;

export interface TypeAhead {
  text: Ref<string>;
  listeners: {
    input: (event: Event) => void;
    compositionstart: () => void;
    compositionend: (event: Event) => void;
  };
  /** Whether focus can leave the field now. Leaving in the middle of a syllable would split it. */
  settled: (field: HTMLElement | undefined) => boolean;
  reset: () => void;
}

/** Holds what the user types into a field that stands in for one that is still loading. */
export function createTypeAhead(): TypeAhead {
  const text = ref("");
  let composing = false;
  let lastInput = 0;
  function read(event: Event) {
    lastInput = performance.now();
    text.value = (event.target as HTMLInputElement | HTMLTextAreaElement).value;
  }
  return {
    text,
    listeners: {
      input: read,
      compositionstart() {
        composing = true;
        lastInput = performance.now();
      },
      compositionend(event) {
        composing = false;
        read(event);
      },
    },
    settled(field) {
      if (composing && field?.isConnected && document.activeElement === field) {
        if (performance.now() - lastInput < PAUSED_SYLLABLE_MS) return false;
        field.blur(); // Commits the syllable and fires compositionend.
      }
      return true;
    },
    reset() {
      text.value = "";
      composing = false;
    },
  };
}
