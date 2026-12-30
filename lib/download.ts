import { browser, type Browser } from 'wxt/browser';
import type { BackgroundRequest, BundleResult, DownloadResult, OffscreenRequest } from './messages';
import { renderMarkdown } from './render/markdown';

type DownloadRequest = Extract<BackgroundRequest, { type: 'xstash:download-markdown' }>;

const OFFSCREEN_PAGE = '/offscreen.html';
const SETTLE_TIMEOUT = 20_000;

let creating: Promise<void> | null = null;

/** The service worker has no URL.createObjectURL, so bundling happens in one shared hidden page. */
async function ensureOffscreen(): Promise<void> {
  creating ??= browser.offscreen
    .createDocument({
      url: OFFSCREEN_PAGE,
      reasons: ['BLOBS' as Browser.offscreen.Reason],
      justification: 'Bundle an exported post and its images into a file for download.',
    })
    .catch((error: unknown) => {
      if (!/single offscreen/i.test(String(error))) throw error; // already open: reuse it
    })
    .finally(() => { creating = null; });
  await creating;
}

/** Resolve once a download finishes, fails, or has clearly started (a save dialog may stay open). */
function settled(id: number): Promise<'complete' | 'cancelled' | 'failed' | 'pending'> {
  return new Promise((resolve) => {
    const finish = (state: 'complete' | 'cancelled' | 'failed' | 'pending') => {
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
    const timer = setTimeout(() => finish('pending'), SETTLE_TIMEOUT);
    browser.downloads.onChanged.addListener(onChanged);
    // A small file may already be done before the listener is attached.
    void browser.downloads.search({ id }).then(([item]) => inspect(item?.state, item?.error));
  });
}

async function save(url: string, filename: string, fallbackName: string): Promise<DownloadResult> {
  let id: number;
  try {
    id = await browser.downloads.download({ url, filename, saveAs: false });
  } catch (error) {
    if (/cancel/i.test(String(error))) return { ok: false, error: 'cancelled' };
    if (!/filename/i.test(String(error))) throw error;
    // Never lose an export over a name Chrome or the file system rejects.
    id = await browser.downloads.download({ url, filename: fallbackName, saveAs: false });
  }
  const state = await settled(id);
  if (state === 'cancelled' || state === 'failed') return { ok: false, error: state };
  return state === 'pending' ? { ok: true, id, pending: true } : { ok: true, id };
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
  const fallbackBase = `${doc.kind}-${doc.meta.id}`;
  let bundle: BundleResult | undefined;
  let inUse = false;
  try {
    bundle = await bundleOffscreen({ type: 'xstash:offscreen-bundle', jobId, doc, baseName, lang, frontmatter }, signal);
  } catch (error) {
    console.error('[XStash] bundling failed', error);
  }
  const file = bundle && 'url' in bundle ? bundle : undefined;

  try {
    if (signal?.aborted || (bundle && 'cancelled' in bundle)) return { ok: false, error: 'cancelled' };
    if (file) {
      const extension = file.filename.slice(file.filename.lastIndexOf('.'));
      const result = await save(file.url, file.filename, fallbackBase + extension);
      inUse = !!result.pending; // the hidden page lets go of it by itself later
      return { ...result, total: file.total, missing: file.missing, missingVideos: file.missingVideos };
    }
    // Bundling failed: the text is still worth saving, with images as links.
    const text = renderMarkdown(doc, { lang, frontmatter });
    const url = `data:text/markdown;charset=utf-8,${encodeURIComponent(text)}`;
    return { ...await save(url, `${baseName}.md`, `${fallbackBase}.md`), textOnly: true };
  } catch (error) {
    console.error('[XStash] download failed', error);
    return { ok: false, error: 'failed' };
  } finally {
    if (file && !inUse) {
      void browser.runtime.sendMessage({ type: 'xstash:offscreen-release', url: file.url } satisfies OffscreenRequest).catch(() => {});
    }
  }
}
