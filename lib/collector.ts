import { normalizeResult } from './parser/normalize';

// Caches raw X tweet/article "result" objects keyed by rest_id.
// Bounded: a long browsing session would otherwise keep every post it ever saw.
const MAX_CACHED = 400;
const byId = new Map<string, any>();
/** Each raw result in the shape the parsers read, translated once. */
const normalized = new WeakMap<object, any>();

const isId = (value: unknown): value is string => typeof value === 'string' && /^\d+$/.test(value);

/** A post that carries something to export. X also sends bare references (an id and an author) to posts it does not show. */
function isTweetResult(o: any): boolean {
  if (!isId(o?.rest_id)) return false;
  if (typeof o.__typename === 'string' ? !o.__typename.startsWith('Tweet') : o.legacy?.screen_name != null) return false;
  return o.legacy?.full_text != null || o.details?.full_text != null || !!o.media_entities2?.length
    || !!o.note_tweet?.note_tweet_results?.result?.text || !!o.article?.article_results?.result;
}

/** The new client sometimes puts the id only on the wrapper around a post. */
function passIdDown(wrapper: any): void {
  const result = wrapper?.result;
  const post = result?.__typename === 'TweetWithVisibilityResults' ? result.tweet : result?.__typename === 'Tweet' ? result : null;
  if (post && !post.rest_id && isId(wrapper.rest_id)) post.rest_id = wrapper.rest_id;
}

const ITEM_KEYS = ['id_str', 'media_id', 'media_url_https', 'key'];
const sameItems = (a: any[], b: any[]): boolean => a.length === b.length && a.every((item, i) => {
  const key = ITEM_KEYS.find((k) => item?.[k] != null && b[i]?.[k] != null);
  return !!key && item[key] === b[i][key];
});

/**
 * Join two captures of one post. Each response holds only the fields its part of the page shows:
 * one has the video files, another the Article body. Newer values win, but nothing already known is lost.
 */
function merge(older: any, newer: any): any {
  if (newer == null) return older;
  if (older == null || typeof older !== 'object' || typeof newer !== 'object') return newer;
  if (Array.isArray(older) && Array.isArray(newer)) {
    if (sameItems(older, newer)) return newer.map((item, i) => merge(older[i], item));
    return newer.length < older.length ? older : newer;
  }
  if (Array.isArray(older) || Array.isArray(newer)) return newer;
  const out = { ...older };
  for (const key of Object.keys(newer)) out[key] = merge(older[key], newer[key]);
  return out;
}

function remember(o: any): void {
  const merged = merge(byId.get(o.rest_id), o);
  byId.delete(o.rest_id); // re-insert so Map order tracks recency
  byId.set(o.rest_id, merged);
}

function walk(node: any, visit: (o: any) => void, seen = new Set<any>()): void {
  if (!node || typeof node !== 'object' || seen.has(node)) return;
  seen.add(node);
  passIdDown(node);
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

/** A captured post in the shape the parsers read, whichever X client asked for it. */
export function getTweetResult(id: string): any | undefined {
  const raw = byId.get(id);
  if (!raw) return undefined;
  if (!normalized.has(raw)) normalized.set(raw, normalizeResult(raw));
  return normalized.get(raw);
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
  const focal = getTweetResult(id);
  const author = focal && authorKey(focal);
  if (!author) return [id];

  const chain = [id];
  const seen = new Set(chain);
  for (let current = focal; ;) {
    const parent = parentId(current);
    const result = parent && !seen.has(parent) ? getTweetResult(parent) : undefined;
    if (!result || authorKey(result) !== author) break;
    chain.unshift(parent!);
    seen.add(parent!);
    current = result;
  }

  const firstReply = new Map<string, string>();
  for (const childId of byId.keys()) {
    const child = getTweetResult(childId);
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
