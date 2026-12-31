import { describe, it, expect } from 'vitest';
import fixture from '../../fixtures/single-article.json';
import expected from '../../fixtures/single-article.expected.json';
import { parseArticlePayload, isArticleResult } from './article';
import { renderMarkdown } from '../render/markdown';
import { parseTweetPayload } from './tweet';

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

describe('a post that quotes an Article', () => {
  const user = (handle: string) => ({ user_results: { result: { core: { name: handle, screen_name: handle } } } });
  const quoting = {
    __typename: 'Tweet', rest_id: '1', core: user('alice'), legacy: { full_text: 'My own comment', quoted_status_id_str: '2' },
    quoted_status_result: { result: {
      __typename: 'Tweet', rest_id: '2', core: user('bob'), legacy: { full_text: 'https://t.co/a' },
      article: { article_results: { result: { title: "Bob's Article", preview_text: 'It begins', content_state: { blocks: [{ type: 'unstyled', text: 'Body' }] } } } },
    } },
  };
  it('is an ordinary post by its own author, with the Article as a reference', () => {
    expect(isArticleResult(quoting)).toBe(false);
    const doc = parseTweetPayload({ data: { tweetResult: { result: quoting } } }, '1')!;
    expect(doc.meta.author.handle).toBe('alice');
    expect(doc.blocks).toEqual([
      { type: 'paragraph', runs: [{ content: 'My own comment' }] },
      { type: 'tweet_ref', handle: 'bob', url: 'https://x.com/bob/status/2', title: "Bob's Article", text: 'It begins' },
    ]);
  });
  it('still recognises an Article behind a visibility wrapper', () => {
    const result = { __typename: 'TweetWithVisibilityResults', tweet: quoting.quoted_status_result.result };
    expect(isArticleResult(result)).toBe(true);
    expect(parseArticlePayload({ data: { tweetResult: { result } } }, '2')?.title).toBe("Bob's Article");
  });
});
