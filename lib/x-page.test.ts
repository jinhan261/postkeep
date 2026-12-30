// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { actionBar, findBarePost, findPosts, postHandle, postId, shareButton } from './x-page';

/** Markup of the older client, whose elements carry a data-testid. */
const oldBar = (share = '<button data-testid="share"></button>') =>
  `<div role="group"><button data-testid="reply"></button><button data-testid="like"></button>${share}</div>`;
const oldPost = (inner: string) => `<article data-testid="tweet">${inner}</article>`;

/** Markup of the newer client. */
const newBar = (name = '') => `<div role="group" aria-label="1 条回复" id="bar${name}"><div data-engagement-action="reply"><button></button></div>
  <div data-engagement-action="like"><button></button></div><div><button data-engagement-action="bookmark"></button><button data-engagement-action="share"></button></div></div>`;
const newPost = (handle: string, id: string, inner = '') => `<article><a href="/${handle}">Name</a><span dir="ltr">@${handle}</span>${inner}
  <a href="/${handle}/status/${id}">12月25日</a><a href="/${handle}/status/${id}/photo/1"></a>${newBar(id)}</article>`;
const embedded = (handle: string, id: string) => `<div data-slot="embedded-tweet-frame"><a href="/${handle}/status/${id}"></a><div>${newPost(handle, id)}</div></div>`;

const place = (el: Element, top: number) => { el.getBoundingClientRect = () => ({ top }) as DOMRect; };

describe('older client', () => {
  it('reads the id from the timestamp, not from a quoted post before it', () => {
    document.body.innerHTML = oldPost(`<a href="/bob/status/2">quote</a><a href="/amy/status/1"><time></time></a>${oldBar()}`);
    expect(postId(findPosts()[0])).toBe('1');
  });
  it('prefers the button row the reader sees over a distant duplicate', () => {
    document.body.innerHTML = oldPost(oldBar() + oldBar());
    const [first, second] = document.querySelectorAll('[role="group"]');
    place(first, 9000);
    place(second, 100);
    expect(actionBar(findPosts()[0])).toBe(second);
  });
  it('finds Share when it is the only button without a data-testid', () => {
    document.body.innerHTML = oldPost(oldBar('<button id="unmarked"></button>'));
    expect(shareButton(actionBar(findPosts()[0])!)!.id).toBe('unmarked');
  });
});

describe('newer client', () => {
  beforeEach(() => { document.body.innerHTML = ''; });
  it('finds each post once and tells it apart from the one it quotes', () => {
    document.body.innerHTML = newPost('amy', '1', embedded('bob', '2')) + newPost('zoe', '3');
    const posts = findPosts();
    expect(posts.map(postId)).toEqual(['1', '3']);
    expect(posts.map(postHandle)).toEqual(['amy', 'zoe']);
    expect(actionBar(posts[0])!.id).toBe('bar1');
    expect(shareButton(actionBar(posts[0])!)!.dataset.engagementAction).toBe('share');
  });
  it('does not take a group that is not a button row, such as a video player', () => {
    document.body.innerHTML = '<article><div role="group" aria-label="视频"></div></article>';
    expect(findPosts()).toEqual([]);
  });
  it('finds the post of a full-screen Article, which has no <article> around it', () => {
    document.body.innerHTML = `<nav></nav><main><div><h1 data-article-part="title">T</h1>${newBar()}</div><div data-article-part="body">${embedded('bob', '2')}</div></main>`;
    const post = findBarePost()!;
    expect(post.querySelector('[data-article-part="body"]')).not.toBeNull();
    expect(actionBar(post)!.id).toBe('bar');
    expect(findPosts()).toEqual([]);
  });
  it('finds nothing to attach to on a page without posts', () => {
    document.body.innerHTML = newPost('amy', '1');
    expect(findBarePost()).toBeNull();
  });
});
