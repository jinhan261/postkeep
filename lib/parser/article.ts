import type { Document, MediaRef } from '../model';
import { findResult, parseAuthor, num, createdAtFrom } from './shared';
import { toOriginalImageUrl } from '../images';
import { contentStateToBlocks } from './draftjs';

/** Recursively find the first `article_results.result` (robust to visibility wrappers). */
function findArticleResult(node: any, seen = new Set<any>()): any | null {
  if (!node || typeof node !== 'object' || seen.has(node)) return null;
  seen.add(node);
  if (!Array.isArray(node) && node.article_results?.result) return node.article_results.result;
  const vals = Array.isArray(node) ? node : Object.values(node);
  for (const v of vals) { const r = findArticleResult(v, seen); if (r) return r; }
  return null;
}

/** True if this tweet result carries a long-form Article. */
export function isArticleResult(result: any): boolean {
  return !!findArticleResult(result);
}

function coverFrom(article: any): MediaRef | undefined {
  const info = article?.cover_media?.media_info;
  if (!info?.original_img_url) return undefined;
  return { remoteUrl: toOriginalImageUrl(info.original_img_url), width: info.original_img_width, height: info.original_img_height };
}

/** Parse a captured payload whose tweet `id` is an Article into a Document. */
export function parseArticlePayload(payload: any, id: string): Document | null {
  const r = findResult(payload, id) ?? payload?.data?.tweetResult?.result;
  if (!r) return null;
  const article = findArticleResult(r);
  if (!article) return null;
  const legacy = r.legacy ?? {};
  const author = parseAuthor(r);
  return {
    kind: 'article',
    meta: {
      id: r.rest_id,
      url: `https://x.com/${author.handle}/status/${r.rest_id}`,
      author,
      createdAt: createdAtFrom(r),
      stats: {
        likes: num(legacy.favorite_count),
        retweets: num(legacy.retweet_count),
        replies: num(legacy.reply_count),
        quotes: num(legacy.quote_count),
        bookmarks: num(legacy.bookmark_count) ?? 0,
        views: num(r.views?.count),
      },
    },
    title: article.title,
    coverImage: coverFrom(article),
    blocks: contentStateToBlocks(article.content_state ?? {}, article.media_entities ?? []),
  };
}
