import { describe, it, expect, beforeEach } from 'vitest';
import { ingest, getTweetResult, _clear } from './collector';

const payload = {
  data: {
    tweetResult: {
      result: {
        __typename: 'Tweet',
        rest_id: '555',
        legacy: { full_text: 'hi', favorite_count: 2 },
        core: { user_results: { result: { core: { screen_name: 'jack', name: 'Jack' } } } },
      },
    },
  },
};

describe('collector', () => {
  beforeEach(() => _clear());
  it('indexes a tweet result by rest_id from a parsed payload', () => {
    ingest('https://x.com/i/api/graphql/x/TweetResultByRestId', JSON.stringify(payload));
    const r = getTweetResult('555');
    expect(r).toBeTruthy();
    expect(r.legacy.full_text).toBe('hi');
  });
  it('ignores unparseable bodies', () => {
    ingest('u', 'not json');
    expect(getTweetResult('555')).toBeUndefined();
  });
});
