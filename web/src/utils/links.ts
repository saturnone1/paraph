/** Completes a typed address, or returns null when it cannot be a link. */
export function normalizeLinkHref(raw: string): string | null {
  const href = raw.trim();
  if (!href || /\s/.test(href)) return null;
  if (/^[/#]/.test(href)) return href;
  if (/^(localhost|[^\s/?#:@]+\.[^\s/?#:@]+):\d+(?:[/?#]|$)/i.test(href)) return `https://${href}`;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return href;
  if (/^[^\s/@]+@[^\s/@]+\.[^\s/@]+$/.test(href)) return `mailto:${href}`;
  if (/^(?:localhost|[^\s/?#:@.]+(?:\.[^\s/?#:@.]+)+)(?:[/?#]|$)/i.test(href)) return `https://${href}`;
  return null;
}
