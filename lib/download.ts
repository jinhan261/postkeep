import { browser } from 'wxt/browser';

export interface DownloadRequest { type: 'x-md:download'; filename: string; dataUrl: string; }
export interface DownloadResponse { ok: boolean; id?: number; error?: string; }

/** Convert a Blob to a data: URL (FileReader is available in the content script). */
export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result as string);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

/**
 * Download a file via the background service worker's chrome.downloads API.
 * Why not a content-script <a download> click: a page's per-site "automatic downloads"
 * content-setting silently blocks renderer-initiated downloads once several have fired,
 * and synthetic/after-await clicks lack a trusted user gesture. The downloads API is
 * governed by the extension's "downloads" permission instead, so it is reliable and
 * needs no user gesture.
 */
export async function downloadViaBackground(filename: string, blob: Blob): Promise<DownloadResponse> {
  const dataUrl = await blobToDataUrl(blob);
  try {
    const response = (await browser.runtime.sendMessage({ type: 'x-md:download', filename, dataUrl } as DownloadRequest)) as DownloadResponse | undefined;
    return response ?? { ok: false, error: 'no-response' };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}
