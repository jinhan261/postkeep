import type { MediaRef } from './model';
import { isLongImage } from './render/slices';

/**
 * Rewrite any pbs.twimg.com /media/ URL to the original-resolution image,
 * PRESERVING the source format. pbs 404s if you request the wrong format
 * (e.g. forcing jpg on a png-origin image), so we derive the format from the
 * file extension X encodes in media_url_https, falling back to a ?format= query
 * param, then jpg.
 */
export function toOriginalImageUrl(url: string): string {
  const m = url.match(/pbs\.twimg\.com\/media\/([A-Za-z0-9_-]+)/);
  if (!m) return url;
  const extMatch = url.match(/\/media\/[A-Za-z0-9_-]+\.([A-Za-z0-9]+)/);
  const qMatch = url.match(/[?&]format=([A-Za-z0-9]+)/);
  const fmt = (extMatch && extMatch[1]) || (qMatch && qMatch[1]) || 'jpg';
  return `https://pbs.twimg.com/media/${m[1]}?format=${fmt}&name=orig`;
}

/**
 * The rendition to print. A4 text is 174 mm wide, about 2050 px at 300 dpi, which is what X's
 * `large` gives; bigger originals only make the PDF slow and heavy. Long images keep every pixel.
 */
export function printImageUrl({ remoteUrl, width, height }: MediaRef): string {
  if (!width || !height || Math.max(width, height) <= 2048 || isLongImage(width, height)) return remoteUrl;
  return remoteUrl.replace(/([?&])name=orig\b/, '$1name=large');
}

/** For an animated_gif/video poster thumbnail, request the best available still. */
export function posterForVideoThumb(url: string): string {
  if (!url.includes('pbs.twimg.com')) return url;
  const base = url.split('?')[0];
  return `${base}?format=jpg&name=orig`;
}

/**
 * Derive the playable .mp4 for an animated_gif from its poster thumbnail URL:
 * `pbs.twimg.com/tweet_video_thumb/<id>.jpg` → `video.twimg.com/tweet_video/<id>.mp4`.
 * Returns undefined for non-gif thumbnails.
 */
export function gifMp4FromThumb(url: string): string | undefined {
  const m = (url || '').match(/tweet_video_thumb\/([A-Za-z0-9_-]+)/);
  return m ? `https://video.twimg.com/tweet_video/${m[1]}.mp4` : undefined;
}

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png',
  'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif',
};

/** Map a Content-Type to a file extension (default jpg). */
export function extFromMime(mime: string): string {
  const m = mime.split(';')[0].trim().toLowerCase();
  return MIME_EXT[m] ?? 'jpg';
}

/** Derive a stable basename (no extension) from a pbs.twimg.com image URL. */
export function imageBasename(remoteUrl: string): string {
  const media = remoteUrl.match(/\/media\/([A-Za-z0-9_-]+)/);
  if (media) return media[1];
  const last = remoteUrl.split('?')[0].split('/').pop() ?? 'image';
  return last.replace(/\.[A-Za-z0-9]+$/, '') || 'image';
}
