/** Extract the numeric status id from a post or Article permalink, or null. */
export function extractStatusId(href: string): string | null {
  const m = href.match(/\/(?:status|article)\/(\d+)/);
  return m ? m[1] : null;
}

/** Postkeep only acts on an individual post or Article page, never on a timeline. */
export function isDetailPath(pathname: string): boolean {
  return /^\/(?:i\/web|[^/]+)\/(?:status|article)\/\d+(?:\/|$)/.test(pathname);
}

/** Photo/video viewers keep the previous page (often a timeline) mounted behind a dialog. */
export function isMediaViewerPath(pathname: string): boolean {
  return /\/status\/\d+\/(?:photo|video)\/\d+/.test(pathname);
}
