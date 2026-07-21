import type { Document, Block, Inline } from '../model';
import { toOriginalImageUrl, gifMp4FromThumb } from '../images';

/**
 * DOM fallback: build a Document from the RENDERED page when the network tap captured
 * nothing usable (X serves already-viewed content from local cache with 0 network
 * requests). Lossy + coupled to X's current markup — the captured-JSON path is preferred.
 */

/** Parse X's action-bar aria-label ("168 回复、1169 次转帖、4571 喜欢、5941 书签、989087 次观看"). */
export function parseStatsLabel(label: string): { likes?: number; retweets?: number; replies?: number; bookmarks?: number; views?: number } {
  const pick = (re: RegExp) => {
    const m = (label || '').match(re);
    return m ? Number(m[1].replace(/[,，]/g, '')) : undefined;
  };
  // `[\s次条]*` skips the interstitial in zh like "1169 次转帖" / "989087 次观看".
  return {
    replies: pick(/([\d,，]+)[\s次条]*(?:回复|repl)/i),
    retweets: pick(/([\d,，]+)[\s次条]*(?:转帖|转推|repost|retweet)/i),
    likes: pick(/([\d,，]+)[\s次条]*(?:喜欢|like)/i),
    bookmarks: pick(/([\d,，]+)[\s次条]*(?:书签|bookmark)/i),
    views: pick(/([\d,，]+)[\s次条]*(?:观看|view)/i),
  };
}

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
      // animated_gif/video → keep the static poster as the frame + the playable .mp4.
      blocks.push({ type: 'image', media: { remoteUrl: toOriginalImageUrl(thumb), videoUrl: gifMp4FromThumb(thumb) } });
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
    if (!runs.length) continue;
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

/** Parse a Document from the rendered DOM of a tweet/article. Returns null if nothing usable. */
export function parseDomFallback(article: HTMLElement, id: string): Document | null {
  if (!article) return null;
  const time = article.querySelector('time')?.getAttribute('datetime');
  const createdAt = time && !Number.isNaN(Date.parse(time))
    ? new Date(time).toISOString()
    : new Date(Number((BigInt(id) >> 22n) + 1288834974657n)).toISOString();
  const handleFromLink = article.querySelector<HTMLAnchorElement>('a[href*="/status/"]')
    ?.getAttribute('href')?.match(/^\/([^/]+)\/status\//)?.[1] || '';
  const author = parseAuthor(article, handleFromLink);
  const meta = { id, url: `https://x.com/${author.handle}/status/${id}`, author, createdAt, stats: parseStats(article) };

  const rv = article.querySelector<HTMLElement>('[data-testid="twitterArticleRichTextView"]')
    || document.querySelector<HTMLElement>('[data-testid="twitterArticleRichTextView"]');
  if (rv) {
    const title = (article.querySelector<HTMLElement>('[data-testid="twitter-article-title"]')
      || document.querySelector<HTMLElement>('[data-testid="twitter-article-title"]'))?.innerText?.trim();
    const blocks = articleBlocks(rv);
    if (!blocks.length && !title) return null;
    return { kind: 'article', meta, title: title || undefined, blocks };
  }

  // tweet
  const blocks: Block[] = [];
  const textEl = article.querySelector<HTMLElement>('[data-testid="tweetText"]');
  if (textEl) { const runs = inlineRuns(textEl); if (runs.length) blocks.push({ type: 'paragraph', runs }); }
  const seen = new Set<string>();
  for (const img of article.querySelectorAll<HTMLImageElement>('[data-testid="tweetPhoto"] img')) {
    if (!/pbs\.twimg\.com/.test(img.src) || seen.has(img.src)) continue;
    seen.add(img.src);
    blocks.push({ type: 'image', media: { remoteUrl: toOriginalImageUrl(img.src), videoUrl: gifMp4FromThumb(img.src) } });
  }
  for (const vid of article.querySelectorAll<HTMLVideoElement>('video')) {
    const p = vid.poster;
    if (!p || !/pbs\.twimg\.com/.test(p) || seen.has(p)) continue;
    seen.add(p);
    blocks.push({ type: 'image', media: { remoteUrl: toOriginalImageUrl(p), videoUrl: gifMp4FromThumb(p) } });
  }
  if (!blocks.length && !author.handle) return null;
  return { kind: 'tweet', meta, blocks };
}
