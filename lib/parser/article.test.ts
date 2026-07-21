import { describe, it, expect } from 'vitest';
import fixture from '../../fixtures/single-article.json';
import expected from '../../fixtures/single-article.expected.json';
import { parseArticlePayload, isArticleResult } from './article';
import { renderMarkdown } from '../render/markdown';

describe('parseArticlePayload', () => {
  const doc = parseArticlePayload(fixture as any, expected.id)!;

  it('detects an article result', () => {
    expect(isArticleResult((fixture as any).data.tweetResult.result)).toBe(true);
  });
  it('produces an article document with title + author', () => {
    expect(doc.kind).toBe('article');
    expect(doc.title).toBe(expected.title);
    expect(doc.meta.author.handle).toBe(expected.handle);
    expect(doc.meta.author.name).toBe(expected.name);
  });
  it('carries stats from the parent tweet', () => {
    expect(doc.meta.stats?.likes).toBe(expected.likes);
    expect(doc.meta.stats?.views).toBe(expected.views);
  });
  it('sets the cover image (orig-rewrite)', () => {
    expect(doc.coverImage?.remoteUrl).toContain(expected.coverIncludes);
    expect(doc.coverImage?.remoteUrl).toContain('name=orig');
  });
  it('converts the body with headings, lists, bold, and a body image', () => {
    expect(doc.blocks.length).toBeGreaterThan(expected.minBlocks);
    expect(doc.blocks.some((b) => b.type === 'heading')).toBe(true);
    expect(doc.blocks.some((b) => b.type === 'list_item')).toBe(true);
    const img = doc.blocks.find((b) => b.type === 'image') as any;
    expect(img.media.remoteUrl).toContain(expected.bodyImageIncludes);
  });
  it('renders Markdown with section heading, list, bold, cover, and body image', () => {
    const md = renderMarkdown(doc);
    expect(md).toContain(`# ${expected.title}`);
    expect(md).toMatch(/^## /m);
    expect(md).toMatch(/^- /m);
    expect(md).toContain('**');
    expect(md).toContain(expected.coverIncludes);
    expect(md).toContain(expected.bodyImageIncludes);
  });
});
