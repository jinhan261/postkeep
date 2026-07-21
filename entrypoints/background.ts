import { browser } from 'wxt/browser';
import { fetchImageBytes } from '@/lib/messaging';
import type { DownloadResponse } from '@/lib/download';
import { runNotionExport, validateNotionConnection } from '@/lib/notion/client';
import type { Document } from '@/lib/model';
import { hasPrivacyConsent, restrictLocalSettingsAccess } from '@/lib/settings';

export default defineBackground(() => {
  void restrictLocalSettingsAccess();

  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason !== 'install' && reason !== 'update') return;
    void hasPrivacyConsent().then((consented) => {
      if (reason === 'install' || !consented) {
        return browser.tabs.create({ url: browser.runtime.getURL('/popup.html?welcome=1') });
      }
      return undefined;
    });
  });

  browser.runtime.onMessage.addListener((msg: unknown) => {
    const m = msg as {
      type?: string; url?: string; filename?: string; dataUrl?: string; doc?: Document;
      token?: string; parentPageId?: string;
    };
    // `x-md:*` is the original wire protocol. Keep accepting the short-lived
    // `xstash:*` alias so an already-open tab survives an extension update.
    // Returning a Promise replies asynchronously (webextension-polyfill semantics).
    if ((m?.type === 'x-md:fetch-image' || m?.type === 'xstash:fetch-image') && typeof m.url === 'string') {
      return fetchImageBytes(m.url);
    }
    if ((m?.type === 'x-md:download' || m?.type === 'xstash:download') && typeof m.dataUrl === 'string' && typeof m.filename === 'string') {
      return browser.downloads
        .download({ url: m.dataUrl, filename: m.filename, saveAs: false })
        .then((id): DownloadResponse => ({ ok: true, id }))
        .catch((e): DownloadResponse => ({ ok: false, error: String(e) }));
    }
    if ((m?.type === 'x-md:notion-export' || m?.type === 'xstash:notion-export') && m.doc) {
      return runNotionExport(m.doc);
    }
    if ((m?.type === 'x-md:notion-validate' || m?.type === 'xstash:notion-validate')
      && typeof m.token === 'string' && typeof m.parentPageId === 'string') {
      return validateNotionConnection(m.token, m.parentPageId);
    }
    return undefined;
  });
});
