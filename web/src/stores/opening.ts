import { defineStore } from "pinia";
import { nextTick, ref, shallowRef } from "vue";
import { useRouter } from "vue-router";
import { t } from "../i18n";
import { createTypeAhead } from "../utils/type-ahead";

export type EditorFocus = true | "firstEmpty";

/**
 * The time between asking for a new document and its editor being ready. A text field takes the
 * focus at once, so nothing typed is lost or lands in the document that is still on screen.
 */
export const useOpeningStore = defineStore("opening", () => {
  const router = useRouter();
  const active = ref(false);
  const error = ref("");
  const slug = ref<string>();
  const field = shallowRef<HTMLTextAreaElement>();
  const typed = createTypeAhead();
  let create: () => Promise<string>;
  let focusEditor: EditorFocus = true;
  let returnFocus: Element | null = null;
  let arrived = false;
  let startPath = "";
  let attempt = 0; // Changes when the user gives up on an opening that is still under way.

  function close() {
    attempt += 1;
    const hadFocus = document.activeElement === field.value;
    active.value = false;
    error.value = "";
    slug.value = undefined;
    typed.reset();
    if (hadFocus && returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus();
    returnFocus = null;
  }

  /** Keeps the panel only when it holds text the user would otherwise lose. */
  function fail(message: string) {
    if (typed.text.value) error.value = message;
    else close();
  }

  async function run() {
    error.value = "";
    const current = ++attempt;
    startPath = router.currentRoute.value.path;
    try {
      const target = slug.value ?? await create();
      if (active.value && slug.value === undefined) slug.value = target; // Retry must not create another.
      if (current !== attempt) return;
      const failure = await router.push({ name: "document", params: { slug: target }, state: { focusEditor } });
      if (failure) fail(t("opening.notOpened"));
      else arrived = true;
    } catch (err) {
      if (current !== attempt) return;
      if (!typed.text.value) {
        close();
        throw err;
      }
      fail(err instanceof Error ? err.message : t("opening.notOpened"));
    }
  }

  /** Creates a document and goes to it. Rejects when that fails and there is no text to keep. */
  async function open(createDocument: () => Promise<string>, focus: EditorFocus = true) {
    if (active.value) {
      field.value?.focus();
      return;
    }
    create = createDocument;
    focusEditor = focus;
    returnFocus = document.activeElement;
    arrived = false;
    active.value = true;
    await nextTick();
    field.value?.focus({ preventScroll: true });
    await run();
  }

  /** The typed text, once the editor may take it. `undefined` means wait. */
  function take(): string | undefined {
    if (!typed.settled(field.value)) return undefined;
    const text = typed.text.value;
    returnFocus = null;
    close();
    return text;
  }

  router.afterEach((to, _from, failure) => {
    if (!active.value || failure || (slug.value && to.params.slug === slug.value)) return;
    // The user went somewhere else.
    if (arrived) close();
    else if (to.path !== startPath) { // The calendar updates its own address on the way.
      attempt += 1;
      fail(t("opening.notOpened"));
    }
  });

  return { active, error, slug, field, text: typed.text, listeners: typed.listeners, open, retry: run, fail, close, take };
});
