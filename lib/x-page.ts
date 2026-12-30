/**
 * Everything XStash knows about X's markup outside the text of a post: which elements are posts,
 * which post they show, and where their buttons are. Two web clients are in use. The older one
 * marks its elements with `data-testid`; the newer one (late 2026) dropped those and uses
 * `data-engagement-action`, `data-article-part` and `data-slot`. When buttons stop appearing
 * after an X redesign, look here first.
 */
import { extractStatusId } from './ids';
import { imageBasename } from './images';
import type { MediaRef } from './model';

const OLD_POST = 'article[data-testid="tweet"]';
/** A quoted post, or one embedded in an Article, in the newer client. */
export const EMBEDDED_POST = '[data-slot="embedded-tweet-frame"]';
const ACTIONS = '[data-engagement-action]';

/** True for a post drawn by the newer client. */
export const isNewMarkup = (post: HTMLElement): boolean => !post.matches(OLD_POST);

/** The elements in `post` that match, leaving out those inside a post quoted or embedded in it. */
export function ownElements<T extends HTMLElement>(post: HTMLElement, selector: string): T[] {
  return [...post.querySelectorAll<T>(selector)].filter((el) => {
    const embedded = el.parentElement?.closest(EMBEDDED_POST);
    return !embedded || embedded.contains(post);
  });
}

/** `/handle/status/123`, the address of a post itself rather than of its photos or likes. */
const isPermalink = (href: string) => /^\/[^/]+\/status\/\d+\/?$/.test(href);

/** The id of the post an element shows. */
export function postId(post: HTMLElement): string | null {
  // In the older client a quoted post's link can come first, so trust only the timestamp there.
  const time = post.querySelector('a[href*="/status/"] time')?.closest('a');
  if (time) return extractStatusId(time.getAttribute('href') ?? '');

  const links = ownElements<HTMLAnchorElement>(post, 'a[href*="/status/"]').map((a) => ({ a, href: a.getAttribute('href') ?? '' }));
  // Links to other posts, such as the source of a clip, carry another author's name.
  const author = postHandle(post)?.toLowerCase();
  const own = links.filter(({ href }) => isPermalink(href) && (!author || href.toLowerCase().startsWith(`/${author}/`)));
  const link = own.find(({ a }) => a.id.endsWith('-time')) ?? own[own.length - 1] ?? links[0];
  return link ? extractStatusId(link.href) : null;
}

/** The author's handle, without the @, as shown in the newer client. */
export function postHandle(post: HTMLElement): string | null {
  // A full-screen Article shows it as <bdi>, a post as <span dir="ltr">.
  for (const el of ownElements(post, 'span[dir="ltr"], bdi')) {
    const handle = el.textContent?.trim().match(/^@(\w+)$/)?.[1];
    if (handle) return handle;
  }
  return null;
}

export function shareButton(bar: HTMLElement): HTMLElement | null {
  const marked = bar.querySelector<HTMLElement>('[data-testid="share"], button[data-engagement-action="share"], [data-engagement-action="share"] button');
  if (marked) return marked;
  if (bar.querySelector(ACTIONS)) return null;
  // Some versions of the older client leave Share as the only button without a data-testid.
  return [...bar.querySelectorAll<HTMLButtonElement>('button')].reverse().find((b) => !b.getAttribute('data-testid')) ?? null;
}

const isActionBar = (group: HTMLElement): boolean => !!group.querySelector(
  '[data-testid="like"],[data-testid="unlike"],[data-testid="bookmark"],[data-testid="removeBookmark"],[data-testid="reply"],[data-engagement-action="reply"],[data-engagement-action="like"]',
) && !!shareButton(group);

/** The post's row of buttons. Article pages can have two; prefer the one the reader sees. */
export function actionBar(post: HTMLElement): HTMLElement | null {
  const viewport = window.innerHeight || 800;
  return ownElements(post, 'div[role="group"]')
    .filter(isActionBar)
    .map((group) => {
      const { top } = group.getBoundingClientRect();
      return { group, distance: top < 0 ? -top : Math.max(0, top - viewport) };
    })
    .sort((a, b) => a.distance - b.distance)[0]?.group ?? null;
}

/** Every post on the page, without the ones quoted or embedded in another. */
export function findPosts(scope: ParentNode = document): HTMLElement[] {
  return [...scope.querySelectorAll<HTMLElement>('article')].filter((el) =>
    el.matches(OLD_POST) || (!el.closest(EMBEDDED_POST) && !el.parentElement?.closest('article') && !!el.querySelector(ACTIONS)));
}

/**
 * The newer client's full-screen Article view and photo viewer show the page's post without an
 * <article> around it. Returns the part of the page that holds its button row, and the Article if there is one.
 */
export function findBarePost(): HTMLElement | null {
  const bar = [...document.querySelectorAll<HTMLElement>('div[role="group"]')]
    .find((group) => !group.closest('article') && !!group.querySelector(ACTIONS) && isActionBar(group));
  if (!bar) return null;
  let root = bar;
  if (document.querySelector('[data-article-part="body"]')) {
    while (root.parentElement && !root.querySelector('[data-article-part="body"]')) root = root.parentElement;
  } else if (bar.parentElement) root = bar.parentElement;
  return root;
}

/** The address under which the page already shows a picture or the still of a video, if it does. */
export function shownPicture(post: HTMLElement | null, media: MediaRef | undefined): string | undefined {
  if (!post || !media) return undefined;
  const name = imageBasename(media.remoteUrl);
  const isIt = (address: string) => address.startsWith('https://pbs.twimg.com/') && address.includes(name);
  return [...post.querySelectorAll('img')].map((img) => img.currentSrc || img.src).find(isIt)
    ?? [...post.querySelectorAll('video')].map((video) => video.poster).find(isIt);
}
