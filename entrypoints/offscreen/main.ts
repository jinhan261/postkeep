import { browser } from 'wxt/browser';
import { getFolder, saveToFolder } from '@/lib/folder';
import type { BackgroundRequest, BundledFile, BundleResult, FolderResult, OffscreenRequest, ProgressMessage } from '@/lib/messages';
import { fetchImage, fetchVideo, timeLimit, MEDIA_TIME_LIMIT } from '@/lib/net';
import { buildMarkdownBundle, zipBundle } from '@/lib/bundle';

// Hidden page that builds download files. Working with Blobs here avoids passing large
// base64 strings between contexts, which Chrome caps at 64 MiB per message.

/** A download may still be reading its file (a save dialog can stay open), so keep it this long. */
const KEEP_FILE = 10 * 60_000;
/** Close the page, and free its memory, when nothing has needed it for this long. */
const CLOSE_AFTER = 30_000;

const jobs = new Map<string, AbortController>();
const files = new Map<string, { blob: Blob; timer: ReturnType<typeof setTimeout> }>();
let closing: ReturnType<typeof setTimeout> | undefined;

function closeWhenIdle(): void {
  clearTimeout(closing);
  if (!jobs.size && !files.size) closing = setTimeout(() => window.close(), CLOSE_AFTER);
}

function keep(blob: Blob): string {
  const url = URL.createObjectURL(blob);
  files.set(url, { blob, timer: setTimeout(() => release(url), KEEP_FILE) });
  return url;
}

function release(url: string): void {
  clearTimeout(files.get(url)?.timer);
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
    const { files: found, ...result } = await buildMarkdownBundle(request.doc, fetchImage, fetchVideo, {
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
    return { ...result, files: found.map(({ path, blob }) => ({ path, url: keep(blob) })) };
  } finally {
    limit.release();
    jobs.delete(jobId);
    closeWhenIdle();
  }
}

const blobs = (wanted: BundledFile[]) => wanted.map(({ path, url }) => ({ path, blob: files.get(url)!.blob }));

async function zip({ name, files: wanted }: Extract<OffscreenRequest, { type: 'xstash:offscreen-zip' }>): Promise<BundledFile> {
  return { path: `${name}.zip`, url: keep(await zipBundle({ name, files: blobs(wanted) })) };
}

async function save({ jobId, title, fallback, files: wanted }: Extract<OffscreenRequest, { type: 'xstash:offscreen-save' }>): Promise<FolderResult> {
  const folder = await getFolder();
  if (!folder) return {};
  const job = new AbortController();
  jobs.set(jobId, job);
  try {
    return { folder: folder.name, outcome: await saveToFolder(folder, { title, fallback, files: blobs(wanted) }, job.signal) };
  } finally { jobs.delete(jobId); }
}

browser.runtime.onMessage.addListener((message: OffscreenRequest | BackgroundRequest, _sender, sendResponse) => {
  if (message?.type === 'xstash:cancel') { jobs.get(message.jobId)?.abort(); return undefined; }
  if (message?.type === 'xstash:offscreen-release') { message.urls.forEach(release); return undefined; }
  const reply = message?.type === 'xstash:offscreen-bundle' ? bundle(message)
    : message?.type === 'xstash:offscreen-save' ? save(message)
      : message?.type === 'xstash:offscreen-zip' ? zip(message) : undefined;
  if (!reply) return undefined;
  reply.then(sendResponse, (error) => {
    console.error('[Postkeep] could not build or save the files', error);
    sendResponse(undefined);
  });
  return true;
});
