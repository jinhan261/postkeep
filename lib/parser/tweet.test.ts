import { describe, it, expect } from 'vitest';
import fixture from '../../fixtures/single-tweet.json';
import expected from '../../fixtures/single-tweet.expected.json';
import { parseTweetPayload } from './tweet';

describe('parseTweetPayload', () => {
  const doc = parseTweetPayload(fixture as any, expected.id);
  it('extracts author identity', () => {
    expect(doc).toBeTruthy();
    expect(doc!.meta.author.handle).toBe(expected.handle);
    expect(doc!.meta.author.name).toBe(expected.name);
  });
  it('extracts the tweet text', () => {
    const text = doc!.blocks
      .filter((b) => b.type === 'paragraph')
      .map((b: any) => b.runs.map((r: any) => r.content).join(''))
      .join('\n');
    expect(text).toContain(expected.textIncludes);
  });
  it('extracts like count', () => {
    expect(doc!.meta.stats?.likes).toBe(expected.likes);
  });
  it('sets a valid ISO createdAt', () => {
    expect(Number.isNaN(Date.parse(doc!.meta.createdAt))).toBe(false);
  });
});
