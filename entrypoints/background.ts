import { browser, type Browser } from 'wxt/browser';
import { downloadMarkdown } from '@/lib/download';
import { createPdfJob } from '@/lib/pdf-job';
import { findNotionTargets, runNotionExport, validateNotionConnection } from '@/lib/notion/client';
import type { BackgroundRequest, ProgressMessage } from '@/lib/messages';
import { wait } from '@/lib/net';
import { needsNewConsent, restrictLocalSettingsAccess } from '@/lib/settings';

type Sender = Browser.runtime.MessageSender;

/** Jobs in flight: which tab asked, so progress reaches it, and how to cancel. */
const jobs = new Map<string, { tabId?: number; controller: AbortController }>();

function relayProgress(message: ProgressMessage): void {
  const tabId = jobs.get(message.jobId)?.tabId;
  if (tabId !== undefined) void browser.tabs.sendMessage(tabId, message).catch(() => {});
}

async function runJob<T>(jobId: string, sender: Sender, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  jobs.set(jobId, { tabId: sender.tab?.id, controller });
  try { return await run(controller.signal); } finally { jobs.delete(jobId); }
}

async function openTab(path: string, sender: Sender): Promise<{ ok: boolean }> {
  await browser.tabs.create({
    url: browser.runtime.getURL(path as never),
    ...(sender.tab ? { index: sender.tab.index + 1, openerTabId: sender.tab.id } : {}),
  });
  return { ok: true };
}

/**
 * Chrome offers “Allow on every visit” only for a folder that was picked on an earlier visit, and a visit ends
 * when the last tab of the extension is closed or shows something else. So leave the page and come back.
 */
async function reopen(id: number | undefined): Promise<{ ok: boolean }> {
  if (id === undefined) return { ok: false };
  await browser.tabs.update(id, { url: 'about:blank' });
  await wait(200);
  await browser.tabs.update(id, { url: browser.runtime.getURL('/popup.html?view=folder' as never) });
  return { ok: true };
}

/** Returns undefined for messages meant for another extension page. */
function handle(request: BackgroundRequest, sender: Sender): Promise<unknown> | undefined {
  switch (request.type) {
    case 'xstash:download-markdown':
      return runJob(request.jobId, sender, (signal) => downloadMarkdown(request, signal));
    case 'xstash:open-pdf':
      return createPdfJob(request.doc, request.lang).then((id) => openTab(`/pdf.html?job=${id}`, sender));
    case 'xstash:notion-export':
      return runJob(request.jobId, sender, (signal) => runNotionExport(request.doc, {
        lang: request.lang,
        force: request.force,
        signal,
        onProgress: (done, total) => relayProgress({ type: 'xstash:progress', jobId: request.jobId, done, total }),
      }));
    case 'xstash:notion-targets':
      return findNotionTargets(request.token, request.link);
    case 'xstash:notion-validate':
      return validateNotionConnection(request.token, request);
    case 'xstash:cancel':
      jobs.get(request.jobId)?.controller.abort();
      return Promise.resolve({ ok: true });
    case 'xstash:show-download':
      return Promise.resolve({ ok: (browser.downloads.show(request.id), true) });
    case 'xstash:open-settings':
      return openTab(`/popup.html?view=${request.view ?? 'settings'}`, sender);
    case 'xstash:reopen':
      return reopen(sender.tab?.id);
    default:
      return undefined;
  }
}

export default defineBackground(() => {
  void restrictLocalSettingsAccess();

  browser.runtime.onInstalled.addListener(({ reason }) => {
    const welcome = () => browser.tabs.create({ url: browser.runtime.getURL('/popup.html?view=welcome') });
    if (reason === 'install') void welcome();
    else if (reason === 'update') void needsNewConsent().then((needed) => (needed ? welcome() : undefined));
  });

  browser.runtime.onMessage.addListener((message: BackgroundRequest | ProgressMessage, sender, sendResponse) => {
    if (message?.type === 'xstash:progress') { relayProgress(message); return undefined; }
    const reply = message?.type ? handle(message, sender) : undefined;
    if (!reply) return undefined;
    // Reply through sendResponse and keep the channel open. Returning the promise itself
    // only works from Chrome 148.
    reply.then(sendResponse, (error) => {
      console.error('[Postkeep] request failed', message.type, error);
      sendResponse(undefined);
    });
    return true;
  });
});
