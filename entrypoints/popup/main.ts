import { browser } from 'wxt/browser';
import { pageText, resolveLanguage, type Language } from '@/lib/i18n';
import { isDetailPath } from '@/lib/ids';
import { sendToBackground, type PageAction, type PageInfoReply, type PageRequest } from '@/lib/messages';
import type { FilenameStyle } from '@/lib/naming';
import type { NotionTarget } from '@/lib/notion/client';
import {
  disconnectNotion, getSettings, setSettings, parseNotionId, resolveExportFormats, PRIVACY_CONSENT_VERSION,
  type ExportFormat, type Settings,
} from '@/lib/settings';
import { fillTile, GEAR, ribbon } from '@/lib/ui/parts';
import { COPY, type PopupCopy } from './copy';

type View = 'welcome' | 'export' | 'settings';
/** Texts without parameters, which the page can name in `data-i18n`. `threadHint` is shared with the menu on X. */
type TextKey = { [K in keyof PopupCopy]: PopupCopy[K] extends string ? K : never }[keyof PopupCopy];

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const all = <T extends HTMLElement>(selector: string) => [...document.querySelectorAll<T>(selector)];

let settings: Settings = {};
let language: Language = 'en';
let view: View = 'welcome';
/** Notion is being set up. Remembered while the browser runs, because fetching the token closes the popup. */
let settingUp = false;
/** A connected user is choosing another place. */
let moving = false;
/** Where the token can save to, as last seen in Notion. */
let places: NotionTarget[] = [];
let tab: { id?: number; url?: string } | undefined;
const t = () => COPY[language];

const isConnected = () => !!settings.notionToken && !!(settings.notionParentPageId || settings.notionDbId);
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
  const shared = pageText(next);
  for (const el of all('[data-i18n]')) el.textContent = el.dataset.i18n === 'threadHint' ? shared.threadHint : t()[el.dataset.i18n as TextKey];
  for (const list of all('.points')) {
    list.replaceChildren(...t().privacyPoints.map(([about, rest]) => {
      const item = document.createElement('li');
      item.append(Object.assign(document.createElement('b'), { textContent: about }), rest);
      return item;
    }));
  }
  for (const button of all<HTMLButtonElement>('.tiles button')) {
    const to = button.dataset.export as ExportFormat;
    fillTile(button, to, shared[to], shared[`${to}Desc`]);
    button.title = shared[`${to}Desc`];
  }
  for (const button of all<HTMLButtonElement>('[data-language]')) {
    button.setAttribute('aria-pressed', String(button.dataset.language === next));
  }
  if (view === 'settings') $('heading').textContent = t().settings;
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
  $('language').hidden = next === 'export';
  $('closeSettings').hidden = next !== 'settings';
  $('logo').hidden = next === 'settings';
  $('heading').textContent = next === 'settings' ? t().settings : 'XStash';
  if (next === 'export') void renderExport();
  window.scrollTo(0, 0);
}

function renderNotion(): void {
  const wanted = $<HTMLInputElement>('notionToggle').checked;
  const connected = isConnected();
  const choosing = moving || (!!settings.notionToken && !connected);
  $('notionState').textContent = connected ? t().notionOn : '';
  $('notionForm').hidden = !wanted || !!settings.notionToken;
  $('notionPlace').hidden = !wanted || !choosing;
  $('notionConnected').hidden = !connected || moving;
  const select = $<HTMLSelectElement>('place');
  const chosen = select.options.length === places.length + 1 ? select.selectedIndex : 0; // the same list in another language
  select.replaceChildren(...[...places.map(({ title }) => title || t().untitled), t().placeOther].map((label, i) =>
    Object.assign(document.createElement('option'), { textContent: label, value: i < places.length ? String(i) : 'link' })));
  select.selectedIndex = chosen;
  renderPlace();
}

/** With places to choose from, the link is the last choice; without, it stands beside the explanation. */
function renderPlace(): void {
  const link = !places.length || $<HTMLSelectElement>('place').value === 'link';
  $('placeHelp').hidden = places.length > 0 || moving;
  $('placeList').hidden = !places.length;
  $('placeLink').hidden = !link;
  $('linkLabel').textContent = places.length || moving ? t().placeLink : t().placeLinkToo;
  $('usePlace').textContent = places.length || moving || $<HTMLInputElement>('link').value.trim() ? t().usePlace : t().goOn;
  $('cancelPlace').textContent = moving ? t().cancel : t().cancelSetup;
}

function renderSettings(): void {
  const formats = resolveExportFormats(settings);
  for (const input of all<HTMLInputElement>('input[name="format"]')) input.checked = formats.includes(input.value as ExportFormat);
  if (settingUp || (settings.notionToken && !isConnected())) $<HTMLInputElement>('notionToggle').checked = true;
  $<HTMLSelectElement>('filenameStyle').value = settings.filenameStyle ?? 'title';
  $<HTMLInputElement>('frontmatter').checked = settings.markdownFrontmatter === true;
  $<HTMLInputElement>('token').value = '';
  $<HTMLInputElement>('link').value = '';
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

/** X's row of buttons with ours at the end: where to look on a post. */
const WHERE = `<svg viewBox="0 0 24 24"><path d="M4 11.5C4 7.9 7.1 5 11 5h2c3.9 0 7 2.9 7 6.5S16.9 18 13 18h-1l-4 3v-3.5c-2.4-1-4-3.3-4-6z"/></svg>
  <svg viewBox="0 0 24 24"><path d="m3.5 8.5 3-3 3 3M6.5 6v9.5a2.5 2.5 0 0 0 2.5 2.5h3.5M20.5 15.5l-3 3-3-3M17.5 18V8.5A2.5 2.5 0 0 0 15 6h-3.5"/></svg>
  <svg viewBox="0 0 24 24"><path d="M12 19.5C7 16.5 4 13.5 4 9.9 4 7.5 5.8 5.7 8 5.7c1.7 0 3.1.9 4 2.5.9-1.6 2.3-2.5 4-2.5 2.2 0 4 1.8 4 4.2 0 3.6-3 6.6-8 9.6z"/></svg>
  <svg viewBox="0 0 24 24"><path d="M6.5 6.5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v13L12 15.7 6.5 19.5z"/></svg>
  <svg viewBox="0 0 24 24"><path d="M12 15V4.5m0 0L8 8.5m4-4 4 4M5 14v3.5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V14"/></svg>
  <span class="ours"><svg viewBox="0 0 24 24"><path d="M8.7 3.7H16a2.9 2.9 0 0 1 2.9 2.9v10.6"/><path fill="currentColor" stroke="none" d="M6.4 7h6.7a2.2 2.2 0 0 1 2.2 2.2v11.2a1 1 0 0 1-1.55.84l-4-2.64-4 2.64A1 1 0 0 1 4.2 20.4V9.2A2.2 2.2 0 0 1 6.4 7z"/></svg></span>`;

/** The first action is the main one. `where` also shows which button on X to look for. */
function showEmpty(title: string, text: string, { where = false } = {}, ...actions: { label: string; run: () => void }[]): void {
  $('post').hidden = true;
  $('empty').hidden = false;
  $('emptyTitle').textContent = title;
  $('emptyText').textContent = text;
  $('emptyWhere').innerHTML = where ? WHERE : '';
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
    const answer = await Promise.race([askTab<PageInfoReply>(id, { type: 'xstash:page-info', thread: false }), pause(1000).then(() => null)]);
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
    showEmpty(t().readyTitle, t().readyText, { where: true }, openX);
    const stale = await findStaleTabs();
    if (outdated() || !stale.length) return;
    showEmpty(t().readyTitle, t().readyText, { where: true }, {
      label: t().reloadTabs(stale.length),
      run: () => {
        void Promise.allSettled(stale.map((id) => browser.tabs.reload(id))).then(() => {
          showEmpty(t().readyTitle, t().readyText, { where: true }, openX);
          setFeedback('exportFeedback', t().reloadedTabs);
        });
      },
    }, openX);
    return;
  }

  const reload = { label: t().reload, run: () => { void browser.tabs.reload(tab!.id!).then(() => window.close()); } };
  const ask = () => askPage<PageInfoReply>({ type: 'xstash:page-info', thread: $<HTMLInputElement>('thread').checked });
  let info = await ask();
  // X may still be loading the post: wait for it instead of blaming the page.
  for (let tries = 0; info && 'loading' in info; tries += 1) {
    if (outdated()) return;
    if (tries === LOADING_TRIES) { showEmpty(t().unreadableTitle, t().unreadableText, {}, reload); return; }
    if (!tries) showEmpty(t().loadingTitle, t().loadingText);
    await pause(500);
    info = await ask();
  }
  if (outdated()) return;
  if (info === undefined || (info === null && isDetailPath(url.pathname))) {
    showEmpty(t().reloadTitle, t().reloadText, {}, reload);
    return;
  }
  if (info === null) { showEmpty(t().notDetailTitle, t().notDetailText); return; }

  const formats = resolveExportFormats(settings);
  $('empty').hidden = true;
  $('post').hidden = false;
  const { author, title, text, contents } = info.preview;
  const shared = pageText(language);
  $('postName').textContent = author.name;
  $('postHandle').textContent = `@${author.handle}`;
  $('postTitle').textContent = title;
  $('postText').textContent = text;
  $('contents').textContent = shared.contents(contents);
  $('threadRow').hidden = info.threadLength < 2;
  $('threadLabel').textContent = shared.thread(info.threadLength);
  for (const button of all<HTMLButtonElement>('[data-export]')) button.hidden = !formats.includes(button.dataset.export as ExportFormat);
}

/** Half-second waits before a post counts as unreadable. */
const LOADING_TRIES = 16;

const wholeThread = () => !$('threadRow').hidden && $<HTMLInputElement>('thread').checked;

$('thread').addEventListener('change', () => void renderExport());

for (const button of all<HTMLButtonElement>('[data-export]')) {
  button.addEventListener('click', async () => {
    const started = await askPage<boolean>({ type: 'xstash:page-export', action: button.dataset.export as PageAction, thread: wholeThread() });
    if (!started) { void renderExport(); return; }
    setFeedback('exportFeedback', t().started);
    setTimeout(() => window.close(), 1200);
  });
}

// Settings view: each control saves by itself -----------------------------------------------

async function save(patch: Partial<Settings>): Promise<boolean> {
  const ok = await setSettings(patch).then(() => true, (error) => { console.error('[XStash] settings save failed', error); return false; });
  if (ok) settings = await getSettings();
  setFeedback('saveError', ok ? '' : t().saveError, 'error');
  return ok;
}

const checkedFormats = () => all<HTMLInputElement>('input[name="format"]:checked')
  .map((input) => input.value as ExportFormat)
  .filter((format) => format !== 'notion' || isConnected()); // Notion counts once it is connected

for (const input of all<HTMLInputElement>('input[name="format"]')) {
  input.addEventListener('change', () => {
    moving = false;
    setFeedback('notionFeedback');
    if (input.value === 'notion' && !isConnected()) { // nothing to save until the connection is verified
      void remember(input.checked);
      if (!input.checked && settings.notionToken) void cancelSetup();
      else renderNotion();
      return;
    }
    renderNotion();
    const formats = checkedFormats();
    if (!formats.length) { // the menu needs at least one
      input.checked = true;
      renderNotion();
      setFeedback('notionFeedback', t().keepOne);
      return;
    }
    void save({ exportFormats: formats });
  });
}
$('filenameStyle').addEventListener('change', (event) => void save({ filenameStyle: (event.target as HTMLSelectElement).value as FilenameStyle }));
$('frontmatter').addEventListener('change', (event) => void save({ markdownFrontmatter: (event.target as HTMLInputElement).checked }));

// Connecting Notion ----------------------------------------------------------------------------

/** Come back to the setup when the popup is opened again. */
async function remember(on: boolean): Promise<void> {
  settingUp = on;
  await (on ? browser.storage.session.set({ notionSetup: true }) : browser.storage.session.remove('notionSetup')).catch(() => {});
}

function failureMessage(error: string): string {
  switch (error) {
    case 'invalid-token': return t().invalidToken;
    case 'parent-inaccessible': return t().accessError;
    case 'network-error': case 'no-response': return t().notionNetworkError;
    default: return t().notionServiceError;
  }
}

function fail(field: HTMLInputElement, message: string): void {
  field.setAttribute('aria-invalid', 'true');
  setFeedback('notionFeedback', message, 'error');
  field.focus();
}

/** Keep `button` from being pressed twice while Notion answers. */
async function whileBusy(button: HTMLButtonElement, work: () => Promise<void>): Promise<void> {
  setFeedback('notionFeedback', t().connecting);
  button.disabled = true;
  try { await work(); } finally { button.disabled = false; }
}

async function savePlace(place: NotionTarget, token: string): Promise<void> {
  // The same page keeps its archive; another one gets its own.
  const samePage = !!place.parentPageId && place.parentPageId === settings.notionParentPageId;
  const saved = await save({
    notionToken: token,
    notionParentPageId: place.parentPageId,
    notionDbId: place.databaseId ?? (samePage ? settings.notionDbId : undefined),
    exportFormats: [...new Set<ExportFormat>([...resolveExportFormats(settings), 'notion'])],
  });
  if (!saved) { setFeedback('notionFeedback', t().saveError, 'error'); return; }
  moving = false;
  places = [];
  await remember(false);
  renderSettings();
  setFeedback('notionFeedback', t().connectedTo(place.title || t().untitled));
}

/** The archive made earlier, or the only page there is. Otherwise the user has to choose. */
const obviousPlace = (found: NotionTarget[]) => found.find(({ databaseId }) => databaseId) ?? (found.length === 1 ? found[0] : undefined);

$<HTMLFormElement>('notionForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const field = $<HTMLInputElement>('token');
  const token = field.value.trim();
  if (!token) { fail(field, t().tokenRequired); return; }
  void whileBusy($<HTMLButtonElement>('connect'), async () => {
    const result = await sendToBackground({ type: 'xstash:notion-targets', token });
    if ('error' in result) { fail(field, failureMessage(result.error)); return; }
    const place = obviousPlace(result.targets);
    if (place) { await savePlace(place, token); return; }
    // The token works, so keep it: the user may have to go back to Notion now.
    if (!await save({ notionToken: token })) { setFeedback('notionFeedback', t().saveError, 'error'); return; }
    places = result.targets;
    await remember(true);
    renderSettings();
    setFeedback('notionFeedback');
    $(places.length ? 'place' : 'usePlace').focus();
  });
});

$<HTMLFormElement>('notionPlace').addEventListener('submit', (event) => {
  event.preventDefault();
  const token = settings.notionToken!;
  const field = $<HTMLInputElement>('link');
  const chosen = places[Number($<HTMLSelectElement>('place').value)];
  if (chosen) { void savePlace(chosen, token); return; }
  const pasted = field.value.trim();
  const link = parseNotionId(pasted) ?? undefined;
  if (!link && (pasted || places.length || moving)) { fail(field, t().linkError); return; }
  void whileBusy($<HTMLButtonElement>('usePlace'), async () => {
    const result = await sendToBackground({ type: 'xstash:notion-targets', token, link });
    if ('error' in result) { fail(field, failureMessage(result.error)); return; }
    const place = obviousPlace(result.targets);
    if (place) { await savePlace(place, token); return; }
    places = result.targets;
    renderNotion();
    setFeedback('notionFeedback', places.length ? '' : t().stillNoPlace);
  });
});
$('place').addEventListener('change', () => { setFeedback('notionFeedback'); renderPlace(); });

/** Stop before the connection is complete; the token has no use then. */
async function cancelSetup(): Promise<void> {
  await remember(false);
  places = [];
  await save({ notionToken: undefined });
  renderSettings();
  setFeedback('notionFeedback', t().setupCancelled);
}
$('cancelPlace').addEventListener('click', () => {
  if (!moving) { void cancelSetup(); return; }
  moving = false;
  places = [];
  renderSettings();
  setFeedback('notionFeedback');
});

for (const id of ['token', 'link']) {
  $(id).addEventListener('input', () => { $(id).removeAttribute('aria-invalid'); setFeedback('notionFeedback'); renderPlace(); });
}
for (const link of all('.notion-link')) link.addEventListener('click', () => void remember(true));

$('check').addEventListener('click', () => void whileBusy($<HTMLButtonElement>('check'), async () => {
  const { notionToken, notionDbId, notionParentPageId } = settings;
  const result = await sendToBackground({ type: 'xstash:notion-validate', token: notionToken!, databaseId: notionDbId, parentPageId: notionParentPageId });
  if ('error' in result) setFeedback('notionFeedback', failureMessage(result.error), 'error');
  else setFeedback('notionFeedback', t().checkOk(result.title || t().untitled));
}));
$('change').addEventListener('click', () => void whileBusy($<HTMLButtonElement>('change'), async () => {
  const result = await sendToBackground({ type: 'xstash:notion-targets', token: settings.notionToken! });
  if ('error' in result) { setFeedback('notionFeedback', failureMessage(result.error), 'error'); return; }
  moving = true;
  places = result.targets;
  $<HTMLInputElement>('notionToggle').checked = true;
  setFeedback('notionFeedback');
  renderNotion();
  $(places.length ? 'place' : 'link').focus();
}));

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

$('openSettings').innerHTML = GEAR;
$('welcome').querySelector('.where')!.innerHTML = WHERE;
$('welcome').querySelector('.sheet')!.append(ribbon());

for (const button of all<HTMLButtonElement>('[data-language]')) {
  button.addEventListener('click', () => {
    applyLanguage(button.dataset.language as Language);
    settings.uiLanguage = language;
    void setSettings({ uiLanguage: language });
    if (view === 'export') void renderExport();
  });
}
$('openSettings').addEventListener('click', () => { renderSettings(); setFeedback('notionFeedback'); show('settings'); });
$('closeSettings').addEventListener('click', () => { void remember(false); show('export'); });

$('enable').addEventListener('click', async () => {
  // Someone who withdrew consent and came back keeps the formats they had.
  const formats: ExportFormat[] = settings.exportFormats ? resolveExportFormats(settings) : ['markdown', 'pdf'];
  if (!await save({ privacyConsentVersion: PRIVACY_CONSENT_VERSION, exportFormats: formats })) {
    setFeedback('welcomeError', t().saveError, 'error');
    return;
  }
  renderSettings();
  show('export');
});

async function init(): Promise<void> {
  settings = await getSettings();
  settingUp = !isConnected() && !!(await browser.storage.session.get('notionSetup').catch(() => ({}) as Record<string, unknown>)).notionSetup;
  renderSettings();
  applyLanguage(resolveLanguage(settings.uiLanguage));
  const requested = new URLSearchParams(location.search).get('view');
  document.body.classList.toggle('tab', requested !== null); // opened as a full page, not from the toolbar
  if (!hasConsent()) show('welcome');
  else show(requested === 'settings' || settingUp ? 'settings' : 'export');
}

void init();
