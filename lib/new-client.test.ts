import { beforeEach, describe, expect, it } from 'vitest';
import { clearCollected, getThreadIds, getTweetResult, ingest } from './collector';
import { renderMarkdown } from './render/markdown';
import { resolveDocument } from './resolve';

// Responses in the form X's newer web client (late 2026) receives. All content is made up.

const author = (handle: string) => ({ user_results: { result: {
  __typename: 'User', rest_id: String(700 + handle.charCodeAt(0)), avatar: { image_url: 'https://pbs.twimg.com/profile_images/1/a.jpg' },
  core: { name: handle.toUpperCase(), screen_name: handle },
} } });
const post = (id: string, handle: string, text: string, over: any = {}) => ({
  __typename: 'Tweet', id: `VHdlZXQ6${id}`, rest_id: id, core: author(handle),
  details: { full_text: text, created_at_ms: 1798200000000, display_text_range: [0, text.length] },
  counts: { favorite_count: 5, reply_count: 1, retweet_count: 2, quote_count: 0, bookmark_count: 3 },
  views: { count: '110' }, legacy: { lang: 'en' }, url_entities: [], mention_entities: [], ...over,
});
const photo = (name: string) => ({
  __typename: 'ApiMediaEntity', id_str: `9${name.length}`, type: 'photo', ext_alt_text: null, indices: [6, 29],
  media_url_https: `https://pbs.twimg.com/media/${name}.jpg`, original_info: { width: 1200, height: 800 },
});
const video = { id_str: '99', type: 'video', indices: [6, 29], media_url_https: 'https://pbs.twimg.com/amplify_video_thumb/4/img/still.jpg', original_info: { width: 720, height: 1280 } };
const videoInfo = { variants: [
  { content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/a.m3u8' },
  { content_type: 'video/mp4', bitrate: 256000, url: 'https://video.twimg.com/low.mp4' },
  { content_type: 'video/mp4', bitrate: 2176000, url: 'https://video.twimg.com/high.mp4' },
] };
const wrap = (result: any) => ({ data: { tweet_result_by_rest_id: { rest_id: result.rest_id, result } } });
const load = (...responses: any[]) => responses.forEach((r) => ingest(JSON.stringify(r)));

describe("posts from X's newer client", () => {
  beforeEach(() => clearCollected());

  it('keeps text, photos, numbers and date', () => {
    load(wrap(post('1', 'amy', 'Fish &amp; chips https://t.co/media1', { media_entities2: [photo('A'), photo('BB')] })));
    const doc = resolveDocument('1', null)!;
    expect(doc.blocks.map((b) => b.type)).toEqual(['paragraph', 'image', 'image']);
    expect(doc.blocks[0]).toEqual({ type: 'paragraph', runs: [{ content: 'Fish & chips' }] });
    expect(doc.blocks[1]).toMatchObject({ media: { remoteUrl: 'https://pbs.twimg.com/media/A?format=jpg&name=orig', width: 1200, height: 800 } });
    expect(doc.meta).toMatchObject({
      url: 'https://x.com/amy/status/1', author: { name: 'AMY', handle: 'amy' },
      createdAt: new Date(1798200000000).toISOString(), stats: { likes: 5, retweets: 2, replies: 1, bookmarks: 3, views: 110 },
    });
    expect(doc.truncated).toBeUndefined();
    const markdown = renderMarkdown(doc);
    expect(markdown).toContain('Fish & chips');
    expect(markdown.match(/!\[/g)).toHaveLength(2);
  });

  it('expands links, and hides only the one that stands for the media', () => {
    const url = { url: 'https://t.co/link', expanded_url: 'https://example.com/a', display_url: 'example.com/a', indices: [4, 21] };
    load(wrap(post('1', 'amy', 'See https://t.co/link https://t.co/media1', { url_entities: [url], media_entities2: [photo('A')] })));
    load(wrap(post('2', 'amy', 'See https://t.co/link', { url_entities: [url], media_entities2: [photo('A')] })));
    for (const id of ['1', '2']) {
      expect(resolveDocument(id, null)!.blocks[0]).toEqual({ type: 'paragraph', runs: [{ content: 'See ' }, { content: 'example.com/a', link: 'https://example.com/a' }] });
    }
  });

  it('joins partial copies of a post, in either order', () => {
    const full = wrap(post('1', 'amy', 'Watch https://t.co/v', { media_entities2: [{ ...video, video_info: videoInfo }] }));
    const partial = wrap(post('1', 'amy', 'Watch https://t.co/v', { media_entities2: [video], counts: { favorite_count: 6 } }));
    for (const order of [[full, partial], [partial, full]]) {
      clearCollected();
      load(...order);
      expect(resolveDocument('1', null)!.blocks[1]).toMatchObject({ media: {
        videoUrl: 'https://video.twimg.com/high.mp4', videoVariants: ['https://video.twimg.com/high.mp4', 'https://video.twimg.com/low.mp4'],
      } });
      expect(resolveDocument('1', null)!.meta.stats).toMatchObject({ bookmarks: 3 });
    }
  });

  it('keeps long posts whole, and says so when only the opening was sent', () => {
    const note = { is_expandable: true, note_tweet_results: { result: { text: 'The opening and the rest.', entity_set: { urls: [] }, richtext: { richtext_tags: [{ from_index: 4, to_index: 11, richtext_types: ['Bold'] }] } } } };
    load(wrap(post('1', 'amy', 'The opening…', { note_tweet: note })), wrap(post('2', 'amy', 'The opening…', { note_tweet: { is_expandable: true } })));
    expect(resolveDocument('1', null)!).toMatchObject({ blocks: [{ runs: [{ content: 'The ' }, { content: 'opening', bold: true }, { content: ' and the rest.' }] }] });
    expect(resolveDocument('1', null)!.truncated).toBeUndefined();
    expect(resolveDocument('2', null)!.truncated).toBe(true);
  });

  it('keeps quoted posts, link previews and polls', () => {
    const quoted = post('5', 'bob', 'Theirs https://t.co/q', { media_entities2: [photo('Q')] });
    load(wrap(post('1', 'amy', 'Mine', { quoted_tweet_results: { rest_id: '5', result: quoted } })));
    expect(resolveDocument('1', null)!.blocks[1]).toMatchObject({ type: 'tweet_ref', handle: 'bob', url: 'https://x.com/bob/status/5', text: 'Theirs', media: [{ remoteUrl: expect.stringContaining('/Q?') }] });
    // Named, but not sent: still worth a link.
    load(wrap(post('2', 'amy', 'Mine', { quoted_tweet_results: { rest_id: '404', result: null } })));
    expect(resolveDocument('2', null)!.blocks[1]).toMatchObject({ type: 'tweet_ref', url: 'https://x.com/i/status/404' });

    const value = (key: string, string_value: string) => ({ key, value: { string_value } });
    const card = { legacy: { name: 'summary', url: 'https://t.co/c', binding_values: [value('title', 'A title'), value('card_url', 'https://t.co/c')] } };
    load(wrap(post('3', 'amy', 'Read https://t.co/c', { card, url_entities: [{ url: 'https://t.co/c', expanded_url: 'https://example.com/c', indices: [5, 19] }] })));
    expect(resolveDocument('3', null)!.blocks[1]).toMatchObject({ type: 'card', title: 'A title', url: 'https://example.com/c' });
    const poll = { legacy: { name: 'poll2choice_text_only', binding_values: [value('choice1_label', 'Yes'), value('choice1_count', '3'), value('choice2_label', 'No'), value('choice2_count', '1')] } };
    load(wrap(post('4', 'amy', 'Vote', { card: poll })));
    expect(resolveDocument('4', null)!.blocks[1]).toEqual({ type: 'poll', choices: [{ label: 'Yes', count: 3 }, { label: 'No', count: 1 }] });
  });

  it('follows replies and threads', () => {
    const reply = (to: string, handle: string) => ({ reply_to_results: { rest_id: to }, reply_to_user_results: { result: { core: { screen_name: handle } } } });
    load([post('1', 'amy', 'one'), post('2', 'amy', 'two', reply('1', 'amy')), post('3', 'zoe', 'other', reply('2', 'amy')), post('9', 'zoe', 'answer', reply('8', 'gone'))]);
    expect(getThreadIds('1')).toEqual(['1', '2']);
    expect(resolveDocument('3', null)!.blocks[0]).toMatchObject({ type: 'tweet_ref', relation: 'reply', handle: 'amy', text: 'two' });
    expect(resolveDocument('9', null)!.blocks[0]).toMatchObject({ relation: 'reply', url: 'https://x.com/gone/status/8' });
  });

  it('never returns a post without content', () => {
    load({ data: { tweet: { __typename: 'Tweet', rest_id: '1', core: author('amy'), views: { count: '110240' } } } });
    expect(getTweetResult('1')).toBeUndefined();
    load(wrap(post('2', 'amy', '')));
    expect(resolveDocument('2', null)).toBeNull();
  });
});

describe("Articles from X's newer client", () => {
  beforeEach(() => clearCollected());
  const media = (id: string, info: any) => ({ media_id: id, media_info: info });
  const block = (text: string, type = 'unstyled', over: any = {}) => ({ key: text.slice(0, 5), text, type, data: {}, entity_ranges: [], inline_style_ranges: [], ...over });
  const atomic = (key: number) => block(' ', 'atomic', { entity_ranges: [{ key, length: 1, offset: 0 }] });
  const article = {
    rest_id: '50', title: 'Guide', preview_text: 'Once…',
    cover_media_results: { result: { media_info: { original_img_url: 'https://pbs.twimg.com/media/COVER.jpg', original_img_width: 1500, original_img_height: 600 } } },
    content_state: {
      blocks: [
        // Offsets count characters as people see them: 😀 is one here and two in JavaScript.
        block('😀 Bold and link', 'unstyled', { inline_style_ranges: [{ offset: 2, length: 4, style: 'Bold' }], entity_ranges: [{ key: 0, offset: 11, length: 4 }] }),
        block('Part one', 'header-two'), block('Item', 'unordered-list-item'), atomic(1), atomic(2), atomic(3),
      ],
      entity_map: [
        { key: '3', value: { type: 'MARKDOWN', data: { markdown: '```js\nrun();\n```' } } },
        { key: '0', value: { type: 'LINK', data: { url: 'https://example.com/' } } },
        { key: '1', value: { type: 'MEDIA', data: { media_items: [{ media_id: '900', media_category: 'DraftTweetImage' }] } } },
        { key: '2', value: { type: 'TWEET', data: { tweet_id: '5' } } },
      ],
    },
    media_entities: [media('900', { original_img_url: 'https://pbs.twimg.com/media/PIC.png', original_img_width: 10, original_img_height: 20 })],
  };
  const stub = post('1', 'amy', 'https://t.co/article', { article: { article_results: { result: { rest_id: '50', title: 'Guide', preview_text: 'Once…' } } } });
  // The body arrives by itself, and the id of the post is only on the wrapper.
  const body = { data: { tweet_result_by_rest_id: { rest_id: '1', result: { __typename: 'Tweet', id: 'x', core: author('amy'), article: { article_results: { result: article } } } } } };

  it('joins the body with the post, whichever comes first', () => {
    for (const order of [[wrap(stub), body], [body, wrap(stub)]]) {
      clearCollected();
      load(...order, wrap(post('5', 'bob', 'Embedded')));
      const doc = resolveDocument('1', null)!;
      expect(doc).toMatchObject({ kind: 'article', title: 'Guide', coverImage: { remoteUrl: expect.stringContaining('COVER') }, meta: { stats: { likes: 5 } } });
      expect(doc.truncated).toBeUndefined();
      expect(doc.blocks.map((b) => b.type)).toEqual(['paragraph', 'heading', 'list_item', 'image', 'tweet_ref', 'code']);
      expect(doc.blocks[0]).toEqual({ type: 'paragraph', runs: [{ content: '😀 ' }, { content: 'Bold', bold: true }, { content: ' and ' }, { content: 'link', link: 'https://example.com/' }] });
      expect(doc.blocks[3]).toMatchObject({ media: { remoteUrl: expect.stringContaining('PIC') } });
      expect(doc.blocks[4]).toMatchObject({ handle: 'bob', text: 'Embedded' });
    }
  });
  it('says that the body is missing when only the preview was sent', () => {
    load(wrap(stub));
    expect(resolveDocument('1', null)).toMatchObject({ kind: 'article', title: 'Guide', truncated: true });
  });
});
