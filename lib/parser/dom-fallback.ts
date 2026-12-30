import type { Document, Block, Inline } from '../model';
import { toOriginalImageUrl, gifMp4FromThumb } from '../images';
import { isNewMarkup } from '../x-page';
import { parseNewPage } from './dom-new';
import { mediaBlocks, parseStatsLabel, postTextRuns, unsupported } from './dom-shared';
import { splitParagraphs } from './richtext';
import { statusUrl } from './shared';

/**
 * DOM fallback: build a Document from the RENDERED page when the network tap captured
 * nothing usable (X serves already-viewed content from local cache with 0 network
 * requests). Lossy + coupled to X's markup — the captured-JSON path is preferred. This file reads
 * X's older web client; `dom-new.ts` reads the one that replaces it.
 */

function parseStats(article: HTMLElement) {
  const g = [...article.querySelectorAll<HTMLElement>('div[role="group"]')]
    .find((x) => /\d/.test(x.getAttribute('aria-label') || ''));
  return parseStatsLabel(g?.getAttribute('aria-label') || '');
}

function parseAuthor(article: HTMLElement, fallbackHandle: string) {
  const text = (article.querySelector<HTMLElement>('[data-testid="User-Name"]')?.innerText || '')
    .replace(/\n/g, ' ').trim();
  const handle = text.match(/@(\w+)/)?.[1] || fallbackHandle;
  const name = text.split('@')[0].replace(/[·•]\s*$/, '').trim() || handle;
  const avatarUrl = article.querySelector<HTMLImageElement>('img[src*="profile_images"]')?.src;
  return { name, handle, avatarUrl };
}

const sig = (o: Inline) => `${o.bold}|${o.italic}|${o.link ?? ''}`;

/** A link preview can be rebuilt from the page; a poll or any other card is marked instead of vanishing. */
function cardBlock(card: HTMLElement): Block {
  const poll = card.matches('[data-testid="cardPoll"]') || card.querySelector('[data-testid="cardPoll"]');
  const link = poll ? null : [...card.querySelectorAll<HTMLAnchorElement>('a[href]')]
    .find((a) => /^https?:\/\//.test(a.getAttribute('href') ?? ''));
  if (!link) return unsupported(poll ? 'poll' : 'card');
  const title = (link.getAttribute('aria-label') || card.innerText || card.textContent || '').trim().split('\n')[0].trim();
  return { type: 'card', url: link.href, title: title || undefined };
}

/** Build inline runs from a rendered block, reading bold/italic from computed style and links from <a>. */
function inlineRuns(container: HTMLElement): Inline[] {
  const leaves = [...container.querySelectorAll<HTMLElement>('span[data-text="true"]')];
  const runs: Inline[] = [];
  let cur: Inline | null = null;
  if (leaves.length) {
    for (const leaf of leaves) {
      const content = leaf.textContent || '';
      if (!content) continue;
      const cs = getComputedStyle(leaf);
      const f: Inline = { content: '' };
      if (cs.fontWeight === 'bold' || Number(cs.fontWeight) >= 600) f.bold = true;
      if (cs.fontStyle === 'italic') f.italic = true;
      const a = leaf.closest('a[href]') as HTMLAnchorElement | null;
      if (a) f.link = a.href;
      if (!cur || sig(cur) !== sig(f)) { cur = { ...f, content }; runs.push(cur); }
      else cur.content += content;
    }
    return runs;
  }
  const text = (container.innerText || container.textContent || '').trim();
  return text ? [{ content: text }] : [];
}

export function isArticleCodeBlock(tagName: string, className: string, hasPreDescendant: boolean): boolean {
  return /^(PRE|CODE)$/i.test(tagName) || hasPreDescendant || /code[-_]?block/i.test(className);
}

function articleBlocks(rv: HTMLElement): Block[] {
  const blocks: Block[] = [];
  for (const b of rv.querySelectorAll<HTMLElement>('[data-block="true"]')) {
    const img = b.querySelector<HTMLImageElement>('img');
    const vid = b.querySelector<HTMLVideoElement>('video');
    const thumb = img && /pbs\.twimg\.com/.test(img.src) ? img.src
      : (vid?.poster && /pbs\.twimg\.com/.test(vid.poster) ? vid.poster : '');
    if (thumb) {
      blocks.push(...mediaBlocks(thumb));
      continue;
    }
    // Draft.js renders each block's [data-block] element AS its type tag (h2/blockquote/li/div).
    const tag = b.tagName;
    const cls = (b.className || '') + ' ' + ((b.firstElementChild as HTMLElement | null)?.className || '');
    const pre = tag === 'PRE' || tag === 'CODE' ? b : b.querySelector<HTMLElement>('pre');
    if (isArticleCodeBlock(tag, cls, !!pre)) {
      const code = (pre?.innerText || pre?.textContent || b.innerText || b.textContent || '')
        .replace(/\r\n?/g, '\n').replace(/\n$/, '');
      if (code) {
        const previous = blocks[blocks.length - 1];
        if (previous?.type === 'code') previous.text += `\n${code}`;
        else blocks.push({ type: 'code', text: code });
      }
      continue;
    }
    const runs = inlineRuns(b);
    if (!runs.length) {
      // Draft.js renders embeds as <figure> or <section>; an empty text block is only spacing.
      if (b.querySelector('hr')) blocks.push({ type: 'divider' });
      else if (/^(?:FIGURE|SECTION)$/.test(tag)) blocks.push(unsupported('embed'));
      continue;
    }
    if (tag === 'H1') blocks.push({ type: 'heading', level: 1, runs });
    else if (tag === 'H2') blocks.push({ type: 'heading', level: 2, runs });
    else if (/^H[3-6]$/.test(tag)) blocks.push({ type: 'heading', level: 3, runs });
    else if (tag === 'BLOCKQUOTE' || b.closest('blockquote')) blocks.push({ type: 'quote', runs });
    else if (tag === 'LI' || /unorderedListItem|orderedListItem/.test(cls)) {
      const ordered = !!b.closest('ol') || /orderedListItem/.test(cls);
      blocks.push({ type: 'list_item', ordered, depth: /depth1/.test(cls) ? 1 : 0, runs });
    } else blocks.push({ type: 'paragraph', runs });
  }
  return blocks;
}

/**
 * Parse a Document from the rendered DOM of a tweet/article. Returns null if nothing usable.
 * `isPagePost` is true when `id` is the post the page is about; only then may the page-level
 * Article body be used, so replies below an Article never inherit its text.
 */
export function parseDomFallback(article: HTMLElement, id: string, isPagePost = true): Document | null {
  if (!article) return null;
  if (isNewMarkup(article)) return parseNewPage(article, id);
  const time = article.querySelector('time')?.getAttribute('datetime');
  const createdAt = time && !Number.isNaN(Date.parse(time))
    ? new Date(time).toISOString()
    : new Date(Number((BigInt(id) >> 22n) + 1288834974657n)).toISOString();
  const handleFromLink = article.querySelector<HTMLAnchorElement>('a[href*="/status/"]')
    ?.getAttribute('href')?.match(/^\/([^/]+)\/status\//)?.[1] || '';
  const author = parseAuthor(article, handleFromLink);
  const meta = { id, url: statusUrl(author.handle, id), author, createdAt, stats: parseStats(article) };

  const rv = article.querySelector<HTMLElement>('[data-testid="twitterArticleRichTextView"]')
    || (isPagePost ? document.querySelector<HTMLElement>('[data-testid="twitterArticleRichTextView"]') : null);
  if (rv) {
    const title = (article.querySelector<HTMLElement>('[data-testid="twitter-article-title"]')
      || document.querySelector<HTMLElement>('[data-testid="twitter-article-title"]'))?.innerText?.trim();
    const blocks = articleBlocks(rv);
    if (!blocks.length && !title) return null;
    return { kind: 'article', meta, title: title || undefined, blocks };
  }

  // Post. A quoted post is rendered inside the same <article> as a role="link" card.
  const quote = article.querySelector<HTMLElement>('div[role="link"]:has([data-testid="User-Name"])');
  const own = <T extends HTMLElement>(selector: string): T[] =>
    [...article.querySelectorAll<T>(selector)].filter((el) => !quote?.contains(el));

  const textEl = own('[data-testid="tweetText"]')[0];
  const blocks: Block[] = textEl ? splitParagraphs(postTextRuns(textEl)) : [];
  const seen = new Set<string>();
  const addImage = (src: string | undefined) => {
    if (!src || !/pbs\.twimg\.com/.test(src) || seen.has(src)) return;
    seen.add(src);
    blocks.push(...mediaBlocks(src));
  };
  for (const img of own<HTMLImageElement>('[data-testid="tweetPhoto"] img')) addImage(img.src);
  for (const video of own<HTMLVideoElement>('video')) addImage(video.getAttribute('poster') ?? undefined);
  if (!seen.size && own('[data-testid="videoPlayer"]').length) blocks.push(unsupported('video'));

  const cards = own('[data-testid="card.wrapper"],[data-testid="cardPoll"]');
  for (const card of cards) {
    if (!cards.some((other) => other !== card && other.contains(card))) blocks.push(cardBlock(card));
  }

  if (quote) {
    const quotedAuthor = parseAuthor(quote, '');
    const quotedText = quote.querySelector<HTMLElement>('[data-testid="tweetText"]');
    const quotedImages = [...quote.querySelectorAll<HTMLImageElement>('[data-testid="tweetPhoto"] img')]
      .filter((img) => /pbs\.twimg\.com/.test(img.src))
      .map((img) => ({ remoteUrl: toOriginalImageUrl(img.src), videoUrl: gifMp4FromThumb(img.src) }));
    blocks.push({
      type: 'tweet_ref',
      handle: quotedAuthor.handle,
      url: quotedAuthor.handle ? `https://x.com/${quotedAuthor.handle}` : meta.url,
      ...(quotedText ? { text: postTextRuns(quotedText).map((r) => r.content).join('').trim() } : {}),
      ...(quotedImages.length ? { media: quotedImages } : {}),
    });
  }
  if (!blocks.length && !author.handle) return null;
  const truncated = own('[data-testid="tweet-text-show-more-link"]').length > 0;
  return { kind: 'tweet', meta, blocks, ...(truncated ? { truncated } : {}) };
}
