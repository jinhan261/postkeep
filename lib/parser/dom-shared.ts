import type { Block, Inline } from '../model';
import { gifMp4FromThumb, posterForVideoThumb, toOriginalImageUrl } from '../images';

// Reading a rendered page: the parts that are the same in both of X's web clients.

/**
 * Parse X's action-bar aria-label: "168 回复、1169 次转帖、4571 喜欢、5941 书签、989087 次观看", or in the
 * newer client "40 条回复、47 转帖、381 次点赞、148 次收藏、113248 次观看".
 */
export function parseStatsLabel(label: string): { likes?: number; retweets?: number; replies?: number; bookmarks?: number; views?: number } {
  const pick = (re: RegExp) => {
    const m = (label || '').match(re);
    return m ? Number(m[1].replace(/[,，]/g, '')) : undefined;
  };
  // `[\s次条]*` skips the interstitial in zh like "1169 次转帖" / "989087 次观看".
  return {
    replies: pick(/([\d,，]+)[\s次条]*(?:回复|repl)/i),
    retweets: pick(/([\d,，]+)[\s次条]*(?:转帖|转推|repost|retweet)/i),
    likes: pick(/([\d,，]+)[\s次条]*(?:喜欢|点赞|like)/i),
    bookmarks: pick(/([\d,，]+)[\s次条]*(?:书签|收藏|bookmark)/i),
    views: pick(/([\d,，]+)[\s次条]*(?:观看|view)/i),
  };
}

export const unsupported = (label: string): Block => ({ type: 'unsupported', label });

/**
 * An image, GIF or video from its still. The page only reveals a playable address for GIFs, so a
 * video keeps its still and says that the video itself is missing.
 */
export function mediaBlocks(still: string): Block[] {
  const videoUrl = gifMp4FromThumb(still);
  const remoteUrl = /_video_thumb\//.test(still) ? posterForVideoThumb(still) : toOriginalImageUrl(still);
  const image: Block = { type: 'image', media: { remoteUrl, videoUrl } };
  return /\/(?:amplify_video|ext_tw_video)_thumb\//.test(still) ? [image, unsupported('video')] : [image];
}

/** X shortens link text visually but keeps the full address in hidden spans. */
function linkFrom(a: HTMLAnchorElement): Inline {
  const shown = a.textContent ?? '';
  // The newer client shows "example.com/long…" and puts the whole address in the link itself.
  if (/…$/.test(shown) && !/^(?:https?:|[@#$])/.test(shown)) return { content: shown, link: a.href };
  const label = shown.replace(/…$/, '');
  if (/^https?:\/\//.test(label)) return { content: label.replace(/^https?:\/\/(www\.)?/, ''), link: label };
  return /^[@#$]/.test(label) ? { content: label } : { content: label, link: a.href };
}

/** Post text mixes text nodes, links and emoji images; innerText alone loses the last two. */
export function postTextRuns(container: HTMLElement): Inline[] {
  const runs: Inline[] = [];
  const add = (run: Inline) => {
    if (!run.content) return;
    const last = runs[runs.length - 1];
    if (last && last.link === run.link) last.content += run.content;
    else runs.push(run);
  };
  (function walk(node: Node) {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) { add({ content: child.textContent ?? '' }); continue; }
      if (child.nodeType !== 1) continue;
      const el = child as HTMLElement;
      if (el.tagName === 'A') add(linkFrom(el as HTMLAnchorElement));
      else if (el.tagName === 'IMG') add({ content: (el as HTMLImageElement).alt });
      else if (el.tagName === 'BR') add({ content: '\n' });
      else if (el.tagName === 'BUTTON') continue; // "Show more"
      else walk(el);
    }
  })(container);
  return runs;
}
