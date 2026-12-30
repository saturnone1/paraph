import type { DocListPage, DocRecord } from "../api/client";

export const CALENDAR_PAGE_SIZE = 100;
const CONCURRENCY = 4;

export interface CalendarLoad {
  docs: DocRecord[];
  /** Documents the server reports, which can exceed `docs` while a load is partial. */
  total: number;
  complete: boolean;
}

/**
 * Loads every document. A document's date can come from its title, slug, or excerpt, so the server
 * cannot select a month. An edit or deletion during the load shifts the offset pages and can hide a
 * document, so an inconsistent pass is repeated once before it is reported as incomplete.
 */
export async function loadCalendarDocs(
  fetchPage: (offset: number) => Promise<DocListPage>,
  options: { isCurrent: () => boolean; onProgress: (load: CalendarLoad) => void },
): Promise<CalendarLoad | null> {
  for (let pass = 0; ; pass += 1) {
    const first = await fetchPage(0);
    if (!options.isCurrent()) return null;
    const { total } = first;
    const found = new Map(first.items.map((doc) => [doc.id, doc]));
    let stable = true;
    let next = CALENDAR_PAGE_SIZE;
    while (next < total) {
      if (pass === 0) options.onProgress({ docs: [...found.values()], total, complete: false });
      const offsets: number[] = [];
      for (; next < total && offsets.length < CONCURRENCY; next += CALENDAR_PAGE_SIZE) offsets.push(next);
      const pages = await Promise.all(offsets.map(fetchPage));
      if (!options.isCurrent()) return null;
      for (const page of pages) {
        stable &&= page.total === total;
        for (const doc of page.items) found.set(doc.id, doc);
      }
    }
    const complete = stable && found.size >= total;
    if (complete || pass === 1) return { docs: [...found.values()], total, complete };
  }
}
