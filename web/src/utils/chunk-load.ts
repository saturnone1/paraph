import { defineAsyncComponent, shallowRef, type AsyncComponentLoader, type Component, type Ref } from "vue";
import { t } from "../i18n";

export const chunkLoadFailure = shallowRef<{ message: string; href: string } | null>(null);

export function reportChunkLoadFailure(message: string, href = window.location.href) {
  chunkLoadFailure.value = { message, href };
}

export function defineLazyTool<T extends Component>(
  loader: AsyncComponentLoader<T>,
  options: { name: string | (() => string); open: Ref<boolean>; onFailure?: (wasOpen: boolean) => void },
): T {
  return defineAsyncComponent({
    loader,
    errorComponent: () => null,
    onError(_error, _retry, fail) {
      const wasOpen = options.open.value;
      options.open.value = false;
      options.onFailure?.(wasOpen);
      const label = typeof options.name === "function" ? options.name() : options.name;
      if (wasOpen) reportChunkLoadFailure(t("app.toolLoadError", { name: label }));
      fail();
    },
  });
}
