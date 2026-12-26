import { describe, it, expect, beforeEach } from 'vitest';
import { ingest, getThreadIds, getTweetResult, clearCollected } from './collector';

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
  beforeEach(() => clearCollected());
  it('indexes a tweet result by rest_id from a parsed payload', () => {
    ingest(JSON.stringify(payload));
    const r = getTweetResult('555');
    expect(r).toBeTruthy();
    expect(r.legacy.full_text).toBe('hi');
  });
  it('ignores unparseable bodies', () => {
    ingest('not json');
    expect(getTweetResult('555')).toBeUndefined();
  });
});

const post = (id: string, over: any = {}) => ({
  __typename: 'Tweet', rest_id: id,
  core: { user_results: { result: { __typename: 'User', rest_id: '77', core: { screen_name: 'jack' } } } },
  legacy: { full_text: `post ${id}`, user_id_str: '77', ...over },
});
const load = (...posts: any[]) => ingest(JSON.stringify(posts));

describe('collector cache', () => {
  beforeEach(() => clearCollected());
  it('does not let a later stub replace a full capture', () => {
    load(post('1'));
    load({ __typename: 'Tweet', rest_id: '1' });
    expect(getTweetResult('1').legacy.full_text).toBe('post 1');
  });
  it('replaces a capture with an equally complete, newer one', () => {
    load(post('1', { favorite_count: 1 }));
    load(post('1', { favorite_count: 2 }));
    expect(getTweetResult('1').legacy.favorite_count).toBe(2);
  });
  it('ignores users and stays bounded, keeping the most recent posts', () => {
    load(...Array.from({ length: 900 }, (_, i) => post(String(1000 + i))));
    expect(getTweetResult('77')).toBeUndefined();
    expect(getTweetResult('1000')).toBeUndefined();
    expect(getTweetResult('1899')).toBeDefined();
  });
  it('keeps the open thread and the posts it embeds while hundreds of replies load', () => {
    load(post('10', { quoted_status_id_str: '5' }), post('11', { in_reply_to_status_id_str: '10' }), post('5', { user_id_str: '88' }), post('6'));
    for (let page = 0; page < 50; page += 1) {
      const replies = Array.from({ length: 20 }, (_, i) => post(String(1000 + page * 20 + i), { user_id_str: '88' }));
      ingest(JSON.stringify(replies), '10');
    }
    expect(getThreadIds('10')).toEqual(['10', '11']);
    expect(getTweetResult('5')).toBeDefined();
    expect(getTweetResult('6')).toBeUndefined();
    expect(getTweetResult('1000')).toBeUndefined();
  });
});

describe('getThreadIds', () => {
  beforeEach(() => clearCollected());
  const thread = [
    post('10'),
    post('11', { in_reply_to_status_id_str: '10' }),
    post('12', { in_reply_to_status_id_str: '11' }),
    post('13', { in_reply_to_status_id_str: '12', user_id_str: '88' }), // someone else replies
    post('14', { in_reply_to_status_id_str: '13' }),                    // and the author answers them
  ];
  it('finds the whole chain from any post in it, and stops at other people', () => {
    load(...thread);
    for (const id of ['10', '11', '12']) expect(getThreadIds(id)).toEqual(['10', '11', '12']);
  });
  it('returns the post alone when there is no thread', () => {
    load(post('10'));
    expect(getThreadIds('10')).toEqual(['10']);
    expect(getThreadIds('404')).toEqual(['404']);
  });
});
