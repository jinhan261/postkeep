// Shared helpers for the tweet & article parsers (extracted from tweet.ts).

export function unwrapResult(r: any): any | null {
  if (!r) return null;
  if (r.__typename === 'TweetWithVisibilityResults' && r.tweet) r = r.tweet;
  if (r.__typename === 'TweetTombstone' || r.__typename === 'TweetUnavailable' || r.tombstone) return null;
  return r;
}

export function findResult(payload: any, id: string): any | null {
  let found: any = null;
  const seen = new Set<any>();
  (function walk(n: any) {
    if (found || !n || typeof n !== 'object' || seen.has(n)) return;
    seen.add(n);
    if (n.rest_id === id && (n.legacy || n.note_tweet || n.article || n.__typename)) { found = n; return; }
    if (Array.isArray(n)) { n.forEach(walk); return; }
    for (const k of Object.keys(n)) walk(n[k]);
  })(payload);
  return found;
}

export function parseAuthor(r: any) {
  const u = r?.core?.user_results?.result ?? {};
  const core = u.core ?? {};
  const legacy = u.legacy ?? {};
  return {
    name: core.name ?? legacy.name ?? '',
    handle: core.screen_name ?? legacy.screen_name ?? '',
    avatarUrl: u.avatar?.image_url ?? legacy.profile_image_url_https,
  };
}

export function num(v: any): number | undefined {
  if (v == null) return undefined;
  const n = typeof v === 'string' ? parseInt(v, 10) : v;
  return Number.isFinite(n) ? n : undefined;
}

/** ISO createdAt from legacy.created_at, falling back to the Snowflake timestamp. */
export function createdAtFrom(r: any): string {
  return r?.legacy?.created_at
    ? new Date(r.legacy.created_at).toISOString()
    : new Date(Number((BigInt(r.rest_id) >> 22n) + 1288834974657n)).toISOString();
}
