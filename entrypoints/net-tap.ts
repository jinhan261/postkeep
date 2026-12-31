import { TAG, WANTED } from '@/lib/bridge';

// Runs in the page's MAIN world. MUST NOT use any chrome.* API. MUST never throw
// in a way that breaks the page's own request handling.
export default defineUnlistedScript(() => {
  const post = (url: string, body: string) => {
    try { window.postMessage({ source: TAG, url, body }, window.location.origin); } catch {}
  };

  const origFetch = window.fetch;
  window.fetch = async function (...args: Parameters<typeof fetch>) {
    const res = await origFetch.apply(this, args as any);
    try {
      const input = args[0] as any;
      const url: string = typeof input === 'string' ? input : (input?.url ?? input?.href ?? '');
      if (url && WANTED.test(url)) {
        res.clone().text().then((b) => post(url, b)).catch(() => {});
      }
    } catch {}
    return res;
  };

  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (this: any, method: string, url: string, ...rest: any[]) {
    this.__xmdUrl = url;
    return (origOpen as any).call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (this: XMLHttpRequest, ...sendArgs: any[]) {
    this.addEventListener('load', () => {
      try {
        const url: string = (this as any).__xmdUrl ?? '';
        const canRead = this.responseType === '' || this.responseType === 'text';
        if (url && canRead && WANTED.test(url)) post(url, this.responseText);
      } catch {}
    });
    return origSend.apply(this, sendArgs as any);
  };
});
