import { browser, type Browser } from 'wxt/browser';
import type { BackgroundRequest, BundledFile, BundledFiles, BundleResult, DownloadResult, FolderResult, OffscreenRequest } from './messages';
import { mapPool, wait } from './net';
import { renderMarkdown } from './render/markdown';

type DownloadRequest = Extract<BackgroundRequest, { type: 'xstash:download-markdown' }>;

const OFFSCREEN_PAGE = '/offscreen.html';
const SETTLE_TIMEOUT = 20_000;
/** How long someone may think about a save dialog. Chrome stops a service worker that is busy for five minutes. */
const DIALOG_TIMEOUT = 4 * 60_000;
const SAVES_AT_ONCE = 4;

let creating: Promise<void> | null = null;

/** The service worker has no URL.createObjectURL, so files are put together in one shared hidden page. */
async function ensureOffscreen(): Promise<void> {
  creating ??= browser.offscreen
    .createDocument({
      url: OFFSCREEN_PAGE,
      reasons: ['BLOBS' as Browser.offscreen.Reason],
      justification: 'Hold the files of an exported post while they are downloaded.',
    })
    .catch((error: unknown) => {
      if (!/single offscreen/i.test(String(error))) throw error; // already open: reuse it
    })
    .finally(() => { creating = null; });
  await creating;
}

type Settled = 'complete' | 'cancelled' | 'failed' | 'pending';

/** Resolve once a download finishes, fails, or has clearly started (a save dialog may stay open). */
function settled(id: number, timeout = SETTLE_TIMEOUT): Promise<Settled> {
  return new Promise((resolve) => {
    const finish = (state: Settled) => {
      browser.downloads.onChanged.removeListener(onChanged);
      clearTimeout(timer);
      resolve(state);
    };
    const inspect = (state?: string, error?: string) => {
      if (state === 'complete') finish('complete');
      else if (state === 'interrupted') finish(error === 'USER_CANCELED' ? 'cancelled' : 'failed');
    };
    const onChanged = (delta: Browser.downloads.DownloadDelta) => {
      if (delta.id === id) inspect(delta.state?.current, delta.error?.current);
    };
    const timer = setTimeout(() => finish('pending'), timeout);
    browser.downloads.onChanged.addListener(onChanged);
    // It may have finished before the listener was attached.
    void browser.downloads.search({ id }).then(([item]) => inspect(item?.state, item?.error));
  });
}

const download = (url: string, filename: string, conflictAction: 'uniquify' | 'overwrite' = 'uniquify') =>
  browser.downloads.download({ url, filename, conflictAction, saveAs: false });

/** Run `start` with the export's name. Never lose an export over a name Chrome or the file system rejects. */
async function withName<T>(name: string, fallback: string, start: (name: string) => Promise<T>): Promise<T> {
  try { return await start(name); } catch (error) {
    if (!/filename/i.test(String(error))) throw error;
    return start(fallback);
  }
}

async function result(id: number): Promise<DownloadResult> {
  const state = await settled(id);
  if (state === 'cancelled' || state === 'failed') return { ok: false, error: state };
  return state === 'pending' ? { ok: true, id, pending: true } : { ok: true, id };
}

/** With “Ask where to save each file” on, a download has no place on the disk until the user has answered. */
async function isAsking(id: number): Promise<boolean> {
  for (let tries = 0; tries < 10; tries += 1) {
    const [item] = await browser.downloads.search({ id });
    if (!item || item.filename || item.state !== 'in_progress') return false;
    await wait(100);
  }
  return true;
}

/** Take back a file of an export that did not work out. */
async function discard(id: number): Promise<void> {
  await browser.downloads.cancel(id).catch(() => {});
  await browser.downloads.removeFile(id).catch(() => {}); // it was never finished, or is gone already
  await browser.downloads.erase({ id }).catch(() => {});
}

/** One file with everything in it, so that Chrome asks only once. */
async function saveZip(bundle: BundledFiles, fallback: string): Promise<DownloadResult & { url?: string }> {
  const zip: BundledFile | undefined = await browser.runtime.sendMessage({ type: 'xstash:offscreen-zip', name: bundle.name, files: bundle.files } satisfies OffscreenRequest);
  if (!zip) return { ok: false, error: 'failed' };
  const id = await withName(bundle.name, fallback, (name) => download(zip.url, `${name}.zip`));
  // Remember the answer for next time; Chrome does not tell extensions about this setting.
  await browser.storage.local.set({ asksWhere: await isAsking(id) });
  return { ...await result(id), zipped: true, url: zip.url };
}

/**
 * Save the text and its media as a folder in the downloads folder. The text goes first: it shows whether
 * an earlier export has the folder already, and whether Chrome would ask about every single file.
 */
async function saveFolder(bundle: BundledFiles, fallback: string, signal?: AbortSignal): Promise<DownloadResult & { url?: string }> {
  if ((await browser.storage.local.get('asksWhere')).asksWhere) return saveZip(bundle, fallback);
  const [text, ...media] = bundle.files;
  let folder = '';
  let textName = '';
  let id = 0;
  for (let copy = 1; ; copy += 1) {
    id = await withName(bundle.name, fallback, (name) => {
      folder = copy === 1 ? name : `${name} ${copy}`;
      textName = `${name}.md`;
      return download(text.url, `${folder}/${textName}`);
    });
    const asking = await isAsking(id);
    const state = await settled(id, asking ? DIALOG_TIMEOUT : SETTLE_TIMEOUT);
    if (state !== 'complete') { await discard(id); return { ok: false, error: state === 'cancelled' ? state : 'failed' }; }
    if (asking) { await discard(id); return saveZip(bundle, fallback); }
    // Chrome numbers a file that would replace another one. Never mix two exports: leave that folder alone and start a new one.
    const [saved] = await browser.downloads.search({ id });
    // Without an entry (the list was just cleared) the name cannot be checked; the file itself is there.
    const savedName = saved?.filename.split(/[\\/]/).pop() ?? textName;
    if (!/ \(\d+\)\.md$/.test(savedName) || savedName.normalize() === textName.normalize()) break;
    await discard(id);
    if (copy === 50) return saveZip(bundle, fallback);
  }

  const ids: number[] = [];
  const states: Settled[] = [];
  await mapPool(media, SAVES_AT_ONCE, async ({ url, path }) => {
    if (signal?.aborted || states.some((state) => state === 'cancelled' || state === 'failed')) return;
    // File names from X are unique, so a file with this name is this file.
    const file = await download(url, `${folder}/${path}`, 'overwrite').catch(() => 0);
    if (!file) { states.push('failed'); return; }
    ids.push(file);
    states.push(await settled(file));
  });
  const problem = signal?.aborted ? 'cancelled' : (['cancelled', 'failed'] as const).find((state) => states.includes(state));
  if (problem) {
    await Promise.all([id, ...ids].map(discard));
    return { ok: false, error: problem };
  }
  if (states.includes('pending')) return { ok: true, id, pending: true };
  // One line for the whole export in Chrome's list of downloads. The files stay.
  await Promise.all(ids.map((file) => browser.downloads.erase({ id: file }).catch(() => {})));
  return { ok: true, id };
}

async function bundleOffscreen(request: OffscreenRequest, signal?: AbortSignal): Promise<BundleResult | undefined> {
  const attempt = async (): Promise<BundleResult | undefined> => {
    await ensureOffscreen();
    // Cancelled before the hidden page could hear about it.
    return signal?.aborted ? { cancelled: true } : browser.runtime.sendMessage(request);
  };
  // The hidden page closes itself when idle; if it did so just now, open it again.
  return attempt().catch(attempt);
}

export async function downloadMarkdown({ jobId, doc, baseName, lang, frontmatter }: DownloadRequest, signal?: AbortSignal): Promise<DownloadResult> {
  const fallback = `${doc.kind}-${doc.meta.id}`;
  let bundle: BundleResult | undefined;
  try {
    bundle = await bundleOffscreen({ type: 'xstash:offscreen-bundle', jobId, doc, baseName, lang, frontmatter }, signal);
  } catch (error) {
    console.error('[Postkeep] bundling failed', error);
  }
  const found = bundle && 'files' in bundle ? bundle : undefined;
  const urls = found?.files.map(({ url }) => url) ?? [];
  let inUse = false;

  try {
    if (signal?.aborted || (bundle && 'cancelled' in bundle)) return { ok: false, error: 'cancelled' };
    if (found) {
      const { total, missing, missingVideos, lowerVideos } = found;
      const counts = { total, missing, missingVideos, lowerVideos };
      // The folder the user chose comes first. Whatever goes wrong there, the post still gets to the downloads folder.
      const own: FolderResult | undefined = await browser.runtime.sendMessage({ type: 'xstash:offscreen-save', jobId, title: found.name, fallback, files: found.files } satisfies OffscreenRequest);
      if (own?.outcome === 'cancelled' || (signal?.aborted && own?.outcome !== 'saved')) return { ok: false, error: 'cancelled' };
      if (own?.outcome === 'saved') return { ok: true, folder: own.folder, ...counts };
      const { url, ...saved } = found.files.length > 1
        ? await saveFolder(found, fallback, signal)
        : { ...await result(await withName(found.name, fallback, (name) => download(urls[0], `${name}.md`))), url: undefined };
      if (url) urls.push(url);
      inUse = !!saved.pending; // the hidden page lets go of the files by itself later
      return { ...saved, ...counts, ...(own?.outcome ? { folder: own.folder, folderProblem: own.outcome } : {}) };
    }
    // Bundling failed: the text is still worth saving, with images as links.
    const text = `data:text/markdown;charset=utf-8,${encodeURIComponent(renderMarkdown(doc, { lang, frontmatter }))}`;
    return { ...await result(await withName(baseName, fallback, (name) => download(text, `${name}.md`))), textOnly: true };
  } catch (error) {
    if (/cancel/i.test(String(error))) return { ok: false, error: 'cancelled' };
    console.error('[Postkeep] download failed', error);
    return { ok: false, error: 'failed' };
  } finally {
    if (urls.length && !inUse) {
      void browser.runtime.sendMessage({ type: 'xstash:offscreen-release', urls } satisfies OffscreenRequest).catch(() => {});
    }
  }
}
