// Shared helpers for the tweet & article parsers.

export function unwrapResult(r: any): any | null {
  if (!r) return null;
  if (r.__typename === 'TweetWithVisibilityResults' && r.tweet) r = r.tweet;
  if (r.__typename === 'TweetTombstone' || r.__typename === 'TweetUnavailable' || r.tombstone) return null;
  return r;
}

/**
 * The Article attached to this very post. Deliberately does not search nested results:
 * a post that merely quotes an Article is still an ordinary post.
 */
export function articleOf(result: any): any | null {
  return unwrapResult(result)?.article?.article_results?.result ?? null;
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

/** `x.com/i/status/<id>` resolves to the post even when the author is unknown. */
export function statusUrl(handle: string, id: string): string {
  return `https://x.com/${handle || 'i'}/status/${id}`;
}

export function num(v: any): number | undefined {
  if (v == null) return undefined;
  const n = typeof v === 'string' ? parseInt(v, 10) : v;
  return Number.isFinite(n) ? n : undefined;
}

/** Every .mp4 of a video, best quality first. The two APIs spell the bit rate differently. */
export function mp4Urls(variants: any[] | undefined): string[] {
  const rate = (v: any) => v.bitrate ?? v.bit_rate ?? 0;
  return (variants ?? [])
    .filter((v: any) => v?.url && /mp4/.test(v.content_type || v.url))
    .sort((a: any, b: any) => rate(b) - rate(a))
    .map((v: any) => v.url);
}

export function parseStats(r: any) {
  const legacy = r.legacy ?? {};
  return {
    likes: num(legacy.favorite_count),
    retweets: num(legacy.retweet_count),
    replies: num(legacy.reply_count),
    quotes: num(legacy.quote_count),
    bookmarks: num(legacy.bookmark_count) ?? 0,
    views: num(r.views?.count),
  };
}

/** ISO createdAt from legacy.created_at, falling back to the Snowflake timestamp. */
export function createdAtFrom(r: any): string {
  return r?.legacy?.created_at
    ? new Date(r.legacy.created_at).toISOString()
    : new Date(Number((BigInt(r.rest_id) >> 22n) + 1288834974657n)).toISOString();
}
