import type { Block, Document } from '../model';

/** Join an author's posts into one document. Identity and stats come from the first post. */
export function mergeThread(posts: Document[]): Document | null {
  if (posts.length < 2) return posts[0] ?? null;
  const blocks = posts.flatMap((post, index): Block[] =>
    index ? [{ type: 'divider' }, ...post.blocks] : post.blocks);
  return {
    kind: 'thread',
    meta: posts[0].meta,
    blocks,
    posts: posts.length,
    ...(posts.some((post) => post.truncated) ? { truncated: true } : {}),
  };
}
