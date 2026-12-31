export interface ImageData { bytes: Uint8Array<ArrayBuffer>; mime: string }
export type ImageFetcher = (url: string, signal?: AbortSignal) => Promise<ImageData | null>;

const IMAGE_HOST = 'pbs.twimg.com';
/** Allows requests from other origins, so Postkeep needs no host permission for it. */
const VIDEO_HOST = 'video.twimg.com';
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

/**
 * After this long, the speed of a download says whether it can finish in time. Many start slowly, for
 * example while the page plays the same video, so be patient; but not for more than an eighth of the time left.
 */
const JUDGE_SPEED_AFTER = 30_000;
/** The speed counts over the last one or two of these, so that a slow start is forgotten. */
const SPEED_WINDOW = 10_000;

export interface VideoOptions {
  /** Take a lower quality rather than exceed this many bytes. */
  maxBytes: number;
  /** When `signal` will fire (as in `Date.now()`): take a lower quality if this one would be too slow. */
  deadline?: number;
  signal?: AbortSignal;
  /** In bytes. `size` is 0 when X does not say how large the file is. */
  onProgress?: (received: number, size: number) => void;
  /** The best quality was not possible, and a lower one has arrived. */
  onLowerQuality?: () => void;
}
export type VideoFetcher = (variants: readonly string[], options: VideoOptions) => Promise<Blob | null>;

/** This quality does not fit, in bytes or in time; a lower one may. */
class DoesNotFit extends Error {}

/** Read a response as it arrives, calling `onData` for each piece. */
async function readVideo(response: Response, { maxBytes, deadline = Infinity, onProgress }: VideoOptions, onData: () => void): Promise<Blob> {
  const size = Number(response.headers.get('content-length') ?? 0);
  if (size > maxBytes) throw new DoesNotFit();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const started = Date.now();
  const patience = Math.min(JUDGE_SPEED_AFTER, (deadline - started) / 8);
  let since = { at: started, received: 0 };
  let next = since;
  let received = 0;
  const reader = response.body!.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    onData();
    received += value.byteLength;
    const now = Date.now();
    const tooSlow = now - started > patience && now + (now - since.at) / (received - since.received) * (size - received) > deadline;
    if (now - next.at > SPEED_WINDOW) { since = next; next = { at: now, received }; }
    if (received > maxBytes || tooSlow) throw new DoesNotFit();
    chunks.push(value as Uint8Array<ArrayBuffer>);
    onProgress?.(received, size);
  }
  if (size && received < size) throw new TypeError('incomplete');
  return new Blob(chunks, { type: 'video/mp4' });
}

/**
 * Fetch the best quality of an X video that fits. Retries temporary failures; returns null when
 * no quality fits or the video is unavailable. A slow download may take as long as `signal`
 * allows, but not stop: 30 seconds without data count as a failure.
 */
export async function fetchVideo(variants: readonly string[], options: VideoOptions): Promise<Blob | null> {
  const { signal } = options;
  const urls = variants.filter((url) => url.startsWith(`https://${VIDEO_HOST}/`));
  for (const [index, url] of urls.entries()) {
    // Nothing is lower than the last one, so let it try until the end.
    const limits = index === urls.length - 1 ? { ...options, deadline: undefined } : options;
    for (let attempt = 0; ; attempt += 1) {
      if (signal?.aborted) return null;
      const controller = new AbortController();
      const abort = () => controller.abort();
      let timer = setTimeout(abort, REQUEST_TIMEOUT);
      const restart = () => { clearTimeout(timer); timer = setTimeout(abort, REQUEST_TIMEOUT); };
      signal?.addEventListener('abort', abort);
      try {
        const response = await fetch(url, { credentials: 'omit', signal: controller.signal });
        if (response.ok) {
          const video = await readVideo(response, limits, restart);
          if (index) options.onLowerQuality?.();
          return video;
        }
        if (response.status < 500 && response.status !== 429) break; // this quality does not exist: try the next
      } catch (error) {
        if (error instanceof DoesNotFit) { abort(); break; }
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
      }
      if (attempt >= RETRY_DELAYS.length) return null;
      await wait(RETRY_DELAYS[attempt], signal);
    }
  }
  return null;
}
