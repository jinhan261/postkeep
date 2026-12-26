export interface ImageData { bytes: Uint8Array<ArrayBuffer>; mime: string }
export type ImageFetcher = (url: string, signal?: AbortSignal) => Promise<ImageData | null>;

const IMAGE_HOST = 'pbs.twimg.com';
/** Chrome throttles extension requests that keep failing with 5xx, so back off instead of hammering. */
const RETRY_DELAYS = [800, 2500];
const REQUEST_TIMEOUT = 30_000;
const CONCURRENT_IMAGES = 6;
/** When nothing at all has arrived by now, X's image host is unreachable: stop asking for the rest. */
const GIVE_UP_AFTER = 45_000;
/**
 * Chrome ends a service-worker request after five minutes, and the export with it. Stop fetching
 * media before that, so whatever has arrived is still saved and the rest is reported as missing.
 */
export const MEDIA_TIME_LIMIT = 4 * 60_000;

/** Resolves after `ms`, or at once when `signal` fires. */
export const wait = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve) => {
  if (signal?.aborted) { resolve(); return; }
  const finish = () => { clearTimeout(timer); signal?.removeEventListener('abort', finish); resolve(); };
  const timer = setTimeout(finish, ms);
  signal?.addEventListener('abort', finish);
});

/** A signal that fires after `ms`, or together with `parent`. (AbortSignal.any needs Chrome 116.) */
export function timeLimit(ms: number, parent?: AbortSignal): { signal: AbortSignal; release: () => void } {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, ms);
  if (parent?.aborted) abort();
  else parent?.addEventListener('abort', abort);
  return {
    signal: controller.signal,
    release: () => { clearTimeout(timer); parent?.removeEventListener('abort', abort); },
  };
}

/** Run `task` over `items` with at most `limit` in flight. Results keep the input order. */
export async function mapPool<T, R>(items: readonly T[], limit: number, task: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await task(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** The requested image first, then other renditions of the same file. */
export function imageCandidates(url: string): string[] {
  if (/[?&]name=large\b/.test(url)) return [url, url.replace('name=large', 'name=orig')];
  if (!/[?&]name=orig\b/.test(url)) return [url];
  return [url, url.replace('name=orig', 'name=4096x4096'), url.replace('name=orig', 'name=large')];
}

/**
 * Fetch an X image from an extension context (offscreen page, PDF page or service worker).
 * Retries temporary failures; returns null when the image is really unavailable.
 */
export async function fetchImage(url: string, signal?: AbortSignal): Promise<ImageData | null> {
  let parsed: URL;
  try { parsed = new URL(url); } catch { return null; }
  if (parsed.protocol !== 'https:' || parsed.hostname !== IMAGE_HOST) return null;

  for (const candidate of imageCandidates(url)) {
    for (let attempt = 0; ; attempt += 1) {
      if (signal?.aborted) return null;
      const limit = timeLimit(REQUEST_TIMEOUT, signal);
      try {
        const response = await fetch(candidate, { credentials: 'omit', signal: limit.signal });
        if (response.ok) {
          const mime = (response.headers.get('content-type') ?? 'image/jpeg').split(';')[0].trim().toLowerCase();
          if (!mime.startsWith('image/') || mime === 'image/svg+xml') return null;
          return { bytes: new Uint8Array(await response.arrayBuffer()), mime };
        }
        if (response.status < 500 && response.status !== 429) break; // this rendition does not exist: try the next
      } catch { /* network error, timeout or throttling: retry */ } finally { limit.release(); }
      // The host is struggling, not the rendition; asking for other sizes would not help.
      if (attempt >= RETRY_DELAYS.length) return null;
      await wait(RETRY_DELAYS[attempt], signal);
    }
  }
  return null;
}

/** Fetch many images, a few at a time. Those that could not be loaded are absent from the result. */
export async function fetchImages(
  urls: readonly string[],
  fetcher: ImageFetcher,
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {},
): Promise<Map<string, ImageData>> {
  const found = new Map<string, ImageData>();
  const started = Date.now();
  let done = 0;
  onProgress?.(0, urls.length);
  await mapPool(urls, CONCURRENT_IMAGES, async (url) => {
    const unreachable = !found.size && done >= CONCURRENT_IMAGES && Date.now() - started > GIVE_UP_AFTER;
    const image = unreachable || signal?.aborted ? null : await fetcher(url, signal);
    if (image) found.set(url, image);
    done += 1;
    onProgress?.(done, urls.length);
  });
  return found;
}
