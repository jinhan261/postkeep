import type { Document, Block, Inline } from '../model';
import { docTitle } from '../naming';

/** Schema used to auto-create the "XStash Archive" database. */
export const DB_SCHEMA: Record<string, any> = {
  Title: { title: {} },
  Author: { rich_text: {} },
  Handle: { rich_text: {} },
  Type: { select: { options: [{ name: 'tweet' }, { name: 'article' }] } },
  Date: { date: {} },
  Likes: { number: {} },
  Retweets: { number: {} },
  Replies: { number: {} },
  Views: { number: {} },
  URL: { url: {} },
};

function chunkString(s: string, n: number): string[] {
  if (s.length <= n) return [s];
  const out: string[] = [];
  for (let i = 0; i < s.length; i += n) out.push(s.slice(i, i + n));
  return out;
}

function richText(runs: Inline[]): any[] {
  const out: any[] = [];
  for (const r of runs) {
    if (!r.content) continue;
    for (const piece of chunkString(r.content, 2000)) {
      out.push({
        type: 'text',
        text: { content: piece, link: r.link ? { url: r.link } : null },
        annotations: { bold: !!r.bold, italic: !!r.italic, strikethrough: !!r.strike, code: !!r.code },
      });
    }
  }
  return out;
}

/** Notion rejects an external image with an empty url (400), so skip those. */
function imageBlock(url: string): any | null {
  return url ? { type: 'image', image: { type: 'external', external: { url } } } : null;
}

function listItemBlock(b: Extract<Block, { type: 'list_item' }>): any {
  const key = b.ordered ? 'numbered_list_item' : 'bulleted_list_item';
  return { type: key, [key]: { rich_text: richText(b.runs) } };
}

/** Map one block (no nesting). Returns null for blocks that produce nothing. */
function blockFor(b: Block): any | null {
  switch (b.type) {
    case 'paragraph': {
      const rt = richText(b.runs);
      return rt.length ? { type: 'paragraph', paragraph: { rich_text: rt } } : null;
    }
    case 'heading': {
      const key = `heading_${b.level}`;
      return { type: key, [key]: { rich_text: richText(b.runs) } };
    }
    case 'quote': return { type: 'quote', quote: { rich_text: richText(b.runs) } };
    case 'list_item': return listItemBlock(b);
    case 'code': return { type: 'code', code: { rich_text: richText([{ content: b.text }]), language: 'plain text' } };
    case 'image':
      // video.twimg.com blocks hotlinking (Notion's player 403s on an external URL), so the
      // background must UPLOAD the mp4 to Notion. Emit a video block tagged with `_poster`;
      // runNotionExport swaps it to a file_upload ref (or falls back to the poster image).
      return b.media.videoUrl
        ? { type: 'video', video: { type: 'external', external: { url: b.media.videoUrl } }, _poster: b.media.remoteUrl }
        : imageBlock(b.media.remoteUrl);
    case 'divider': return { type: 'divider', divider: {} };
    case 'tweet_ref': {
      const rt: any[] = [{ type: 'text', text: { content: `引用 @${b.handle}`, link: { url: b.url } } }];
      if (b.text) rt.push({ type: 'text', text: { content: `: ${b.text}`, link: null } });
      return { type: 'paragraph', paragraph: { rich_text: rt } };
    }
    case 'card': {
      const caption: any[] = [];
      if (b.title) caption.push({ type: 'text', text: { content: b.title } });
      if (b.description) caption.push({ type: 'text', text: { content: (b.title ? ' — ' : '') + b.description } });
      return { type: 'bookmark', bookmark: { url: b.url, caption } };
    }
  }
}

function documentToBlocks(doc: Document): any[] {
  const out: any[] = [];
  let lastListItem: any = null;
  if (doc.coverImage) {
    const cover = imageBlock(doc.coverImage.remoteUrl);
    if (cover) out.push(cover);
  }
  for (const b of doc.blocks) {
    if (b.type === 'list_item' && b.depth === 1 && lastListItem) {
      const parent = lastListItem[lastListItem.type];
      (parent.children ??= []).push(listItemBlock(b));
      continue;
    }
    const nb = blockFor(b);
    if (!nb) continue;
    out.push(nb);
    lastListItem = b.type === 'list_item' ? nb : null;
  }
  return out;
}

function numProp(n: number | undefined): any {
  return { number: typeof n === 'number' ? n : null };
}

function documentToProperties(doc: Document): Record<string, any> {
  const s = doc.meta.stats ?? {};
  const title = docTitle(doc) || `${doc.kind}-${doc.meta.id}`;
  return {
    Title: { title: [{ type: 'text', text: { content: title.slice(0, 2000) } }] },
    Author: { rich_text: [{ type: 'text', text: { content: doc.meta.author.name ?? '' } }] },
    Handle: { rich_text: [{ type: 'text', text: { content: doc.meta.author.handle ? '@' + doc.meta.author.handle : '' } }] },
    Type: { select: { name: doc.kind } },
    Date: { date: { start: doc.meta.createdAt } },
    Likes: numProp(s.likes),
    Retweets: numProp(s.retweets),
    Replies: numProp(s.replies),
    Views: numProp(s.views),
    URL: { url: doc.meta.url },
  };
}

export function renderNotion(doc: Document): { properties: Record<string, any>; blocks: any[] } {
  return { properties: documentToProperties(doc), blocks: documentToBlocks(doc) };
}
