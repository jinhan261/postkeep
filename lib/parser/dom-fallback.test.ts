import { describe, it, expect } from 'vitest';
import { isArticleCodeBlock } from './dom-fallback';
import { parseStatsLabel } from './dom-shared';

describe('parseStatsLabel', () => {
  it('parses a Chinese action-bar aria-label', () => {
    const s = parseStatsLabel('168 回复、1169 次转帖、4571 喜欢、5941 书签、989087 次观看');
    expect(s).toMatchObject({ replies: 168, retweets: 1169, likes: 4571, bookmarks: 5941, views: 989087 });
  });
  it('parses an English action-bar aria-label', () => {
    const s = parseStatsLabel('3 replies, 12 reposts, 45 likes, 6 bookmarks, 9810 views');
    expect(s).toMatchObject({ replies: 3, retweets: 12, likes: 45, bookmarks: 6, views: 9810 });
  });
  it('strips thousands separators and tolerates missing metrics', () => {
    const s = parseStatsLabel('1,234 喜欢、5,678 次观看');
    expect(s.likes).toBe(1234);
    expect(s.views).toBe(5678);
    expect(s.replies).toBeUndefined();
  });
});

describe('isArticleCodeBlock', () => {
  it('recognizes pre tags, Draft.js code classes, and pre descendants', () => {
    expect(isArticleCodeBlock('PRE', '', false)).toBe(true);
    expect(isArticleCodeBlock('DIV', 'public-DraftStyleDefault-codeBlock', false)).toBe(true);
    expect(isArticleCodeBlock('DIV', '', true)).toBe(true);
    expect(isArticleCodeBlock('P', '', false)).toBe(false);
  });
});
