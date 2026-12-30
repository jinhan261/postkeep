import type { Document } from './model';
import { getThreadIds, getTweetResult } from './collector';
import { extractStatusId } from './ids';
import { parseArticlePayload, isArticleResult } from './parser/article';
import { parseDomFallback } from './parser/dom-fallback';
import { mergeThread } from './parser/thread';
import { parseTweetPayload, replyReference } from './parser/tweet';

function fromCapture(id: string): Document | null {
  const result = getTweetResult(id);
  if (!result) return null;
  const payload = { data: { tweetResult: { result } } };
  return isArticleResult(result)
    ? parseArticlePayload(payload, id, getTweetResult)
    : parseTweetPayload(payload, id);
}

/**
 * Resolve a Document for one post: prefer the captured response; fall back to the rendered page
 * when X served the post from its own cache and the capture is missing or a stub. A post without
 * any content was not read: return null, so that the user hears about it instead of getting an empty file.
 */
function resolvePost(id: string, article: HTMLElement | null): Document | null {
  const captured = fromCapture(id);
  const usable = !!captured?.meta.author.handle && captured.blocks.length > 0;
  if (usable && !captured!.truncated) return captured;
  const dom = article && parseDomFallback(article, id, extractStatusId(location.pathname) === id);
  if (dom?.blocks.length && !(usable && dom.truncated)) return dom;
  if (usable) return captured;
  // An Article preview has a title but no body: usable, but the reader must be told.
  const preview = captured?.meta.author.handle && captured.title ? captured : dom;
  return preview?.title ? { ...preview, truncated: true } : null;
}

/** How many posts of the author's own thread around `id` are available. 1 means no thread. */
export const threadLength = (id: string): number => getThreadIds(id).length;

/** Put the post being answered first. For a thread, that is whatever its first post answers. */
function withReplyContext(doc: Document | null): Document | null {
  const parent = doc && replyReference(getTweetResult(doc.meta.id), getTweetResult);
  return parent ? { ...doc, blocks: [parent, ...doc.blocks] } : doc;
}

export function resolveDocument(id: string, article: HTMLElement | null, wholeThread = false): Document | null {
  if (wholeThread) {
    const posts = getThreadIds(id)
      .map((postId) => (postId === id ? resolvePost(id, article) : fromCapture(postId)))
      .filter((post): post is Document => !!post);
    if (posts.length > 1) return withReplyContext(mergeThread(posts));
  }
  return withReplyContext(resolvePost(id, article));
}
