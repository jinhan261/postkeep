import { describe, it, expect } from 'vitest';
import { TAG, WANTED, isTrustedNetTapMessage } from './bridge';

describe('WANTED', () => {
  it('matches the X graphql tweet endpoints', () => {
    expect(WANTED.test('https://x.com/i/api/graphql/abc123/TweetResultByRestId?variables=...')).toBe(true);
    expect(WANTED.test('https://x.com/i/api/graphql/def456/TweetDetail?variables=...')).toBe(true);
    expect(WANTED.test('https://x.com/i/api/graphql/x/HomeTimeline')).toBe(false);
    expect(WANTED.test('https://api.x.com/graphql/x/ArticleByTweetId?variables=...')).toBe(true);
  });
});

describe('isTrustedNetTapMessage', () => {
  const origin = 'https://x.com';
  it('accepts a same-window, same-origin, tagged message', () => {
    const e = { source: 'W', origin, data: { source: TAG, url: 'u', body: '{}' } } as any;
    expect(isTrustedNetTapMessage(e, 'W' as any, origin)).toBe(true);
  });
  it('rejects a foreign source', () => {
    const e = { source: 'OTHER', origin, data: { source: TAG, url: 'u', body: '{}' } } as any;
    expect(isTrustedNetTapMessage(e, 'W' as any, origin)).toBe(false);
  });
  it('rejects a wrong origin', () => {
    const e = { source: 'W', origin: 'https://evil.com', data: { source: TAG, url: 'u', body: '{}' } } as any;
    expect(isTrustedNetTapMessage(e, 'W' as any, origin)).toBe(false);
  });
  it('rejects an untagged message', () => {
    const e = { source: 'W', origin, data: { source: 'nope' } } as any;
    expect(isTrustedNetTapMessage(e, 'W' as any, origin)).toBe(false);
  });
});
