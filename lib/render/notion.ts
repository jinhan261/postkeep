import type { Document, Block, Inline, MediaRef } from '../model';
import { docText, type Language } from '../i18n';
import { docLabel } from '../naming';
import { parseMarkdownTable } from './table';

/** Notion rejects a request whose rich_text or children array is longer than this. */
export const NOTION_ARRAY_LIMIT = 100;

/** Schema used to auto-create the "Postkeep Archive" database. */
export const DB_SCHEMA: Record<string, any> = {
  Title: { title: {} },
  Author: { rich_text: {} },
  Handle: { rich_text: {} },
  Type: { select: { options: [{ name: 'tweet' }, { name: 'article' }, { name: 'thread' }] } },
  Date: { date: {} },
  Likes: { number: {} },
  Retweets: { number: {} },
  Replies: { number: {} },
  Views: { number: {} },
  /** Threads only: how many posts were saved, so a fuller one is recognised later. */
  Posts: { number: {} },
  URL: { url: {} },
};

const TEXT_LIMIT = 2000;

/** At most `n` UTF-16 units, without cutting an emoji in half. */
function clip(s: string, n = TEXT_LIMIT): string {
  const cut = s.slice(0, n);
  return cut.length === n && /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}

function chunkString(s: string, n: number): string[] {
  if (s.length <= n) return [s];
  const out: string[] = [];
  for (let i = 0; i < s.length;) {
    const piece = clip(s.slice(i, i + n), n);
    out.push(piece);
    i += piece.length;
  }
  return out;
}

/** One malformed or oversized link would make Notion reject the whole page. */
function safeLink(link?: string): { url: string } | null {
  if (!link || link.length > 2000) return null;
  try { return /^https?:$/.test(new URL(link).protocol) ? { url: link } : null; } catch { return null; }
}

function richText(runs: Inline[]): any[] {
  const out: any[] = [];
  for (const r of runs) {
    if (!r.content) continue;
    for (const piece of chunkString(r.content, TEXT_LIMIT)) {
      out.push({
        type: 'text',
        text: { content: piece, link: safeLink(r.link) },
        annotations: { bold: !!r.bold, italic: !!r.italic, strikethrough: !!r.strike, underline: !!r.underline, code: !!r.code },
      });
    }
  }
  return out;
}

/** Build a text block, continuing in further blocks when it has too many styled pieces. */
function textBlocks(type: string, runs: Inline[], extra: Record<string, unknown> = {}): any[] {
  const pieces = richText(runs);
  const out: any[] = [];
  for (let i = 0; i === 0 || i < pieces.length; i += NOTION_ARRAY_LIMIT) {
    out.push({ type, [type]: { rich_text: pieces.slice(i, i + NOTION_ARRAY_LIMIT), ...extra } });
  }
  return out;
}

/**
 * Media starts as an external URL. The service worker uploads it to the workspace and swaps
 * the reference, so an archived page survives the original post being deleted. `_media` marks
 * blocks that still need this step and never reaches Notion.
 */
function mediaBlock(media: MediaRef): any[] {
  if (!media.remoteUrl) return [];
  return media.videoUrl
    ? [{ type: 'video', video: { type: 'external', external: { url: media.videoUrl } }, _media: media }]
    : [{ type: 'image', image: { type: 'external', external: { url: media.remoteUrl } }, _media: media }];
}

function tableBlock(rows: string[][]): any {
  return {
    type: 'table',
    table: {
      table_width: rows[0].length,
      has_column_header: true,
      has_row_header: false,
      children: rows.slice(0, NOTION_ARRAY_LIMIT).map((cells) => ({
        type: 'table_row', table_row: { cells: cells.map((cell) => richText([{ content: cell }])) },
      })),
    },
  };
}

const listType = (b: Extract<Block, { type: 'list_item' }>) => (b.ordered ? 'numbered_list_item' : 'bulleted_list_item');

/** Map one block (no nesting). Returns an empty array for blocks that produce nothing. */
function blocksFor(b: Block, doc: Document, lang: Language): any[] {
  const text = docText(lang);
  switch (b.type) {
    case 'paragraph': return richText(b.runs).length ? textBlocks('paragraph', b.runs) : [];
    case 'heading': return textBlocks(`heading_${b.level}`, b.runs);
    case 'quote': return textBlocks('quote', b.runs);
    case 'list_item': return textBlocks(listType(b), b.runs);
    case 'code': return textBlocks('code', [{ content: b.text }], { language: 'plain text' });
    case 'markdown': {
      const table = parseMarkdownTable(b.text);
      return table && table.length <= NOTION_ARRAY_LIMIT
        ? [tableBlock(table)]
        : textBlocks('code', [{ content: b.text }], { language: 'markdown' });
    }
    case 'image': return mediaBlock(b.media);
    case 'divider': return [{ type: 'divider', divider: {} }];
    case 'poll': return [
      ...textBlocks('paragraph', [{ content: text.poll, bold: true }]),
      ...b.choices.flatMap((c) => textBlocks('bulleted_list_item', [
        { content: c.count != null ? `${c.label} (${text.votes(c.count)})` : c.label },
      ])),
    ];
    case 'tweet_ref': {
      const runs: Inline[] = [{ content: `${b.relation === 'reply' ? text.replyTo : text.quote} ${b.handle ? `@${b.handle}` : b.url}`, link: b.url }];
      if (b.title) runs.push({ content: `: ${b.title}`, bold: true });
      if (b.text) runs.push({ content: `${b.title ? '\n' : ': '}${b.text}` });
      return [...textBlocks('quote', runs), ...(b.media ?? []).flatMap(mediaBlock)];
    }
    case 'card': {
      const caption: any[] = [];
      if (b.title) caption.push({ type: 'text', text: { content: clip(b.title) } });
      if (b.description) caption.push({ type: 'text', text: { content: clip((b.title ? ' — ' : '') + b.description) } });
      return safeLink(b.url) ? [{ type: 'bookmark', bookmark: { url: b.url, caption } }] : [];
    }
    case 'unsupported': return textBlocks('paragraph', [{ content: `⚠️ ${text.unsupported}`, link: doc.meta.url }]);
  }
}

function documentToBlocks(doc: Document, lang: Language): any[] {
  const out: any[] = [];
  let lastListItem: any = null;
  if (doc.posts) out.push(...textBlocks('paragraph', [{ content: docText(lang).threadNote(doc.posts), italic: true }]));
  if (doc.truncated) out.push(...textBlocks('paragraph', [{ content: `⚠️ ${docText(lang).truncated}`, link: doc.meta.url }]));
  if (doc.coverImage) out.push(...mediaBlock(doc.coverImage));
  for (const b of doc.blocks) {
    const built = blocksFor(b, doc, lang);
    if (!built.length) continue;
    if (b.type === 'list_item' && b.depth === 1 && lastListItem) {
      const parent = lastListItem[lastListItem.type];
      const children: any[] = (parent.children ??= []);
      // Past the limit, keep the items as top-level entries rather than failing the export.
      if (children.length + built.length <= NOTION_ARRAY_LIMIT) { children.push(...built); continue; }
    }
    out.push(...built);
    lastListItem = b.type === 'list_item' ? built[built.length - 1] : null;
  }
  return out;
}

function numProp(n: number | undefined): any {
  return { number: typeof n === 'number' ? n : null };
}

/** The numbers that change over time; refreshed when a post is exported again. */
export function statProperties(doc: Document): Record<string, any> {
  const s = doc.meta.stats ?? {};
  return {
    Likes: numProp(s.likes),
    Retweets: numProp(s.retweets),
    Replies: numProp(s.replies),
    Views: numProp(s.views),
  };
}

function documentToProperties(doc: Document): Record<string, any> {
  return {
    Title: { title: [{ type: 'text', text: { content: clip(docLabel(doc)) } }] },
    Author: { rich_text: [{ type: 'text', text: { content: doc.meta.author.name ?? '' } }] },
    Handle: { rich_text: [{ type: 'text', text: { content: doc.meta.author.handle ? '@' + doc.meta.author.handle : '' } }] },
    Type: { select: { name: doc.kind } },
    Date: { date: { start: doc.meta.createdAt } },
    ...statProperties(doc),
    Posts: numProp(doc.posts),
    URL: { url: doc.meta.url },
  };
}

export function renderNotion(doc: Document, lang: Language = 'zh'): { properties: Record<string, any>; blocks: any[] } {
  return { properties: documentToProperties(doc), blocks: documentToBlocks(doc, lang) };
}
