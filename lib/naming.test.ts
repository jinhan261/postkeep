import { describe, it, expect } from 'vitest';
import type { Document } from './model';
import { sanitizeFilename, firstSentence, docBaseName, docTitle } from './naming';

describe('sanitizeFilename', () => {
  it('strips path-illegal ASCII chars but keeps CJK and fullwidth punctuation', () => {
    expect(sanitizeFilename('示例标题：把内容保存到本地'))
      .toBe('示例标题：把内容保存到本地');
    expect(sanitizeFilename('a/b\\c:d*e?f"g<h>i|j')).toBe('a b c d e f g h i j');
  });
  it('collapses whitespace and trims, keeps hyphens', () => {
    expect(sanitizeFilename('  hello   world  ')).toBe('hello world');
    expect(sanitizeFilename('tweet-123')).toBe('tweet-123');
  });
  it('truncates to max length', () => {
    expect(sanitizeFilename('x'.repeat(200), 10)).toBe('x'.repeat(10));
  });
});

describe('firstSentence', () => {
  it('takes up to the first CJK/ASCII terminator', () => {
    expect(firstSentence('这是第一句。这是第二句。')).toBe('这是第一句');
    expect(firstSentence('Hello world. Second.')).toBe('Hello world');
  });
  it('falls back to the whole (capped) text when no terminator', () => {
    expect(firstSentence('no terminator here')).toBe('no terminator here');
    expect(firstSentence('a'.repeat(100), 5)).toBe('aaaaa');
  });
  it('stops at the first newline', () => {
    expect(firstSentence('line one\nline two')).toBe('line one');
  });
});

describe('docBaseName', () => {
  const base = (over: Partial<Document>): Document => ({
    kind: 'tweet',
    meta: { id: '42', url: 'u', author: { name: 'A', handle: 'a' }, createdAt: '2026-01-01T00:00:00.000Z' },
    blocks: [],
    ...over,
  });
  it('uses the article title', () => {
    expect(docBaseName(base({ kind: 'article', title: '我的长文标题' }))).toBe('我的长文标题');
  });
  it('uses the tweet first sentence', () => {
    expect(docBaseName(base({ blocks: [{ type: 'paragraph', runs: [{ content: '今天天气不错。出门散步。' }] }] })))
      .toBe('今天天气不错');
  });
  it('falls back to <kind>-<id> when there is no usable text', () => {
    expect(docBaseName(base({ blocks: [{ type: 'image', media: { remoteUrl: 'x' } }] }))).toBe('tweet-42');
    expect(docBaseName(base({ kind: 'article', title: '' }))).toBe('article-42');
  });
});

describe('docTitle (raw, unsanitized)', () => {
  const base = (over: Partial<Document>): Document => ({
    kind: 'tweet',
    meta: { id: '1', url: 'u', author: { name: 'A', handle: 'a' }, createdAt: '2026-01-01T00:00:00.000Z' },
    blocks: [],
    ...over,
  });
  it('returns the article title unmodified (keeps ASCII punctuation)', () => {
    expect(docTitle(base({ kind: 'article', title: 'A/B: test' }))).toBe('A/B: test');
  });
  it('returns the tweet first sentence', () => {
    expect(docTitle(base({ blocks: [{ type: 'paragraph', runs: [{ content: '第一句。第二句。' }] }] }))).toBe('第一句');
  });
});
