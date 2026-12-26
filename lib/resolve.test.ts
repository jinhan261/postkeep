import { beforeEach, describe, expect, it } from 'vitest';
import { clearCollected, ingest } from './collector';
import { resolveDocument, threadLength } from './resolve';

const post = (id: string, author: string, legacy: any = {}) => ({
  __typename: 'Tweet', rest_id: id,
  core: { user_results: { result: { rest_id: author, core: { name: author, screen_name: author } } } },
  legacy: { full_text: `text ${id}`, user_id_str: author, ...legacy },
});
const answers = (id: string, handle: string) => ({ in_reply_to_status_id_str: id, in_reply_to_screen_name: handle });

describe('resolveDocument', () => {
  beforeEach(() => {
    clearCollected();
    ingest(JSON.stringify([
      post('1', 'bob'),
      post('2', 'amy', answers('1', 'bob')), post('3', 'amy', answers('2', 'amy')), post('4', 'amy', answers('3', 'amy')),
      post('9', 'zoe', answers('8', 'gone')),
    ]));
  });

  it('puts the post being answered before a reply', () => {
    expect(resolveDocument('2', null)!.blocks).toEqual([
      { type: 'tweet_ref', relation: 'reply', handle: 'bob', url: 'https://x.com/bob/status/1', text: 'text 1' },
      { type: 'paragraph', runs: [{ content: 'text 2' }] },
    ]);
    expect(resolveDocument('9', null)!.blocks[0]).toEqual({ type: 'tweet_ref', relation: 'reply', handle: 'gone', url: 'https://x.com/gone/status/8' });
    expect(resolveDocument('1', null)!.blocks).toHaveLength(1);
  });
  it('counts the posts of a thread and shows only what its first post answers', () => {
    expect(threadLength('3')).toBe(3);
    const doc = resolveDocument('3', null, true)!;
    expect(doc).toMatchObject({ kind: 'thread', posts: 3, meta: { id: '2' } });
    expect(doc.blocks.filter((b) => b.type === 'tweet_ref')).toHaveLength(1);
    expect(doc.blocks.filter((b) => b.type === 'divider')).toHaveLength(2);
  });
});
