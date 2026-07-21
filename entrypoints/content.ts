import { isTrustedNetTapMessage } from '@/lib/bridge';
import { ingest } from '@/lib/collector';
import { mountExportButtons } from '@/lib/ui';
import { hasPrivacyConsent } from '@/lib/settings';

export default defineContentScript({
  matches: ['*://x.com/*', '*://twitter.com/*'],
  // document_start so the MAIN-world fetch tap is installed BEFORE X issues its
  // (often very early) TweetResultByRestId/TweetDetail requests. At document_idle
  // X has frequently already fetched & cached an Article, so the tap missed it.
  runAt: 'document_start',
  async main() {
    // Do not inspect page/network content until the user has accepted the disclosure.
    if (!await hasPrivacyConsent()) return;
    const origin = window.location.origin;
    // Register the listener first so no early captured messages are missed.
    window.addEventListener('message', (e) => {
      if (!isTrustedNetTapMessage(e, window, origin)) return;
      const { url, body } = e.data;
      ingest(url, body);
    });
    injectScript('/net-tap.js', { keepInDom: true });

    // The export buttons need the DOM body; mount once it exists.
    const mount = () => mountExportButtons();
    if (document.body) mount();
    else document.addEventListener('DOMContentLoaded', () => mount(), { once: true });
  },
});
