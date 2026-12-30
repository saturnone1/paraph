import type { Fragment, Node } from "prosemirror-model";

function inlineText(node: Node): string {
  let text = "";
  node.forEach((child) => {
    text += child.type.name === "hardBreak" ? "\n" : child.isText ? child.text : child.textContent;
  });
  return text;
}

function blockText(node: Node): string {
  if (node.isTextblock) return inlineText(node);
  switch (node.type.name) {
    case "table":
      return childTexts(node.content).join("\n");
    case "tableRow":
      // One line for each row and one tab for each column, as spreadsheets expect.
      return childTexts(node.content).map((cell) => cell.replace(/\s*\n\s*/g, " ")).join("\t");
    case "bulletList": case "orderedList": case "taskList":
    case "listItem": case "taskItem": case "tableCell": case "tableHeader":
      return childTexts(node.content).join("\n");
    default:
      return clipboardText(node.content);
  }
}

function childTexts(content: Fragment): string[] {
  return Array.from({ length: content.childCount }, (_, index) => blockText(content.child(index)));
}

/** The plain text of copied content. Only separate blocks get a blank line between them. */
export function clipboardText(content: Fragment): string {
  if (content.firstChild?.isInline) {
    let text = "";
    content.forEach((node) => { text += node.type.name === "hardBreak" ? "\n" : node.textContent; });
    return text;
  }
  const first = content.firstChild?.type.name;
  const separator = first === "listItem" || first === "taskItem" || first === "tableRow" ? "\n" : "\n\n";
  return childTexts(content).join(separator);
}
