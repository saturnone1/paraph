import { t } from "../i18n";

/** The server puts titles in place of readable document links. Others stay as addresses, which name nothing. */
export function excerptText(excerpt: string): string {
  return excerpt.replace(/\[\[[a-zA-Z0-9_-]{1,128}\]\]/g, () => `[${t("wiki.linkedDocument")}]`);
}
