import { describe, it, expect } from 'vitest';
import fixture from '../../fixtures/single-tweet.json';
import expected from '../../fixtures/single-tweet.expected.json';
import { parseTweetPayload, replyReference } from './tweet';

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

describe('post text', () => {
  const user = (name: string, handle: string) => ({ user_results: { result: { core: { name, screen_name: handle } } } });
  const make = (text: string, over: any = {}, legacy: any = {}) => ({
    __typename: 'Tweet', rest_id: '1', core: user('Alice', 'alice'),
    legacy: { created_at: 'Fri Jan 02 03:04:05 +0000 2026', full_text: text, ...legacy }, ...over,
  });
  const parse = (result: any) => parseTweetPayload({ data: { tweetResult: { result } } }, '1')!;

  it('decodes entities, expands links and hides the link that stands for attached media', () => {
    const doc = parse(make('Tom &amp; Jerry &lt;3 &amp;lt; https://t.co/aaa https://t.co/img', {}, {
      entities: { urls: [{ url: 'https://t.co/aaa', expanded_url: 'https://example.com/long/path', display_url: 'example.com/long…' }] },
      extended_entities: { media: [{ type: 'photo', url: 'https://t.co/img', media_url_https: 'https://pbs.twimg.com/media/A.jpg' }] },
    }));
    expect(doc.blocks[0]).toEqual({ type: 'paragraph', runs: [
      { content: 'Tom & Jerry <3 &lt; ' },
      { content: 'example.com/long…', link: 'https://example.com/long/path' },
    ] });
    expect(doc.blocks).toHaveLength(2);
  });
  it('keeps bold and italic in long posts, across emoji and paragraphs', () => {
    const doc = parse(make('short…', { note_tweet: { note_tweet_results: { result: {
      text: '😀 Bold here\n\nplain italic',
      richtext: { richtext_tags: [
        { from_index: 2, to_index: 6, richtext_types: ['Bold'] },
        { from_index: 19, to_index: 25, richtext_types: ['Italic'] },
      ] },
    } } } }));
    expect(doc.blocks).toEqual([
      { type: 'paragraph', runs: [{ content: '😀 ' }, { content: 'Bold', bold: true }, { content: ' here' }] },
      { type: 'paragraph', runs: [{ content: 'plain ' }, { content: 'italic', italic: true }] },
    ]);
  });
  it('includes the text and images of a quoted post', () => {
    const quoted = {
      __typename: 'Tweet', rest_id: '2', core: user('Bob', 'bob'),
      legacy: { full_text: 'Quoted &amp; kept https://t.co/q', extended_entities: { media: [{ type: 'photo', url: 'https://t.co/q', media_url_https: 'https://pbs.twimg.com/media/Q.png' }] } },
    };
    const doc = parse(make('Look https://t.co/x', { quoted_status_result: { result: quoted } }, {
      quoted_status_id_str: '2', quoted_status_permalink: { url: 'https://t.co/x' },
    }));
    expect(doc.blocks).toEqual([
      { type: 'paragraph', runs: [{ content: 'Look' }] },
      expect.objectContaining({ type: 'tweet_ref', handle: 'bob', url: 'https://x.com/bob/status/2', text: 'Quoted & kept' }),
    ]);
    expect((doc.blocks[1] as any).media[0].remoteUrl).toContain('/media/Q?format=png');
  });
  it('describes the post being answered, with its text when it was captured', () => {
    const reply = make('@bob yes', {}, { in_reply_to_status_id_str: '2', in_reply_to_screen_name: 'bob' });
    const parent = { __typename: 'Tweet', rest_id: '2', core: user('Bob', 'bob'), legacy: { full_text: 'Shall we?' } };
    expect(replyReference(reply, () => parent)).toEqual({ type: 'tweet_ref', relation: 'reply', handle: 'bob', url: 'https://x.com/bob/status/2', text: 'Shall we?' });
    expect(replyReference(reply)).toEqual({ type: 'tweet_ref', relation: 'reply', handle: 'bob', url: 'https://x.com/bob/status/2' });
    expect(replyReference(make('hi'))).toBeNull();
  });
  it('lists every quality of a video, best first', () => {
    const variant = (bitrate: number) => ({ bitrate, content_type: 'video/mp4', url: `https://video.twimg.com/${bitrate}.mp4` });
    const doc = parse(make('v', {}, { extended_entities: { media: [{ type: 'video', url: 'https://t.co/v', media_url_https: 'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/a.jpg',
      video_info: { variants: [variant(256), { content_type: 'application/x-mpegURL', url: 'x.m3u8' }, variant(2176), variant(832)] } }] } }));
    const { media } = doc.blocks[1] as any;
    expect(media.videoUrl).toBe('https://video.twimg.com/2176.mp4');
    expect(media.videoVariants).toEqual([2176, 832, 256].map((n) => `https://video.twimg.com/${n}.mp4`));
  });
  it('still points at a quoted post that is unavailable', () => {
    const doc = parse(make('Look', {}, { quoted_status_id_str: '9' }));
    expect(doc.blocks[1]).toEqual({ type: 'tweet_ref', handle: '', url: 'https://x.com/i/status/9' });
  });
  it('exports polls and link cards', () => {
    const poll = parse(make('Vote', { card: { legacy: { name: 'poll2choice_text_only', binding_values: [
      { key: 'choice1_label', value: { string_value: 'Yes' } }, { key: 'choice1_count', value: { string_value: '7' } },
      { key: 'choice2_label', value: { string_value: 'No' } },
    ] } } }));
    expect(poll.blocks[1]).toEqual({ type: 'poll', choices: [{ label: 'Yes', count: 7 }, { label: 'No', count: undefined }] });
    const link = parse(make('Read https://t.co/c', { card: { legacy: { name: 'summary', binding_values: [
      { key: 'title', value: { string_value: 'A &amp; B' } }, { key: 'card_url', value: { string_value: 'https://t.co/c' } },
    ] } } }, { entities: { urls: [{ url: 'https://t.co/c', expanded_url: 'https://e.com/a', display_url: 'e.com/a' }] } }));
    expect(link.blocks).toEqual([
      { type: 'paragraph', runs: [{ content: 'Read' }] },
      { type: 'card', title: 'A & B', description: undefined, url: 'https://e.com/a' },
    ]);
  });
});
