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

describe('sanitizeFilename: names Chrome refuses', () => {
  it('drops the invisible joiners inside combined emoji and zero-width characters', () => {
    for (const name of ['程序员👩‍💻日常', '🏳️‍🌈', 'zero\u200bwidth', 'rtl\u202e', 'bom\ufeff']) {
      expect(sanitizeFilename(name)).not.toMatch(/\p{Cf}/u);
    }
    expect(sanitizeFilename('程序员👩‍💻日常')).toBe('程序员👩💻日常');
  });
  it('never cuts an emoji in half', () => {
    const name = sanitizeFilename('a'.repeat(9) + '😀tail', 10);
    expect(name).toBe('a'.repeat(9) + '😀');
  });
  it('stays under the file-system byte limit for long CJK or emoji titles', () => {
    expect(new TextEncoder().encode(sanitizeFilename('😀'.repeat(200), 200)).length).toBeLessThanOrEqual(200);
  });
  it('avoids a leading ~ and Windows device names', () => {
    expect(sanitizeFilename('~draft')).toBe('draft');
    expect(sanitizeFilename('CON')).toBe('_CON');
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
  const named = (text: string) => docBaseName(base({ blocks: [{ type: 'paragraph', runs: [{ content: text }] }] }));
  it('leaves punctuation out, at the end and in between', () => {
    expect(named('孔子没想到；\n两千年后')).toBe('孔子没想到');
    expect(named('这次旅行没用 Muse 害我多花了钱……')).toBe('这次旅行没用 Muse 害我多花了钱');
    expect(named('“开源”，《红色警戒》类——作品（一）：')).toBe('开源 红色警戒 类 作品 一');
    expect(named('He said: "Really" (yes)!')).toBe('He said Really yes');
    expect(named('- @dotey: #AI 工具~')).toBe('dotey AI 工具');
    expect(docBaseName(base({ kind: 'article', title: 'A/B: test!' }))).toBe('A B test');
  });
  it('keeps the marks that belong to a word, and emoji', () => {
    expect(named("GPT-5.6 doesn't cost $1,000 or 100%, C# & l’été 🚀")).toBe("GPT-5.6 doesn't cost $1,000 or 100% C# l’été 🚀");
  });
  it('has no mark at the end after a long title was cut', () => {
    expect(named(`${'a'.repeat(59)}-b and more`)).toBe('a'.repeat(59));
  });
  it('looks further when the first line has no words', () => {
    expect(named('……\n真正的内容。后面')).toBe('真正的内容');
    expect(named('？！你好。后面')).toBe('你好');
    expect(docBaseName(base({ blocks: [{ type: 'paragraph', runs: [{ content: '……' }] }, { type: 'paragraph', runs: [{ content: '第二段' }] }] }))).toBe('第二段');
    expect(named('？？？')).toBe('tweet-42');
  });
  it('falls back to <kind>-<id> when there is no usable text', () => {
    expect(docBaseName(base({ blocks: [{ type: 'image', media: { remoteUrl: 'x' } }] }))).toBe('tweet-42');
    expect(docBaseName(base({ kind: 'article', title: '' }))).toBe('article-42');
  });
});

describe('docBaseName styles', () => {
  const doc: Document = {
    kind: 'article', title: 'T', blocks: [],
    meta: { id: '1', url: 'u', author: { name: 'A', handle: 'alice' }, createdAt: '2026-03-04T00:00:00.000Z' },
  };
  it('adds the date and author in the chosen order', () => {
    expect(docBaseName(doc, 'date-title')).toBe('2026-03-04 - T');
    const late = { ...doc, meta: { ...doc.meta, createdAt: '2026-03-04T23:30:00.000Z' } };
    expect(docBaseName(late, 'date-title')).toBe('2026-03-05 - T'); // already the next day for the reader
    expect(docBaseName(doc, 'author-title')).toBe('@alice - T');
    expect(docBaseName(doc, 'date-author-title')).toBe('2026-03-04 - @alice - T');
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
    expect(docTitle(base({ kind: 'thread', title: 'A/B: test' }))).toBe('A/B: test');
  });
  it('returns the tweet first sentence', () => {
    expect(docTitle(base({ blocks: [{ type: 'paragraph', runs: [{ content: '第一句。第二句。' }] }] }))).toBe('第一句');
  });
});
