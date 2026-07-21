/** Extract the numeric status id from a tweet permalink href, or null. */
export function extractStatusId(href: string): string | null {
  const m = href.match(/\/status\/(\d+)/);
  return m ? m[1] : null;
}
