export interface Inline {
  content: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  underline?: boolean;
  code?: boolean;
  link?: string;
}

export interface MediaRef {
  remoteUrl: string;        // original pbs.twimg.com URL
  localPath?: string;       // zip-relative path, filled while bundling
  videoUrl?: string;        // playable .mp4 for animated_gif/video (remoteUrl is the static poster)
  videoVariants?: string[]; // every .mp4 of that video, best quality first
  localVideoPath?: string;  // zip-relative path of the video, filled while bundling
  mime?: string;
  width?: number;
  height?: number;
  alt?: string;
}

export type Block =
  | { type: 'paragraph'; runs: Inline[] }
  | { type: 'heading'; level: 1 | 2 | 3; runs: Inline[] }
  | { type: 'quote'; runs: Inline[] }
  | { type: 'list_item'; ordered: boolean; depth: 0 | 1; runs: Inline[] }
  | { type: 'code'; text: string }
  | { type: 'image'; media: MediaRef }
  | { type: 'divider' }
  /** Another post: quoted or embedded, or the one this post answers (`relation: 'reply'`). */
  | { type: 'tweet_ref'; relation?: 'reply'; handle: string; url: string; title?: string; text?: string; media?: MediaRef[] }
  | { type: 'card'; title?: string; description?: string; url: string }
  | { type: 'poll'; choices: { label: string; count?: number }[] }
  /** Raw Markdown the author embedded in an Article (tables and similar). */
  | { type: 'markdown'; text: string }
  /** Something we recognised but cannot export. Rendered as a visible pointer to the original. */
  | { type: 'unsupported'; label: string };

export interface DocMeta {
  id: string;
  url: string;
  author: { name: string; handle: string; avatarUrl?: string };
  createdAt: string;        // ISO-8601
  stats?: {
    likes?: number; retweets?: number; replies?: number;
    quotes?: number; bookmarks?: number; views?: number;
  };
}

export interface Document {
  kind: 'tweet' | 'article' | 'thread';
  meta: DocMeta;
  title?: string;
  coverImage?: MediaRef;
  blocks: Block[];
  /** For a thread: how many posts it holds. X may have had more that were not loaded. */
  posts?: number;
  /** The source was cut off (for example a "Show more" post read from the page). */
  truncated?: boolean;
}

/** Every image the document needs, in reading order: cover, body, then quoted-post images. */
export function collectMedia(doc: Document): MediaRef[] {
  const refs: MediaRef[] = [];
  if (doc.coverImage) refs.push(doc.coverImage);
  for (const block of doc.blocks) {
    if (block.type === 'image') refs.push(block.media);
    else if (block.type === 'tweet_ref' && block.media) refs.push(...block.media);
  }
  return refs.filter((ref) => !!ref.remoteUrl);
}

/** What a document holds besides its text. A video is an image with a playable file or a "video" marker after it. */
export function countContents(doc: Document): { images: number; videos: number; posts: number } {
  let images = doc.coverImage ? 1 : 0;
  let videos = 0;
  doc.blocks.forEach((block, i) => {
    if (block.type !== 'image') return;
    const next = doc.blocks[i + 1];
    if (block.media.videoUrl || (next?.type === 'unsupported' && next.label === 'video')) videos += 1;
    else images += 1;
  });
  return { images, videos, posts: doc.blocks.filter((block) => block.type === 'tweet_ref' && block.relation !== 'reply').length };
}

export const plainText = (runs: Inline[]): string => runs.map((run) => run.content).join('');

/** 1-based numbers for ordered list items, restarting whenever a new list begins. Keyed by block index. */
export function numberListItems(blocks: Block[]): Map<number, number> {
  const numbers = new Map<number, number>();
  const counters = [0, 0];
  blocks.forEach((block, index) => {
    if (block.type !== 'list_item') { counters[0] = 0; counters[1] = 0; return; }
    if (block.depth === 0) counters[1] = 0;
    if (block.ordered) numbers.set(index, (counters[block.depth] += 1));
    else counters[block.depth] = 0;
  });
  return numbers;
}
