// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { parseDomFallback } from './dom-fallback';

const ID = '1900000000000000004';
const media = (name: string) => `<img src="https://pbs.twimg.com/media/${name}?format=jpg&name=large">`;
const post = (handle: string, id: string, inner: string) => `<article><div data-post-avatar><img alt="@${handle}" src="https://pbs.twimg.com/profile_images/1/${handle}.jpg"></div>
  <a href="/${handle}"><div dir="auto">${handle.toUpperCase()}</div></a><span dir="ltr">@${handle}</span>${inner}<a href="/${handle}/status/${id}">12月25日</a>
  <div role="group" aria-label="40 条回复、47 转帖、381 次点赞、148 次收藏、113248 次观看"><div data-engagement-action="reply"><button></button></div><button data-engagement-action="share"></button></div></article>`;
const embedded = (handle: string, id: string, inner: string) => `<div data-slot="embedded-tweet-frame" role="link"><a href="/${handle}/status/${id}"></a><div>${post(handle, id, inner)}</div></div>`;
const read = (html: string) => {
  document.body.innerHTML = html;
  return parseDomFallback(document.body.firstElementChild as HTMLElement, ID)!;
};

describe("reading the page of X's newer client", () => {
  it('reads a post with its photos, numbers and exact time', () => {
    const doc = read(post('amy', ID, `<div dir="auto" lang="zh"><span>第一段\n\n第二段 </span><a href="https://example.com/long/path">example.com/long…</a></div>${media('A')}${media('B')}`));
    expect(doc.blocks).toMatchObject([
      { type: 'paragraph', runs: [{ content: '第一段' }] },
      { type: 'paragraph', runs: [{ content: '第二段 ' }, { content: 'example.com/long…', link: 'https://example.com/long/path' }] },
      { type: 'image', media: { remoteUrl: 'https://pbs.twimg.com/media/A?format=jpg&name=orig' } },
      { type: 'image' },
    ]);
    expect(doc.meta).toMatchObject({
      url: `https://x.com/amy/status/${ID}`, author: { name: 'AMY', handle: 'amy' },
      createdAt: new Date(Number((BigInt(ID) >> 22n) + 1288834974657n)).toISOString(),
      stats: { replies: 40, retweets: 47, likes: 381, bookmarks: 148, views: 113248 },
    });
  });
  it('keeps a quoted post apart, with its own media', () => {
    const doc = read(post('amy', ID, `<div dir="auto" lang="en">Mine</div>${media('OWN')}${embedded('bob', '2', `<div dir="auto" lang="en">Theirs</div>${media('QUOTED')}`)}`));
    expect(doc.blocks.map((b) => b.type)).toEqual(['paragraph', 'image', 'tweet_ref']);
    expect(doc.blocks[2]).toMatchObject({ handle: 'bob', url: 'https://x.com/bob/status/2', text: 'Theirs', media: [{ remoteUrl: expect.stringContaining('QUOTED') }] });
  });
  it('says when a video or the rest of the text is missing', () => {
    const doc = read(post('amy', ID, '<div dir="auto" lang="en">Start<button lang="en">Show more</button></div><div role="group" aria-label="Video"><video poster="https://pbs.twimg.com/amplify_video_thumb/9/img/a.jpg"></video></div>'));
    expect(doc.truncated).toBe(true);
    expect(doc.blocks).toMatchObject([{ runs: [{ content: 'Start' }] }, { type: 'image' }, { type: 'unsupported', label: 'video' }]);
  });
  it('keeps link previews once', () => {
    const doc = read(post('amy', ID, '<div dir="auto" lang="en">Read</div><a href="https://t.co/c"><img src="https://pbs.twimg.com/card_img/1/x"><div dir="auto">A title</div></a><a href="https://t.co/c">From example.com</a>'));
    expect(doc.blocks.slice(1)).toEqual([{ type: 'card', url: 'https://t.co/c', title: 'A title' }]);
  });
  it('returns nothing for an element that shows no content', () => {
    expect(read(post('amy', ID, ''))).toBeNull();
  });
  it('reads a full-screen Article in order', () => {
    const doc = read(`<main><div data-article-part="cover">${media('COVER')}</div><h1 data-article-part="title">Guide</h1><div data-article-part="byline"><a href="/amy"><img src="https://pbs.twimg.com/profile_images/1/amy.jpg"><span data-article-share="name">Amy</span></a><span><bdi>@amy</bdi><time>Nov 24</time></span></div>
      <div data-article-part="body"><style>.x{}</style><div data-article-body-html><p>One <b><strong>bold</strong></b> <a href="https://example.com/" data-article-external-link>link</a></p><h2>Part</h2><ul><li>Item<ul><li>Inner</li></ul></li></ul>
      <figure><a href="/amy/article/1/media/2">${media('PIC')}</a></figure><pre>run();</pre></div>${embedded('bob', '2', '<div dir="auto" lang="en">Embedded <button>Show more</button></div>')}<div data-article-body-html><blockquote>End</blockquote><table></table></div></div></main>`);
    expect(doc).toMatchObject({ kind: 'article', title: 'Guide', coverImage: { remoteUrl: expect.stringContaining('COVER') }, meta: { url: `https://x.com/amy/status/${ID}`, author: { name: 'Amy', handle: 'amy' } } });
    expect(doc.blocks).toMatchObject([
      { type: 'paragraph', runs: [{ content: 'One ' }, { content: 'bold', bold: true }, { content: ' ' }, { content: 'link', link: 'https://example.com/' }] },
      { type: 'heading', level: 1 }, { type: 'list_item', depth: 0, runs: [{ content: 'Item' }] }, { type: 'list_item', depth: 1, runs: [{ content: 'Inner' }] },
      { type: 'image' }, { type: 'code', text: 'run();' }, { type: 'tweet_ref', handle: 'bob', text: 'Embedded…' }, { type: 'quote' }, { type: 'unsupported', label: 'table' },
    ]);
  });
});
