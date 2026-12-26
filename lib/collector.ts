// Caches raw X tweet/article "result" objects keyed by rest_id.
// Bounded: a long browsing session would otherwise keep every post it ever saw.
const MAX_CACHED = 400;
const byId = new Map<string, any>();

function isTweetResult(o: any): boolean {
  if (typeof o?.rest_id !== 'string' || !/^\d+$/.test(o.rest_id)) return false;
  if (typeof o.__typename === 'string') return o.__typename.startsWith('Tweet');
  if (o.legacy?.screen_name != null) return false;
  return o.legacy != null || o.note_tweet != null || o.article != null;
}

/** How much usable content a result carries; used so a later stub never replaces a full capture. */
function richness(o: any): number {
  return (o.core?.user_results?.result ? 1 : 0)
    + (o.legacy?.full_text != null ? 2 : 0)
    + (o.note_tweet?.note_tweet_results?.result?.text ? 2 : 0)
    + (o.article?.article_results?.result ? 1 : 0)
    + (o.article?.article_results?.result?.content_state ? 4 : 0);
}

function remember(o: any): void {
  const previous = byId.get(o.rest_id);
  const kept = previous && richness(previous) > richness(o) ? previous : o;
  byId.delete(o.rest_id); // re-insert so Map order tracks recency
  byId.set(o.rest_id, kept);
}

function walk(node: any, visit: (o: any) => void, seen = new Set<any>()): void {
  if (!node || typeof node !== 'object' || seen.has(node)) return;
  seen.add(node);
  if (isTweetResult(node)) visit(node);
  if (Array.isArray(node)) { for (const v of node) walk(v, visit, seen); return; }
  for (const k of Object.keys(node)) walk(node[k], visit, seen);
}

/**
 * Drop the oldest posts, but never what the open page is about: its thread, and the posts it
 * quotes or embeds. X sends those once, so scrolling through replies must not push them out.
 */
function trim(pagePostId?: string): void {
  if (byId.size <= MAX_CACHED) return;
  const thread = new Set(pagePostId && byId.has(pagePostId) ? getThreadIds(pagePostId) : []);
  const mentioned = [...thread].map((id) => JSON.stringify(byId.get(id))).join('\n');
  for (const id of byId.keys()) {
    if (byId.size <= MAX_CACHED) break;
    if (!thread.has(id) && !mentioned.includes(id)) byId.delete(id);
  }
}

/** Remember every post in a response. `pagePostId` is the post the page is about, if any. */
export function ingest(body: string, pagePostId?: string): void {
  let json: any;
  try { json = JSON.parse(body); } catch { return; }
  walk(json, remember);
  trim(pagePostId);
}

export function getTweetResult(id: string): any | undefined {
  return byId.get(id);
}

const authorKey = (r: any): string => String(
  r?.legacy?.user_id_str ?? r?.core?.user_results?.result?.rest_id
  ?? r?.core?.user_results?.result?.core?.screen_name ?? r?.core?.user_results?.result?.legacy?.screen_name ?? '',
);
const parentId = (r: any): string | undefined => r?.legacy?.in_reply_to_status_id_str;

/**
 * Ids of the author's own reply chain around `id`, oldest first, built only from posts X has
 * already loaded on the page. Returns just `[id]` when there is no thread.
 */
export function getThreadIds(id: string): string[] {
  const focal = byId.get(id);
  const author = focal && authorKey(focal);
  if (!author) return [id];

  const chain = [id];
  const seen = new Set(chain);
  for (let current = focal; ;) {
    const parent = parentId(current);
    const result = parent && !seen.has(parent) ? byId.get(parent) : undefined;
    if (!result || authorKey(result) !== author) break;
    chain.unshift(parent!);
    seen.add(parent!);
    current = result;
  }

  const firstReply = new Map<string, string>();
  for (const [childId, child] of byId) {
    const parent = parentId(child);
    if (!parent || authorKey(child) !== author) continue;
    const known = firstReply.get(parent);
    if (!known || BigInt(childId) < BigInt(known)) firstReply.set(parent, childId);
  }
  for (let next = firstReply.get(id); next && !seen.has(next); next = firstReply.get(next)) {
    chain.push(next);
    seen.add(next);
  }
  return chain;
}

/** Forget everything, for example when the user withdraws consent. */
export function clearCollected(): void { byId.clear(); }
