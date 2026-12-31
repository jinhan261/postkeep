import type { Block, Document, Inline } from '../model';
import { EMBEDDED_POST, ownElements, postHandle, postId } from '../x-page';
import { mediaBlocks, parseStatsLabel, postTextRuns, unsupported } from './dom-shared';
import { splitParagraphs } from './richtext';
import { statusUrl } from './shared';

/** Reads a post or Article from the page of X's newer web client (late 2026). See `dom-fallback.ts`. */

const TEXT = '[dir="auto"][lang]';
const STILLS = 'img[src*="pbs.twimg.com/media/"], video[poster*="pbs.twimg.com"], img[src*="_video_thumb/"]';

const stillOf = (el: HTMLElement): string => (el.tagName === 'VIDEO' ? el.getAttribute('poster') : (el as HTMLImageElement).src) ?? '';

/** Images and video stills, once each: a video that is not playing shows its still twice. */
function stills(elements: HTMLElement[]): string[] {
  const found = new Map<string, string>();
  for (const src of elements.map(stillOf)) {
    const file = src.split('?')[0];
    if (file && !found.has(file)) found.set(file, src);
  }
  return [...found.values()];
}

function authorOf(post: HTMLElement) {
  const handle = postHandle(post) ?? '';
  const name = ownElements(post, '[data-article-share="name"], div[dir="auto"]:not([lang])')[0]?.textContent?.trim();
  return { name: name || handle, handle, avatarUrl: ownElements<HTMLImageElement>(post, 'img[src*="profile_images"]')[0]?.src };
}

/** A post quoted in another one, or embedded in an Article. */
function embeddedPost(frame: HTMLElement): Block {
  const post = frame.querySelector<HTMLElement>('article') ?? frame;
  const handle = postHandle(post) ?? '';
  const href = frame.querySelector('a[href*="/status/"]')?.getAttribute('href') ?? '';
  const id = href.match(/\/status\/(\d+)/)?.[1] ?? postId(post);
  const text = post.querySelector<HTMLElement>(TEXT);
  const shown = text && postTextRuns(text).map((run) => run.content).join('').trim();
  const media = stills([...post.querySelectorAll<HTMLElement>(STILLS)])
    .flatMap((src) => mediaBlocks(src)).flatMap((block) => (block.type === 'image' ? [block.media] : []));
  return {
    type: 'tweet_ref',
    handle,
    url: id ? statusUrl(handle, id) : `https://x.com/${handle}`,
    // "Show more" means that X cut the text short.
    ...(shown ? { text: text.querySelector('button') ? `${shown}…` : shown } : {}),
    ...(media.length ? { media } : {}),
  };
}

/** Link previews: links to t.co outside the text. The picture and the caption are separate links to one address. */
function cards(post: HTMLElement): Block[] {
  const found = new Map<string, string | undefined>();
  for (const link of ownElements<HTMLAnchorElement>(post, 'a[href^="https://t.co/"]')) {
    if (link.closest(TEXT)) continue;
    const title = link.querySelector('[dir="auto"]')?.textContent?.trim() || undefined;
    found.set(link.href, found.get(link.href) ?? title);
  }
  return [...found].map(([url, title]) => ({ type: 'card', url, title }));
}

const STYLE: Record<string, keyof Inline> = {
  B: 'bold', STRONG: 'bold', I: 'italic', EM: 'italic', S: 'strike', DEL: 'strike', U: 'underline', CODE: 'code',
};

function richRuns(container: HTMLElement): Inline[] {
  const runs: Inline[] = [];
  const key = ({ content: _, ...style }: Inline) => JSON.stringify(style);
  (function walk(node: Node, style: Partial<Inline>) {
    for (const child of node.childNodes) {
      if (child.nodeType === 3 || (child as HTMLElement).tagName === 'BR') {
        const run: Inline = { ...style, content: child.nodeType === 3 ? child.textContent ?? '' : '\n' };
        const last = runs[runs.length - 1];
        if (last && key(last) === key(run)) last.content += run.content;
        else if (run.content) runs.push(run);
      } else if (child.nodeType === 1) {
        const el = child as HTMLElement;
        if (/^(?:UL|OL)$/.test(el.tagName)) continue; // a nested list becomes items of its own
        const flag = STYLE[el.tagName];
        walk(el, { ...style, ...(flag ? { [flag]: true } : {}), ...(el.tagName === 'A' ? { link: (el as HTMLAnchorElement).href } : {}) });
      }
    }
  })(container, {});
  return runs;
}

const hasText = (runs: Inline[]) => runs.some((run) => run.content.trim());

function listItems(list: HTMLElement, depth: 0 | 1): Block[] {
  return [...list.children].flatMap((child): Block[] => {
    const item = child as HTMLElement;
    if (/^(?:UL|OL)$/.test(item.tagName)) return listItems(item, 1);
    const runs = richRuns(item);
    const nested = [...item.querySelectorAll<HTMLElement>(':scope > ul, :scope > ol')].flatMap((inner) => listItems(inner, 1));
    return [...(hasText(runs) ? [{ type: 'list_item', ordered: list.tagName === 'OL', depth, runs } as Block] : []), ...nested];
  });
}

/** The body is plain HTML with posts, media, code and tables between its paragraphs. */
function articleBlocks(container: HTMLElement): Block[] {
  return [...container.children].flatMap((child): Block[] => {
    const el = child as HTMLElement;
    const tag = el.tagName;
    if (/^(?:STYLE|SCRIPT|BUTTON)$/.test(tag) || el.classList.contains('xstash-export-btn')) return [];
    if (el.matches(EMBEDDED_POST)) return [embeddedPost(el)];
    if (/^(?:UL|OL)$/.test(tag)) return listItems(el, 0);
    if (tag === 'HR') return [{ type: 'divider' }];
    if (tag === 'PRE') return [{ type: 'code', text: (el.textContent ?? '').replace(/\n$/, '') }];
    if (tag === 'TABLE') return [unsupported('table')];
    const heading = tag.match(/^H([1-6])$/);
    if (heading || tag === 'P' || tag === 'BLOCKQUOTE') {
      const runs = richRuns(el);
      if (!hasText(runs)) return [];
      // The title is the page's h1, so the Article's own top-level headings are h2.
      if (heading) return [{ type: 'heading', level: Math.min(3, Math.max(1, Number(heading[1]) - 1)) as 1 | 2 | 3, runs }];
      return [{ type: tag === 'P' ? 'paragraph' : 'quote', runs }];
    }
    if (tag === 'FIGURE' || tag === 'IMG' || tag === 'VIDEO') {
      const sources = stills(tag === 'FIGURE' ? [...el.querySelectorAll<HTMLElement>(STILLS)] : el.matches(STILLS) ? [el] : []);
      if (sources.length) return sources.flatMap(mediaBlocks);
      const inner = tag === 'FIGURE' ? articleBlocks(el) : [];
      return inner.length ? inner : [unsupported('media')];
    }
    if (el.children.length) return articleBlocks(el);
    return el.textContent?.trim() ? [{ type: 'paragraph', runs: [{ content: el.textContent }] }] : tag === 'IFRAME' ? [unsupported('embed')] : [];
  });
}

export function parseNewPage(post: HTMLElement, id: string): Document | null {
  const author = authorOf(post);
  const bar = ownElements(post, '[role="group"][aria-label]').find((el) => el.querySelector('[data-engagement-action]'));
  const meta = {
    id, url: statusUrl(author.handle, id), author,
    // The page shows only a localized date; the id holds the exact time.
    createdAt: new Date(Number((BigInt(id) >> 22n) + 1288834974657n)).toISOString(),
    stats: parseStatsLabel(bar?.getAttribute('aria-label') ?? ''),
  };

  const body = ownElements(post, '[data-article-part="body"]')[0];
  if (body) {
    const title = ownElements(post, '[data-article-part="title"]')[0]?.textContent?.trim();
    const cover = ownElements<HTMLImageElement>(post, '[data-article-part="cover"] img')[0]?.src;
    const image = cover ? mediaBlocks(cover)[0] : undefined;
    const blocks = articleBlocks(body);
    if (!blocks.length && !title) return null;
    return { kind: 'article', meta, title: title || undefined, ...(image?.type === 'image' ? { coverImage: image.media } : {}), blocks };
  }

  const text = ownElements(post, TEXT)[0];
  const blocks: Block[] = [
    ...(text ? splitParagraphs(postTextRuns(text)) : []),
    ...stills(ownElements(post, STILLS)).flatMap(mediaBlocks),
    ...cards(post),
    ...ownElements(post, EMBEDDED_POST).map(embeddedPost),
  ];
  if (!blocks.length) return null;
  return { kind: 'tweet', meta, blocks, ...(text?.querySelector('button') ? { truncated: true } : {}) };
}
