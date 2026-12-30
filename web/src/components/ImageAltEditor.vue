<script setup lang="ts">
import type { Editor } from "@tiptap/core";
import { NodeSelection } from "prosemirror-state";
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { t } from "../i18n";

const props = defineProps<{ editor: Editor; canvas: HTMLElement; enabled: boolean }>();
const image = ref<{ src: string; alt: string }>();
const draft = ref("");
const field = ref<HTMLInputElement>();
const position = ref({ left: 0, top: 0 });
let resize: ResizeObserver | undefined;

function selectedImage() {
  const { selection } = props.editor.state;
  return props.enabled && props.editor.isEditable && selection instanceof NodeSelection &&
    selection.node.type.name === "image" ? selection : undefined;
}

function place() {
  const selection = selectedImage();
  const element = selection && props.editor.view.nodeDOM(selection.from);
  if (!(element instanceof HTMLElement)) return;
  const bounds = element.getBoundingClientRect();
  const canvas = props.canvas.getBoundingClientRect();
  const width = Math.min(360, canvas.width);
  position.value = {
    left: Math.max(0, Math.min(bounds.left - canvas.left, canvas.width - width)),
    top: bounds.bottom - canvas.top + 6,
  };
}

function update() {
  const selection = selectedImage();
  if (!selection) {
    image.value = undefined;
    resize?.disconnect();
    return;
  }
  const { src, alt } = selection.node.attrs;
  const next = { src: String(src), alt: typeof alt === "string" ? alt : "" };
  // Another person's edit elsewhere must not discard a description that is still being typed.
  if (image.value?.src !== next.src || image.value.alt !== next.alt) {
    image.value = next;
    draft.value = next.alt;
  }
  void nextTick(() => {
    const element = image.value && props.editor.view.nodeDOM(props.editor.state.selection.from);
    resize?.disconnect();
    if (element instanceof HTMLElement) resize?.observe(element);
    place();
  });
}

function save() {
  const selection = selectedImage();
  const alt = draft.value.trim();
  if (!selection || alt === selection.node.attrs.alt) return;
  const { tr } = props.editor.state;
  tr.setNodeMarkup(selection.from, undefined, { ...selection.node.attrs, alt });
  props.editor.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, selection.from)));
}

function submit() {
  save();
  props.editor.view.focus();
}

function cancel() {
  draft.value = image.value?.alt ?? "";
  props.editor.view.focus();
}

function keydown(event: KeyboardEvent) {
  if (event.key !== "Enter" || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !field.value) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  field.value.focus();
  field.value.select();
}

let dom: HTMLElement | undefined;
onMounted(() => {
  resize = new ResizeObserver(place);
  dom = props.editor.view.dom;
  dom.addEventListener("keydown", keydown, true);
  window.addEventListener("resize", place);
  props.editor.on("transaction", update);
  update();
});
onBeforeUnmount(() => {
  resize?.disconnect();
  dom?.removeEventListener("keydown", keydown, true);
  window.removeEventListener("resize", place);
  props.editor.off("transaction", update);
});
watch(() => props.enabled, update, { flush: "post" });
</script>

<template>
  <p class="sr-only" role="status">{{ image ? t("editor.imageAltStatus") : "" }}</p>
  <form v-if="image" class="image-alt-form" data-testid="image-alt-form" :aria-label="t('editor.imageAlt')"
    :style="{ left: position.left + 'px', top: position.top + 'px' }" @click.stop @submit.prevent="submit">
    <label for="image-alt-field">{{ t("editor.imageAlt") }}</label>
    <div class="image-alt-row">
      <input id="image-alt-field" ref="field" v-model="draft" class="text-input" type="text" autocomplete="off"
        :placeholder="t('editor.imageAltPlaceholder')" aria-describedby="image-alt-help"
        @blur="save" @keydown.esc.stop.prevent="cancel" />
      <button type="submit" class="btn btn-primary">{{ t("common.save") }}</button>
    </div>
    <p id="image-alt-help">{{ t("editor.imageAltHelp") }}</p>
  </form>
</template>
