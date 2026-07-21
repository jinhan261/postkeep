import { browser } from 'wxt/browser';
import { arrayBufferToBase64 } from './bytes';

export interface FetchImageRequest { type: 'x-md:fetch-image'; url: string; }
export interface FetchImageResponse { ok: boolean; base64?: string; mime?: string; error?: string; }

/** Fetch an image's bytes by asking the background service worker (bypasses page CORS). */
export async function fetchImageViaBackground(url: string): Promise<{ base64: string; mime: string } | null> {
  try {
    const resp = (await browser.runtime.sendMessage({ type: 'x-md:fetch-image', url } as FetchImageRequest)) as FetchImageResponse | undefined;
    if (resp?.ok && resp.base64) return { base64: resp.base64, mime: resp.mime ?? 'image/jpeg' };
    console.warn('[XStash] image fetch not ok', url, JSON.stringify(resp));
    return null;
  } catch (e) {
    console.warn('[XStash] image fetch threw', url, String(e));
    return null;
  }
}

/** Run an image fetch in the service-worker context. Exported for the background handler. */
export async function fetchImageBytes(url: string): Promise<FetchImageResponse> {
  try {
    const res = await fetch(url, { credentials: 'omit' });
    if (!res.ok) return { ok: false, error: 'HTTP ' + res.status };
    const buf = await res.arrayBuffer();
    const mime = res.headers.get('content-type') ?? 'image/jpeg';
    return { ok: true, base64: arrayBufferToBase64(buf), mime };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}
