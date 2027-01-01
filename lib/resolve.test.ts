import { beforeEach, describe, expect, it } from 'vitest';
import { clearCollected, ingest } from './collector';
import { docBaseName } from './naming';
import { renderMarkdown } from './render/markdown';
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

  describe('an Article that its author replied to', () => {
    const article = (title: string, cover: string, text?: string) => ({
      article: { article_results: { result: {
        title,
        cover_media: { media_info: { original_img_url: `https://pbs.twimg.com/media/${cover}.jpg`, original_img_width: 1500, original_img_height: 600 } },
        ...(text ? { content_state: { blocks: [{ type: 'unstyled', text, inlineStyleRanges: [], entityRanges: [] }], entityMap: [] } } : {}),
      } } },
    });
    const cover = (name: string) => ({ remoteUrl: expect.stringContaining(`/media/${name}`) });

    it('keeps its title and cover, and is named after its title', () => {
      ingest(JSON.stringify([
        { ...post('20', 'kim'), ...article('My whole process (13 steps)', 'COVER', 'Everyone thinks it is solved. It is not.') },
        post('21', 'kim', answers('20', 'kim')),
      ]));
      for (const id of ['20', '21']) {
        const doc = resolveDocument(id, null, true)!;
        expect(doc).toMatchObject({ kind: 'thread', posts: 2, title: 'My whole process (13 steps)', coverImage: cover('COVER') });
        expect(doc.truncated).toBeUndefined();
        expect(docBaseName(doc)).toBe('My whole process 13 steps');
        expect(renderMarkdown(doc)).toContain('# My whole process (13 steps)');
      }
    });
    it('shows the title and cover of one further down, and says when its text is missing', () => {
      ingest(JSON.stringify([
        post('30', 'lee'),
        { ...post('31', 'lee', answers('30', 'lee')), ...article('Part two', 'TWO', 'More.') },
        { ...post('32', 'lee', answers('31', 'lee')), ...article('Part three', 'THREE') },
      ]));
      const doc = resolveDocument('30', null, true)!;
      expect(doc.title).toBeUndefined();
      expect(docBaseName(doc)).toBe('text 30');
      expect(doc.blocks).toMatchObject([
        { type: 'paragraph' },
        { type: 'divider' }, { type: 'heading', runs: [{ content: 'Part two' }] }, { type: 'image', media: cover('TWO') }, { type: 'paragraph' },
        { type: 'divider' }, { type: 'heading', runs: [{ content: 'Part three' }] }, { type: 'image', media: cover('THREE') },
      ]);
      expect(doc.truncated).toBe(true);
    });
  });
});
