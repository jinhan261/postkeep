import { browser } from 'wxt/browser';
import type { BackgroundRequest, BundleResult, OffscreenRequest, ProgressMessage } from '@/lib/messages';
import { fetchImage, fetchVideo, timeLimit, MEDIA_TIME_LIMIT } from '@/lib/net';
import { buildMarkdownBundle } from '@/lib/zip';

// Hidden page that builds download files. Working with Blobs here avoids passing large
// base64 strings between contexts, which Chrome caps at 64 MiB per message.

/** A download may still be reading its file (a save dialog can stay open), so keep it this long. */
const KEEP_FILE = 10 * 60_000;
/** Close the page, and free its memory, when nothing has needed it for this long. */
const CLOSE_AFTER = 30_000;

const jobs = new Map<string, AbortController>();
const files = new Map<string, ReturnType<typeof setTimeout>>();
let closing: ReturnType<typeof setTimeout> | undefined;

function closeWhenIdle(): void {
  clearTimeout(closing);
  if (!jobs.size && !files.size) closing = setTimeout(() => window.close(), CLOSE_AFTER);
}

function release(url: string): void {
  clearTimeout(files.get(url));
  if (files.delete(url)) URL.revokeObjectURL(url);
  closeWhenIdle();
}

async function bundle(request: Extract<OffscreenRequest, { type: 'xstash:offscreen-bundle' }>): Promise<BundleResult> {
  const { jobId } = request;
  const job = new AbortController();
  const limit = timeLimit(MEDIA_TIME_LIMIT, job.signal);
  jobs.set(jobId, job);
  clearTimeout(closing);
  try {
    const { blob, ...result } = await buildMarkdownBundle(request.doc, fetchImage, fetchVideo, {
      baseName: request.baseName,
      lang: request.lang,
      frontmatter: request.frontmatter,
      signal: limit.signal,
      deadline: Date.now() + MEDIA_TIME_LIMIT,
      onProgress: (progress) => {
        void browser.runtime.sendMessage({ type: 'xstash:progress', jobId, ...progress } satisfies ProgressMessage).catch(() => {});
      },
    });
    if (job.signal.aborted) return { cancelled: true };
    const url = URL.createObjectURL(blob);
    files.set(url, setTimeout(() => release(url), KEEP_FILE));
    return { url, ...result };
  } finally {
    limit.release();
    jobs.delete(jobId);
    closeWhenIdle();
  }
}

browser.runtime.onMessage.addListener((message: OffscreenRequest | BackgroundRequest, _sender, sendResponse) => {
  if (message?.type === 'xstash:cancel') { jobs.get(message.jobId)?.abort(); return undefined; }
  if (message?.type === 'xstash:offscreen-release') { release(message.url); return undefined; }
  if (message?.type !== 'xstash:offscreen-bundle') return undefined;
  bundle(message).then(sendResponse, (error) => {
    console.error('[XStash] bundling failed', error);
    sendResponse(undefined);
  });
  return true;
});
