import { browser } from 'wxt/browser';
import { isTrustedNetTapMessage } from '@/lib/bridge';
import { clearCollected, ingest } from '@/lib/collector';
import { handleProgress, markdownFor, runExport } from '@/lib/export';
import { extractStatusId } from '@/lib/ids';
import type { PageInfoReply, PageRequest, ProgressMessage } from '@/lib/messages';
import { docLabel } from '@/lib/naming';
import { resolveDocument, threadLength } from '@/lib/resolve';
import { getPagePreferences, hasPrivacyConsent, onPrivacyConsentChange } from '@/lib/settings';
import { mountExportButtons, pagePost } from '@/lib/ui/button';

export default defineContentScript({
  matches: ['*://x.com/*', '*://twitter.com/*'],
  // document_start so the MAIN-world fetch tap is installed BEFORE X issues its
  // (often very early) TweetResultByRestId/TweetDetail requests. At document_idle
  // X has frequently already fetched & cached an Article, so the tap missed it.
  runAt: 'document_start',
  async main() {
    let active = false;
    let tapInstalled = false;
    let unmount: (() => void) | null = null;

    const start = () => {
      if (active) return;
      active = true;
      if (!tapInstalled) {
        tapInstalled = true;
        const origin = window.location.origin;
        // Register the listener first so no early captured messages are missed.
        window.addEventListener('message', (e) => {
          if (active && isTrustedNetTapMessage(e, window, origin)) ingest(e.data.body, extractStatusId(location.pathname) ?? undefined);
        });
        void injectScript('/net-tap.js', { keepInDom: true });
      }
      // The export buttons need the DOM body; mount once it exists.
      const mount = () => { if (active) unmount ??= mountExportButtons(); };
      if (document.body) mount();
      else document.addEventListener('DOMContentLoaded', mount, { once: true });
    };
    const stop = () => {
      active = false;
      unmount?.();
      unmount = null;
      clearCollected();
    };

    /** Popup requests about the post this page shows. */
    const answer = async (request: PageRequest): Promise<unknown> => {
      const post = active ? pagePost() : null;
      if (!post) return null;
      if (request.type === 'xstash:page-info') {
        const doc = resolveDocument(post.id, post.article);
        return (doc ? {
          title: docLabel(doc), handle: doc.meta.author.handle, kind: doc.kind, threadLength: threadLength(post.id),
        } : { loading: true }) satisfies PageInfoReply;
      }
      const target = { ...post, wholeThread: request.thread };
      if (request.type === 'xstash:page-markdown') return markdownFor(target, await getPagePreferences());
      void runExport(request.action, target);
      return true;
    };
    browser.runtime.onMessage.addListener((message: PageRequest | ProgressMessage, _sender, sendResponse) => {
      if (message?.type === 'xstash:progress') { handleProgress(message); return undefined; }
      if (!message?.type?.startsWith('xstash:page-')) return undefined;
      answer(message as PageRequest).then(sendResponse, () => sendResponse(null));
      return true;
    });

    // Do not inspect page/network content until the user has accepted the disclosure, and
    // stop as soon as they withdraw it. Neither needs a page reload.
    onPrivacyConsentChange((consented) => (consented ? start() : stop()));
    if (await hasPrivacyConsent()) start();
  },
});
