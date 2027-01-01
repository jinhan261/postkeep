import type { Block, Document } from '../model';

/** What an Article has besides its text. Only the first post's can stand at the head of the document. */
function opening({ title, coverImage }: Document): Block[] {
  const blocks: Block[] = [];
  if (title) blocks.push({ type: 'heading', level: 1, runs: [{ content: title }] });
  if (coverImage) blocks.push({ type: 'image', media: coverImage });
  return blocks;
}

/** Join an author's posts into one document. Identity, title, cover and stats come from the first post. */
export function mergeThread(posts: Document[]): Document | null {
  if (posts.length < 2) return posts[0] ?? null;
  const [first, ...rest] = posts;
  return {
    kind: 'thread',
    meta: first.meta,
    ...(first.title ? { title: first.title } : {}),
    ...(first.coverImage ? { coverImage: first.coverImage } : {}),
    blocks: [...first.blocks, ...rest.flatMap((post): Block[] => [{ type: 'divider' }, ...opening(post), ...post.blocks])],
    posts: posts.length,
    // An Article of which only the title was loaded is not complete either.
    ...(posts.some((post) => post.truncated || (post.title && !post.blocks.length)) ? { truncated: true } : {}),
  };
}
