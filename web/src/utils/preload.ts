import { ensureParaphCoreWasm } from "../wasm/bridge";

function whenIdle(run: () => void) {
  if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 2000 });
  else setTimeout(run, 300);
}

/** Fetches the editor from a page that opens documents. The route reports a failure when it matters. */
export function preloadEditor() {
  whenIdle(() => {
    void import("../components/ParaphEditor.vue").catch(() => undefined);
    void ensureParaphCoreWasm().catch(() => undefined);
  });
}

export function preloadPalette() {
  whenIdle(() => { void import("../components/CommandPalette.vue").catch(() => undefined); });
}
