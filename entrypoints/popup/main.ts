import { browser } from 'wxt/browser';
import { resolveLanguage, type Language } from '@/lib/i18n';
import { isDetailPath } from '@/lib/ids';
import { sendToBackground, type PageAction, type PageInfoReply, type PageMarkdown, type PageRequest } from '@/lib/messages';
import type { FilenameStyle } from '@/lib/naming';
import type { NotionValidationResult } from '@/lib/notion/client';
import {
  disconnectNotion, getSettings, setSettings, parseNotionId, resolveExportFormats, PRIVACY_CONSENT_VERSION,
  type ExportFormat, type Settings,
} from '@/lib/settings';
import { COPY, type PopupCopy } from './copy';

type View = 'welcome' | 'export' | 'settings';
type TextKey = { [K in keyof PopupCopy]: PopupCopy[K] extends string ? K : never }[keyof PopupCopy];

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const all = <T extends HTMLElement>(selector: string) => [...document.querySelectorAll<T>(selector)];

let settings: Settings = {};
let language: Language = 'en';
let view: View = 'welcome';
let editingNotion = false;
let tab: { id?: number; url?: string } | undefined;
const t = () => COPY[language];

const isConnected = () => !!settings.notionToken && !!settings.notionParentPageId;
const hasConsent = () => settings.privacyConsentVersion === PRIVACY_CONSENT_VERSION;

function setFeedback(id: string, message = '', kind: 'ok' | 'warning' | 'error' = 'ok'): void {
  const el = $(id);
  el.textContent = message;
  el.hidden = !message;
  el.classList.toggle('error', kind === 'error');
  el.classList.toggle('warning', kind === 'warning');
}

// Views ---------------------------------------------------------------------------------

function applyLanguage(next: Language): void {
  language = next;
  document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en';
  for (const el of all('[data-i18n]')) el.textContent = t()[el.dataset.i18n as TextKey];
  for (const button of all<HTMLButtonElement>('[data-language]')) {
    button.setAttribute('aria-pressed', String(button.dataset.language === next));
  }
  $('openSettings').title = t().settings;
  $('openSettings').setAttribute('aria-label', t().settings);
  $('closeSettings').setAttribute('aria-label', t().back);
  resetDisconnect();
  renderNotion();
}

function show(next: View): void {
  view = next;
  for (const id of ['welcome', 'export', 'settings'] as const) $(id).hidden = id !== next;
  $('openSettings').hidden = next !== 'export';
  if (next === 'export') void renderExport();
  window.scrollTo(0, 0);
}

function renderNotion(): void {
  const wanted = $<HTMLInputElement>('notionToggle').checked;
  const connected = isConnected();
  $('notionState').textContent = connected ? t().notionOn : t().notionOff;
  $('notionForm').hidden = !wanted || (connected && !editingNotion);
  $('notionConnected').hidden = !connected || editingNotion;
}

function renderSettings(): void {
  const formats = resolveExportFormats(settings);
  for (const input of all<HTMLInputElement>('input[name="format"]')) input.checked = formats.includes(input.value as ExportFormat);
  $<HTMLSelectElement>('filenameStyle').value = settings.filenameStyle ?? 'title';
  $<HTMLInputElement>('frontmatter').checked = settings.markdownFrontmatter === true;
  $<HTMLInputElement>('parent').value = settings.notionParentPageId ?? '';
  $<HTMLInputElement>('token').value = '';
  renderNotion();
}

// Export view ---------------------------------------------------------------------------

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** `undefined` means that XStash is not running on that page. */
async function askTab<T>(id: number | undefined, request: PageRequest): Promise<T | null | undefined> {
  if (id === undefined) return undefined;
  try { return await browser.tabs.sendMessage(id, request) as T; } catch { return undefined; } // no content script there
}
const askPage = <T>(request: PageRequest) => askTab<T>(tab?.id, request);

/** The first action is the main one. */
function showEmpty(title: string, text: string, ...actions: { label: string; run: () => void }[]): void {
  $('post').hidden = true;
  $('empty').hidden = false;
  $('emptyTitle').textContent = title;
  $('emptyText').textContent = text;
  $('emptyActions').hidden = !actions.length;
  $('emptyActions').replaceChildren(...actions.map(({ label, run }, i) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', className: i ? '' : 'primary', textContent: label });
    button.addEventListener('click', run);
    return button;
  }));
}

/** X pages opened before XStash was installed or updated: it cannot work there until they are reloaded. */
async function findStaleTabs(): Promise<number[]> {
  const tabs = await browser.tabs.query({ url: ['*://x.com/*', '*://twitter.com/*'] });
  const stale = await Promise.all(tabs.filter(({ id, discarded }) => id !== undefined && !discarded).map(async ({ id }) => {
    // A page that is slow to answer is running XStash, so it does not count.
    const answer = await Promise.race([askTab<PageInfoReply>(id, { type: 'xstash:page-info' }), pause(1000).then(() => null)]);
    return answer === undefined ? id! : null;
  }));
  return stale.filter((id): id is number => id !== null);
}

/** Only the latest rendering may touch the view; an earlier one can still be waiting for its page. */
let rendering = 0;

async function renderExport(): Promise<void> {
  const current = (rendering += 1);
  const outdated = () => current !== rendering || view !== 'export';
  setFeedback('exportFeedback');
  [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  // Only X tabs expose their address to XStash; everything else reads as undefined.
  const url = tab?.url && /^https?:\/\/(?:[\w-]+\.)?(?:x|twitter)\.com\//.test(tab.url) ? new URL(tab.url) : null;
  const openX = { label: t().openX, run: () => { void browser.tabs.create({ url: 'https://x.com/' }); } };
  if (!url) {
    showEmpty(t().readyTitle, t().readyText, openX);
    const stale = await findStaleTabs();
    if (outdated() || !stale.length) return;
    showEmpty(t().readyTitle, t().readyText, {
      label: t().reloadTabs(stale.length),
      run: () => {
        void Promise.allSettled(stale.map((id) => browser.tabs.reload(id))).then(() => {
          showEmpty(t().readyTitle, t().readyText, openX);
          setFeedback('exportFeedback', t().reloadedTabs);
        });
      },
    }, openX);
    return;
  }

  const reload = { label: t().reload, run: () => { void browser.tabs.reload(tab!.id!).then(() => window.close()); } };
  const ask = () => askPage<PageInfoReply>({ type: 'xstash:page-info' });
  let info = await ask();
  // X may still be loading the post: wait for it instead of blaming the page.
  for (let tries = 0; info && 'loading' in info; tries += 1) {
    if (outdated()) return;
    if (tries === LOADING_TRIES) { showEmpty(t().unreadableTitle, t().unreadableText, reload); return; }
    if (!tries) showEmpty(t().loadingTitle, t().loadingText);
    await pause(500);
    info = await ask();
  }
  if (outdated()) return;
  if (info === undefined || (info === null && isDetailPath(url.pathname))) {
    showEmpty(t().reloadTitle, t().reloadText, reload);
    return;
  }
  if (info === null) { showEmpty(t().notDetailTitle, t().notDetailText); return; }

  const formats = resolveExportFormats(settings);
  $('empty').hidden = true;
  $('post').hidden = false;
  $('postTitle').textContent = info.title;
  $('postMeta').textContent = `${t().kinds[info.kind]} · @${info.handle}`;
  $('threadRow').hidden = info.threadLength < 2;
  $('threadLabel').textContent = t().thread(info.threadLength);
  for (const button of all<HTMLButtonElement>('[data-export]')) button.hidden = !formats.includes(button.dataset.export as ExportFormat);
}

/** Half-second waits before a post counts as unreadable. */
const LOADING_TRIES = 16;

const wholeThread = () => !$('threadRow').hidden && $<HTMLInputElement>('thread').checked;

$('copy').addEventListener('click', async () => {
  const result = await askPage<PageMarkdown>({ type: 'xstash:page-markdown', thread: wholeThread() });
  const copied = !!result && await navigator.clipboard.writeText(result.markdown).then(() => true, () => false);
  if (!copied) setFeedback('exportFeedback', t().copyFailed, 'error');
  else if (result.note) setFeedback('exportFeedback', `${t().copied}${language === 'zh' ? '。' : '. '}${result.note}`, 'warning');
  else setFeedback('exportFeedback', t().copied);
});

for (const button of all<HTMLButtonElement>('[data-export]')) {
  button.addEventListener('click', async () => {
    const started = await askPage<boolean>({ type: 'xstash:page-export', action: button.dataset.export as PageAction, thread: wholeThread() });
    if (!started) { void renderExport(); return; }
    setFeedback('exportFeedback', t().started);
    setTimeout(() => window.close(), 1200);
  });
}

// Settings view: each control saves by itself -----------------------------------------------

let savedTimer: ReturnType<typeof setTimeout> | undefined;
async function save(patch: Partial<Settings>): Promise<boolean> {
  const ok = await setSettings(patch).then(() => true, (error) => { console.error('[XStash] settings save failed', error); return false; });
  if (ok) settings = await getSettings();
  $('saved').textContent = ok ? t().saved : t().saveError;
  $('saved').classList.toggle('error', !ok);
  clearTimeout(savedTimer);
  if (ok) savedTimer = setTimeout(() => { $('saved').textContent = ''; }, 1800);
  return ok;
}

const checkedFormats = () => all<HTMLInputElement>('input[name="format"]:checked')
  .map((input) => input.value as ExportFormat)
  .filter((format) => format !== 'notion' || isConnected()); // Notion counts once it is connected

for (const input of all<HTMLInputElement>('input[name="format"]')) {
  input.addEventListener('change', () => {
    editingNotion = false;
    setFeedback('notionFeedback');
    renderNotion();
    if (input.value === 'notion' && !isConnected()) {
      if (input.checked) $('token').focus();
      return; // nothing to save until the connection is verified
    }
    void save({ exportFormats: checkedFormats() });
  });
}
$('filenameStyle').addEventListener('change', (event) => void save({ filenameStyle: (event.target as HTMLSelectElement).value as FilenameStyle }));
$('frontmatter').addEventListener('change', (event) => void save({ markdownFrontmatter: (event.target as HTMLInputElement).checked }));

function validationMessage(result: NotionValidationResult | { ok: false; error: string }): string {
  if (!('error' in result)) return '';
  switch (result.error) {
    case 'invalid-token': return t().invalidToken;
    case 'parent-inaccessible': return t().parentAccessError;
    case 'network-error': case 'no-response': return t().notionNetworkError;
    default: return t().notionServiceError;
  }
}

$<HTMLFormElement>('notionForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const token = $<HTMLInputElement>('token');
  const parent = $<HTMLInputElement>('parent');
  const button = $<HTMLButtonElement>('connect');
  const fail = (field: HTMLInputElement, message: string) => {
    field.setAttribute('aria-invalid', 'true');
    setFeedback('notionFeedback', message, 'error');
    field.focus();
  };
  token.removeAttribute('aria-invalid');
  parent.removeAttribute('aria-invalid');
  setFeedback('notionFeedback');

  const tokenValue = token.value.trim();
  const parentId = parseNotionId(parent.value);
  if (!tokenValue) { fail(token, t().tokenRequired); return; }
  if (!parent.value.trim()) { fail(parent, t().parentRequired); return; }
  if (!parentId) { fail(parent, t().parentError); return; }

  button.disabled = true;
  button.textContent = t().connecting;
  try {
    const result = await sendToBackground({ type: 'xstash:notion-validate', token: tokenValue, parentPageId: parentId });
    if ('error' in result) { fail(result.error === 'invalid-token' ? token : parent, validationMessage(result)); return; }
    const formats = [...new Set<ExportFormat>([...resolveExportFormats(settings), 'notion'])];
    const saved = await save({
      notionToken: tokenValue,
      notionParentPageId: parentId,
      exportFormats: formats,
      // A different parent page gets its own archive.
      ...(parentId !== settings.notionParentPageId ? { notionDbId: undefined } : {}),
    });
    if (!saved) { setFeedback('notionFeedback', t().saveError, 'error'); return; }
    editingNotion = false;
    renderSettings();
    setFeedback('notionFeedback', t().connectedNow);
  } finally {
    button.disabled = false;
    button.textContent = t().connect;
  }
});

for (const id of ['token', 'parent']) {
  $(id).addEventListener('input', () => { $(id).removeAttribute('aria-invalid'); setFeedback('notionFeedback'); });
}

$('check').addEventListener('click', async () => {
  setFeedback('notionFeedback', t().connecting);
  const result = await sendToBackground({
    type: 'xstash:notion-validate', token: settings.notionToken!, parentPageId: settings.notionParentPageId!,
  });
  const failed = 'error' in result;
  setFeedback('notionFeedback', failed ? validationMessage(result) : t().checkOk, failed ? 'error' : 'ok');
});
$('change').addEventListener('click', () => {
  editingNotion = true;
  $<HTMLInputElement>('notionToggle').checked = true;
  setFeedback('notionFeedback');
  renderNotion();
  $('token').focus();
});

// Disconnecting deletes the token, which has to be fetched from Notion again: ask for a second click.
let confirming: ReturnType<typeof setTimeout> | undefined;
function resetDisconnect(): void {
  clearTimeout(confirming);
  confirming = undefined;
  $('disconnect').textContent = t().disconnect;
}
$('disconnect').addEventListener('blur', resetDisconnect);
$('disconnect').addEventListener('click', async () => {
  if (!confirming) {
    $('disconnect').textContent = t().disconnectConfirm;
    confirming = setTimeout(resetDisconnect, 5000);
    return;
  }
  resetDisconnect();
  await disconnectNotion();
  settings = await getSettings();
  renderSettings();
  setFeedback('notionFeedback', t().disconnected);
});
$('revoke').addEventListener('click', async () => {
  if (await save({ privacyConsentVersion: undefined })) show('welcome');
});

// Header and first run ----------------------------------------------------------------------

for (const button of all<HTMLButtonElement>('[data-language]')) {
  button.addEventListener('click', () => {
    applyLanguage(button.dataset.language as Language);
    settings.uiLanguage = language;
    void setSettings({ uiLanguage: language });
    if (view === 'export') void renderExport();
  });
}
$('openSettings').addEventListener('click', () => { renderSettings(); setFeedback('notionFeedback'); show('settings'); });
$('closeSettings').addEventListener('click', () => show('export'));

$('enable').addEventListener('click', async () => {
  const chosen = all<HTMLInputElement>('input[name="welcomeFormat"]:checked').map((input) => input.value as ExportFormat);
  // Someone who withdrew consent and came back keeps a Notion format they had enabled.
  const kept = resolveExportFormats(settings).filter((format) => format === 'notion' && isConnected());
  if (!await save({ privacyConsentVersion: PRIVACY_CONSENT_VERSION, exportFormats: [...chosen, ...kept] })) {
    setFeedback('welcomeError', t().saveError, 'error');
    return;
  }
  renderSettings();
  show('export');
});

async function init(): Promise<void> {
  settings = await getSettings();
  renderSettings();
  applyLanguage(resolveLanguage(settings.uiLanguage));
  const requested = new URLSearchParams(location.search).get('view');
  document.body.classList.toggle('tab', requested !== null); // opened as a full page, not from the toolbar
  if (!hasConsent()) show('welcome');
  else show(requested === 'settings' ? 'settings' : 'export');
}

void init();
