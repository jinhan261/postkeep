import { describe, it, expect } from 'vitest';
import { normalizeEntityMap, buildRuns, contentStateToBlocks } from './draftjs';

describe('normalizeEntityMap', () => {
  it('handles the array-of-{key,value} form (X live shape)', () => {
    const m = normalizeEntityMap([{ key: '0', value: { type: 'MEDIA', data: { x: 1 } } }]);
    expect(m.get('0')?.type).toBe('MEDIA');
  });
  it('handles a plain dict form', () => {
    const m = normalizeEntityMap({ 0: { type: 'LINK', data: { url: 'u' } } });
    expect(m.get('0')?.type).toBe('LINK');
  });
  it('handles an array of bare entities keyed by index', () => {
    const m = normalizeEntityMap([{ type: 'LINK', data: { url: 'u' } }]);
    expect(m.get('0')?.type).toBe('LINK');
  });
});

describe('buildRuns', () => {
  it('applies capitalized Bold/Italic by UTF-16 offset', () => {
    const runs = buildRuns(
      { text: 'ab承认失败cd', inlineStyleRanges: [{ offset: 2, length: 4, style: 'Bold' }], entityRanges: [] },
      new Map(),
    );
    expect(runs.map((r) => r.content).join('')).toBe('ab承认失败cd');
    const bolded = runs.filter((r) => r.bold).map((r) => r.content).join('');
    expect(bolded).toBe('承认失败');
  });
  it('applies LINK entity ranges as links', () => {
    const ents = new Map([['0', { type: 'LINK', data: { url: 'https://e.com' } }]]);
    const runs = buildRuns(
      { text: 'see here', inlineStyleRanges: [], entityRanges: [{ offset: 4, length: 4, key: 0 }] },
      ents,
    );
    expect(runs.find((r) => r.link)?.content).toBe('here');
    expect(runs.find((r) => r.link)?.link).toBe('https://e.com');
  });
});

describe('contentStateToBlocks', () => {
  const content = {
    blocks: [
      { type: 'header-two', text: 'Title', inlineStyleRanges: [], entityRanges: [] },
      { type: 'unstyled', text: 'para', inlineStyleRanges: [], entityRanges: [] },
      { type: 'unordered-list-item', text: 'item', depth: 0, inlineStyleRanges: [], entityRanges: [] },
      { type: 'atomic', text: ' ', inlineStyleRanges: [], entityRanges: [{ offset: 0, length: 1, key: 0 }] },
    ],
    entityMap: [{ key: '0', value: { type: 'MEDIA', data: { mediaItems: [{ mediaId: '123' }] } } }],
  };
  const mediaEntities = [{ media_id: '123', media_info: { original_img_url: 'https://pbs.twimg.com/media/abc.png', original_img_width: 10, original_img_height: 20 } }];
  const blocks = contentStateToBlocks(content, mediaEntities);
  it('maps header-two to heading level 2', () => {
    expect(blocks[0]).toMatchObject({ type: 'heading', level: 2 });
  });
  it('maps unstyled to paragraph and list item', () => {
    expect(blocks[1].type).toBe('paragraph');
    expect(blocks[2]).toMatchObject({ type: 'list_item', ordered: false, depth: 0 });
  });
  it('resolves an atomic block to an image via media_entities (orig-rewrite)', () => {
    const img = blocks.find((b) => b.type === 'image') as any;
    expect(img.media.remoteUrl).toBe('https://pbs.twimg.com/media/abc?format=png&name=orig');
    expect(img.media.width).toBe(10);
  });
  it('keeps consecutive code lines together with whitespace intact', () => {
    const parsed = contentStateToBlocks({
      blocks: [
        { type: 'code-block', text: 'GUI ──┐' },
        { type: 'code-block', text: '     ├── Engine ── Use Cases' },
        { type: 'code-block', text: 'CLI ──┘' },
      ],
    });
    expect(parsed).toEqual([{ type: 'code', text: 'GUI ──┐\n     ├── Engine ── Use Cases\nCLI ──┘' }]);
  });
  it('extracts a fenced code box from an atomic MARKDOWN entity', () => {
    const parsed = contentStateToBlocks({
      blocks: [
        { type: 'atomic', text: ' ', entityRanges: [{ offset: 0, length: 1, key: 7 }] },
      ],
      entityMap: [{
        key: 7,
        value: {
          type: 'MARKDOWN',
          mutability: 'Mutable',
          data: { markdown: '\n```plaintext\nGUI ──┐\n     ├── Engine ── Use Cases ── Domain / Infrastructure\nCLI ──┘\n```\n' },
        },
      }],
    });
    expect(parsed).toEqual([{
      type: 'code',
      text: 'GUI ──┐\n     ├── Engine ── Use Cases ── Domain / Infrastructure\nCLI ──┘',
    }]);
  });
});

describe('embedded Article content is never dropped silently', () => {
  const atomic = (value: any, media: any[] = [], lookup?: (id: string) => any) => contentStateToBlocks({
    blocks: [{ type: 'atomic', text: ' ', entityRanges: [{ offset: 0, length: 1, key: 0 }] }],
    entityMap: [{ key: '0', value }],
  }, media, lookup);
  const photo = (id: string) => ({ media_id: id, media_info: { original_img_url: `https://pbs.twimg.com/media/${id}.jpg` } });

  it('keeps every image of a group', () => {
    const blocks = atomic({ type: 'MEDIA', data: { mediaItems: [{ mediaId: 'a' }, { mediaId: 'b' }] } }, [photo('a'), photo('b')]);
    expect(blocks.map((b: any) => b.media.remoteUrl)).toEqual([
      'https://pbs.twimg.com/media/a?format=jpg&name=orig', 'https://pbs.twimg.com/media/b?format=jpg&name=orig',
    ]);
  });
  it('keeps a video as its still plus the best mp4', () => {
    const [block] = atomic({ type: 'MEDIA', data: { mediaItems: [{ mediaId: 'v' }] } }, [{ media_id: 'v', media_info: {
      preview_image: { original_img_url: 'https://pbs.twimg.com/amplify_video_thumb/v.jpg' },
      variants: [{ content_type: 'video/mp4', bit_rate: 1, url: 'low.mp4' }, { content_type: 'video/mp4', bit_rate: 9, url: 'high.mp4' }],
    } }]) as any[];
    expect(block.media.videoUrl).toBe('high.mp4');
  });
  it('keeps tables and embedded posts, with the text of posts already loaded', () => {
    expect(atomic({ type: 'MARKDOWN', data: { markdown: '| a |\n|---|\n| 1 |' } })).toEqual([{ type: 'markdown', text: '| a |\n|---|\n| 1 |' }]);
    expect(atomic({ type: 'TWEET', data: { tweetId: '5' } })).toEqual([{ type: 'tweet_ref', handle: '', url: 'https://x.com/i/status/5' }]);
    const loaded = { __typename: 'Tweet', rest_id: '5', core: { user_results: { result: { core: { screen_name: 'bob' } } } }, legacy: { full_text: 'hi' } };
    expect(atomic({ type: 'TWEET', data: { tweetId: '5' } }, [], () => loaded)).toEqual([{ type: 'tweet_ref', handle: 'bob', url: 'https://x.com/bob/status/5', text: 'hi' }]);
  });
  it('marks anything it does not understand', () => {
    expect(atomic({ type: 'SOMETHING_NEW', data: {} })).toEqual([{ type: 'unsupported', label: 'something_new' }]);
    expect(atomic({ type: 'MEDIA', data: { mediaItems: [{ mediaId: 'gone' }] } })).toEqual([{ type: 'unsupported', label: 'media' }]);
  });
});
