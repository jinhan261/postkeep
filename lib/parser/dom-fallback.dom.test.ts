// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { parseDomFallback } from './dom-fallback';

const article = (inner: string) => {
  document.body.innerHTML = `<article data-testid="tweet"><div data-testid="User-Name">Alice @alice</div>${inner}
    <a href="/alice/status/1"><time datetime="2026-01-02T03:04:05.000Z"></time></a></article>`;
  return document.querySelector('article') as HTMLElement;
};

describe('parseDomFallback on a post', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('keeps emoji images and full link addresses', () => {
    const doc = parseDomFallback(article(`<div data-testid="tweetText"><span>Hi </span><img alt="😀"><span> see </span><a href="https://t.co/x"><span>https://</span>example.com/long<span>/path</span><span>…</span></a></div>`), '1')!;
    expect(doc.blocks).toEqual([{ type: 'paragraph', runs: [
      { content: 'Hi 😀 see ' },
      { content: 'example.com/long/path', link: 'https://example.com/long/path' },
    ] }]);
    expect(doc.truncated).toBeUndefined();
  });

  it('reports text that X has cut off', () => {
    const doc = parseDomFallback(article('<div data-testid="tweetText">Start</div><button data-testid="tweet-text-show-more-link">Show more</button>'), '1')!;
    expect(doc.truncated).toBe(true);
  });

  it('keeps the quoted post apart from the post itself', () => {
    const photo = (id: string) => `<div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/${id}?format=jpg&name=small"></div>`;
    const doc = parseDomFallback(article(`<div data-testid="tweetText">Mine</div>${photo('OWN')}
      <div role="link"><div data-testid="User-Name">Bob @bob</div><div data-testid="tweetText">Theirs</div>${photo('QUOTED')}</div>`), '1')!;
    expect(doc.blocks.map((b) => b.type)).toEqual(['paragraph', 'image', 'tweet_ref']);
    expect((doc.blocks[1] as any).media.remoteUrl).toContain('OWN');
    expect(doc.blocks[2]).toMatchObject({ handle: 'bob', text: 'Theirs' });
  });

  it('marks what it cannot rebuild instead of dropping it', () => {
    const poll = parseDomFallback(article('<div data-testid="tweetText">Vote</div><div data-testid="card.wrapper"><div data-testid="cardPoll">Yes 60%</div></div>'), '1')!;
    expect(poll.blocks.slice(1)).toEqual([{ type: 'unsupported', label: 'poll' }]);
    const video = parseDomFallback(article('<div data-testid="tweetText">Watch</div><div data-testid="videoPlayer"><video poster="https://pbs.twimg.com/ext_tw_video_thumb/9/pu/img/a.jpg"></video></div>'), '1')!;
    expect(video.blocks.slice(1).map((b) => b.type)).toEqual(['image', 'unsupported']);
    const blank = parseDomFallback(article('<div data-testid="tweetText">Watch</div><div data-testid="videoPlayer"></div>'), '1')!;
    expect(blank.blocks.slice(1)).toEqual([{ type: 'unsupported', label: 'video' }]);
  });
  it('keeps link previews and the images of a quoted post', () => {
    const card = parseDomFallback(article('<div data-testid="tweetText">Read</div><div data-testid="card.wrapper"><a href="https://t.co/abc" aria-label="example.com A title"></a></div>'), '1')!;
    expect(card.blocks[1]).toEqual({ type: 'card', url: 'https://t.co/abc', title: 'example.com A title' });
    const quote = parseDomFallback(article('<div data-testid="tweetText">Mine</div><div role="link"><div data-testid="User-Name">Bob @bob</div><div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/Q?format=png&name=small"></div></div>'), '1')!;
    expect((quote.blocks[1] as any).media[0].remoteUrl).toBe('https://pbs.twimg.com/media/Q?format=png&name=orig');
  });
  it('marks embeds inside an Article body but not its blank lines', () => {
    const body = article('');
    body.insertAdjacentHTML('beforeend', '<div data-testid="twitterArticleRichTextView"><div data-block="true"><span data-text="true">Text</span></div><div data-block="true"><br></div><section data-block="true"><iframe></iframe></section></div>');
    expect(parseDomFallback(body, '1')!.blocks.map((b) => b.type)).toEqual(['paragraph', 'unsupported']);
  });

  it('does not give a reply the text of the Article it sits below', () => {
    const reply = article('<div data-testid="tweetText">Nice read</div>');
    document.body.insertAdjacentHTML('beforeend', '<div data-testid="twitterArticleRichTextView"><div data-block="true"><span data-text="true">Article body</span></div></div>');
    expect(parseDomFallback(reply, '1', false)!.kind).toBe('tweet');
    expect(parseDomFallback(reply, '1', true)!.kind).toBe('article');
  });
});
