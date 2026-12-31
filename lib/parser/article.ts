import type { Document, MediaRef } from '../model';
import { articleOf, unwrapResult, findResult, parseAuthor, parseStats, createdAtFrom, statusUrl } from './shared';
import { toOriginalImageUrl } from '../images';
import { contentStateToBlocks } from './draftjs';

/** True if this tweet result itself carries a long-form Article (quoting one does not count). */
export function isArticleResult(result: any): boolean {
  return !!articleOf(result);
}

function coverFrom(article: any): MediaRef | undefined {
  const info = article?.cover_media?.media_info;
  if (!info?.original_img_url) return undefined;
  return { remoteUrl: toOriginalImageUrl(info.original_img_url), width: info.original_img_width, height: info.original_img_height };
}

/**
 * Parse a captured payload whose tweet `id` is an Article into a Document.
 * `lookup` supplies already-captured posts so embedded ones can include their text.
 */
export function parseArticlePayload(payload: any, id: string, lookup?: (id: string) => any): Document | null {
  const r = unwrapResult(findResult(payload, id) ?? payload?.data?.tweetResult?.result);
  const article = articleOf(r);
  if (!article) return null;
  const author = parseAuthor(r);
  return {
    kind: 'article',
    meta: { id: r.rest_id, url: statusUrl(author.handle, r.rest_id), author, createdAt: createdAtFrom(r), stats: parseStats(r) },
    title: article.title,
    coverImage: coverFrom(article),
    blocks: contentStateToBlocks(article.content_state ?? {}, article.media_entities ?? [], lookup),
  };
}
