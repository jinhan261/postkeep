import { describe, it, expect } from 'vitest';
import type { Document } from '../model';
import { renderNotion, DB_SCHEMA } from './notion';
import { parseArticlePayload } from '../parser/article';
import fixture from '../../fixtures/single-article.json';
import expected from '../../fixtures/single-article.expected.json';

function txt(rt: any[]): string { return rt.map((r) => r.text.content).join(''); }

describe('renderNotion blocks', () => {
  const doc: Document = {
    kind: 'tweet',
    meta: { id: '1', url: 'https://x.com/a/status/1', author: { name: 'A', handle: 'a' }, createdAt: '2026-01-02T03:04:05.000Z', stats: { likes: 5, views: 9 } },
    blocks: [
      { type: 'heading', level: 2, runs: [{ content: 'Head' }] },
      { type: 'paragraph', runs: [{ content: 'hi ' }, { content: 'bold', bold: true }, { content: ' ' }, { content: 'link', link: 'https://e.com' }] },
      { type: 'list_item', ordered: false, depth: 0, runs: [{ content: 'top' }] },
      { type: 'list_item', ordered: false, depth: 1, runs: [{ content: 'nested' }] },
      { type: 'image', media: { remoteUrl: 'https://pbs.twimg.com/media/X?format=jpg&name=orig' } },
      { type: 'divider' },
    ],
  };
  const { blocks, properties } = renderNotion(doc);

  it('maps heading_2 and paragraph with annotations + link', () => {
    expect(blocks[0].type).toBe('heading_2');
    const para = blocks[1].paragraph.rich_text;
    expect(txt(para)).toBe('hi bold link');
    expect(para.find((r: any) => r.text.content === 'bold').annotations.bold).toBe(true);
    expect(para.find((r: any) => r.text.content === 'link').text.link.url).toBe('https://e.com');
  });
  it('nests a depth-1 list item under the preceding top-level item', () => {
    const li = blocks.find((b: any) => b.type === 'bulleted_list_item');
    expect(txt(li.bulleted_list_item.rich_text)).toBe('top');
    expect(txt(li.bulleted_list_item.children[0].bulleted_list_item.rich_text)).toBe('nested');
  });
  it('emits an external image block + divider', () => {
    const img = blocks.find((b: any) => b.type === 'image');
    expect(img.image.type).toBe('external');
    expect(img.image.external.url).toContain('pbs.twimg.com');
    expect(blocks.some((b: any) => b.type === 'divider')).toBe(true);
  });
  it('builds DB row properties from meta', () => {
    expect(properties.Author.rich_text[0].text.content).toBe('A');
    expect(properties.Handle.rich_text[0].text.content).toBe('@a');
    expect(properties.Type.select.name).toBe('tweet');
    expect(properties.Date.date.start).toBe('2026-01-02T03:04:05.000Z');
    expect(properties.Likes.number).toBe(5);
    expect(properties.Views.number).toBe(9);
    expect(properties.URL.url).toBe('https://x.com/a/status/1');
    expect(properties.Title.title[0].text.content).toBe('Head');
  });
  it('splits rich_text segments longer than 2000 chars', () => {
    const big: Document = { ...doc, blocks: [{ type: 'paragraph', runs: [{ content: 'x'.repeat(4500) }] }] };
    const rt = renderNotion(big).blocks[0].paragraph.rich_text;
    expect(rt.length).toBe(3);
    expect(rt.every((r: any) => r.text.content.length <= 2000)).toBe(true);
  });
});

describe('renderNotion on the synthetic article fixture', () => {
  const doc = parseArticlePayload(fixture as any, expected.id)!;
  const { blocks, properties } = renderNotion(doc);
  it('has a cover image first and a title property', () => {
    expect(blocks[0].type).toBe('image');
    expect(properties.Title.title[0].text.content).toBe(expected.title);
    expect(properties.Type.select.name).toBe('article');
  });
  it('produces headings, list items and an external body image', () => {
    expect(blocks.some((b: any) => b.type === 'heading_2')).toBe(true);
    expect(blocks.some((b: any) => b.type === 'bulleted_list_item')).toBe(true);
    expect(blocks.some((b: any) => b.type === 'image' && b.image.external.url.includes(expected.bodyImageIncludes))).toBe(true);
  });
});

describe('renderNotion edge cases', () => {
  const base = (blocks: any[], over: Partial<Document> = {}): Document => ({
    kind: 'tweet',
    meta: { id: '1', url: 'u', author: { name: 'A', handle: 'a' }, createdAt: '2026-01-01T00:00:00.000Z' },
    blocks,
    ...over,
  });
  it('emits a Notion video block when the media has a videoUrl (animated_gif)', () => {
    const { blocks } = renderNotion(base([{ type: 'image', media: { remoteUrl: 'https://pbs.twimg.com/tweet_video_thumb/X.jpg', videoUrl: 'https://video.twimg.com/tweet_video/X.mp4' } }]));
    const vid = blocks.find((b: any) => b.type === 'video');
    expect(vid.video.type).toBe('external');
    expect(vid.video.external.url).toBe('https://video.twimg.com/tweet_video/X.mp4');
    expect(blocks.some((b: any) => b.type === 'image')).toBe(false);
  });
  it('skips an image block with an empty url (Notion would 400)', () => {
    const { blocks } = renderNotion(base([{ type: 'image', media: { remoteUrl: '' } }]));
    expect(blocks.some((b: any) => b.type === 'image')).toBe(false);
  });
  it('skips an empty cover image', () => {
    const { blocks } = renderNotion(base([{ type: 'paragraph', runs: [{ content: 'x' }] }], { coverImage: { remoteUrl: '' } }));
    expect(blocks[0].type).toBe('paragraph');
  });
  it('includes tweet_ref text and links the handle', () => {
    const { blocks } = renderNotion(base([{ type: 'tweet_ref', handle: 'quoted_author', url: 'https://x.com/quoted_author/status/9', text: 'hello' }]));
    const rt = blocks[0].paragraph.rich_text;
    expect(rt[0].text.link.url).toBe('https://x.com/quoted_author/status/9');
    expect(txt(rt)).toBe('引用 @quoted_author: hello');
  });
  it('carries card title/description into the bookmark caption', () => {
    const { blocks } = renderNotion(base([{ type: 'card', url: 'https://e.com', title: 'T', description: 'D' }]));
    expect(blocks[0].type).toBe('bookmark');
    expect(blocks[0].bookmark.url).toBe('https://e.com');
    expect(txt(blocks[0].bookmark.caption)).toBe('T — D');
  });
  it('emits an empty Handle (not a bare @) when handle is missing', () => {
    const { properties } = renderNotion(base([], { meta: { id: '1', url: 'u', author: { name: 'A', handle: '' }, createdAt: '2026-01-01T00:00:00.000Z' } }));
    expect(properties.Handle.rich_text[0].text.content).toBe('');
  });
  it('preserves code whitespace and splits code text at the Notion limit', () => {
    const code = `GUI ──┐\n${' '.repeat(5)}├── ${'x'.repeat(2200)}\nCLI ──┘`;
    const { blocks } = renderNotion(base([{ type: 'code', text: code }]));
    const rt = blocks[0].code.rich_text;
    expect(blocks[0].type).toBe('code');
    expect(txt(rt)).toBe(code);
    expect(rt.every((r: any) => r.text.content.length <= 2000)).toBe(true);
  });
});

describe('DB_SCHEMA', () => {
  it('declares the expected properties', () => {
    expect(DB_SCHEMA.Title.title).toBeDefined();
    expect(DB_SCHEMA.Type.select.options.map((o: any) => o.name)).toEqual(['tweet', 'article']);
    expect(DB_SCHEMA.Likes.number).toBeDefined();
    expect(DB_SCHEMA.URL.url).toBeDefined();
  });
});
