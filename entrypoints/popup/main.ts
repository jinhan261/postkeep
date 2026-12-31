import { browser } from 'wxt/browser';
import { pageText, resolveLanguage, type Language } from '@/lib/i18n';
import { isDetailPath } from '@/lib/ids';
import { sendToBackground, type PageAction, type PageInfoReply, type PageRequest } from '@/lib/messages';
import { askToWrite, canPickFolder, folderState, getFolder, pickFolder, setFolder } from '@/lib/folder';
import type { FilenameStyle } from '@/lib/naming';
import type { NotionTarget } from '@/lib/notion/client';
import {
  disconnectNotion, getSettings, setSettings, parseNotionId, resolveExportFormats, PRIVACY_CONSENT_VERSION,
  type ExportFormat, type Settings,
} from '@/lib/settings';
import { choice, GEAR, GLOBE, iconFor, ICONS, ribbon } from '@/lib/ui/parts';
import { COPY, type PopupCopy } from './copy';
import { guidePicture, type GuideStep } from './guide';

type View = 'welcome' | 'export' | 'settings' | 'folder';
/** Texts without parameters, which the page can name in `data-i18n`. */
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
/** The folder the user chose for posts, and whether Postkeep can write there now. */
let folder: { handle: FileSystemDirectoryHandle; state: 'ready' | 'permission' | 'gone' } | undefined;
let tab: { id?: number; url?: string } | undefined;
const t = () => COPY[language];

const isConnected = () => !!settings.notionToken && !!(settings.notionParentPageId || settings.notionDbId);
const hasConsent = () => settings.privacyConsentVersion === PRIVACY_CONSENT_VERSION;

function setFeedback(id: string, message = '', kind: 'ok' | 'error' = 'ok'): void {
  const el = $(id);
  el.textContent = message;
  el.hidden = !message;
  el.classList.toggle('error', kind === 'error');
  if (id === 'notionFeedback') $('restart').hidden = message !== t().notAnswering;
}

// Views ---------------------------------------------------------------------------------

function applyLanguage(next: Language): void {
  language = next;
  document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en';
  for (const el of all('[data-i18n]')) el.textContent = t()[el.dataset.i18n as TextKey];
  for (const list of all('.points')) {
    list.replaceChildren(...t().privacyPoints.map(([about, rest]) => {
      const item = document.createElement('li');
      item.append(Object.assign(document.createElement('b'), { textContent: about }), rest);
      return item;
    }));
  }
  for (const el of all('.guide')) el.innerHTML = guidePicture(el.dataset.guide as GuideStep, next);
  // Named in the other language, so that whoever needs it can read it.
  for (const button of all<HTMLButtonElement>('.language')) {
    button.innerHTML = GLOBE;
    button.append(next === 'zh' ? 'English' : '中文');
    button.lang = next === 'zh' ? 'en' : 'zh-CN';
  }
  $('openSettings').innerHTML = GEAR;
  $('openSettings').append(t().settings);
  $('closeSettings').title = t().back;
  $('closeSettings').setAttribute('aria-label', t().back);
  $('closeFolder').title = t().back;
  $('closeFolder').setAttribute('aria-label', t().back);
  resetDisconnect();
  renderNotion();
  renderFolder();
}

function show(next: View): void {
  view = next;
  for (const id of ['welcome', 'export', 'settings', 'folder'] as const) $(id).hidden = id !== next;
  if (next === 'export') void renderExport();
  window.scrollTo(0, 0);
}

function renderNotion(): void {
  const wanted = $<HTMLInputElement>('notionToggle').checked;
  const connected = isConnected();
  const choosing = moving || (!!settings.notionToken && !connected);
  $('notionState').textContent = connected ? t().notionOn : t().notionOff;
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
  renderFolder();
}

// Export view ---------------------------------------------------------------------------

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** `undefined` means that Postkeep is not running on that page. */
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

/** What can be done next stands on the bookmark. `where` also shows which button on X to look for. */
function showEmpty(title: string, text: string, { where = false, busy = false } = {}, ...actions: { label: string; run: () => void }[]): void {
  $('post').hidden = true;
  $('threadRow').hidden = true;
  $('empty').hidden = false;
  $('contents').textContent = '';
  $('emptyTitle').textContent = title;
  $('emptyText').textContent = text;
  $('emptyWhere').innerHTML = where ? WHERE : '';
  $('emptyRibbon').toggleAttribute('data-busy', busy);
  $('emptyActions').replaceChildren(...actions.map(({ label, run }) => {
    const button = choice(document.createElement('button'), label);
    button.addEventListener('click', run);
    return button;
  }));
}

/** X pages opened before Postkeep was installed or updated: it cannot work there until they are reloaded. */
async function findStaleTabs(): Promise<number[]> {
  const tabs = await browser.tabs.query({ url: ['*://x.com/*', '*://twitter.com/*'] });
  const stale = await Promise.all(tabs.filter(({ id, discarded }) => id !== undefined && !discarded).map(async ({ id }) => {
    // A page that is slow to answer is running Postkeep, so it does not count.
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
  // Only X tabs expose their address to Postkeep; everything else reads as undefined.
  const url = tab?.url && /^https?:\/\/(?:[\w-]+\.)?(?:x|twitter)\.com\//.test(tab.url) ? new URL(tab.url) : null;
  const openX = { label: t().openX, run: () => { void browser.tabs.create({ url: 'https://x.com/' }); } };
  if (!url) {
    showEmpty(t().readyTitle, t().readyText, { where: true }, openX);
    const stale = await findStaleTabs();
    if (outdated() || !stale.length) return;
    showEmpty(t().readyTitle, t().staleText, { where: true }, {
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
    if (!tries) showEmpty(t().loadingTitle, t().loadingText, { busy: true });
    await pause(500);
    info = await ask();
  }
  if (outdated()) return;
  if (info === undefined || (info === null && isDetailPath(url.pathname))) {
    showEmpty(t().reloadTitle, t().reloadText, {}, reload);
    return;
  }
  if (info === null) { showEmpty(t().notDetailTitle, t().notDetailText, { where: true }); return; }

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
  $('threadLabel').textContent = shared.thread;
  $('threadHint').textContent = shared.threadHint(info.threadLength);
  for (const button of all<HTMLButtonElement>('[data-export]')) {
    const to = button.dataset.export as ExportFormat;
    choice(button, shared.formats(contents)[to], { icon: iconFor(to, contents), hint: shared.formatNotes(contents)[to] });
    button.hidden = !formats.includes(to);
  }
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
  const ok = await setSettings(patch).then(() => true, (error) => { console.error('[Postkeep] settings save failed', error); return false; });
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
    setTimeout(renderFolder); // once it is clear whether this format may be switched off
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
    case 'network-error': return t().notionNetworkError;
    case 'no-response': case 'reloaded': return t().notAnswering;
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
  const token = field.value.replace(/[\s\p{Cf}]/gu, ''); // also the invisible characters that come along when copying
  if (!token) { fail(field, t().tokenRequired); return; }
  if (!/^[\x21-\x7e]+$/.test(token)) { fail(field, t().invalidToken); return; } // cannot even be sent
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
for (const link of all<HTMLAnchorElement>('.notion-link')) {
  link.addEventListener('click', (event) => {
    void remember(true);
    if (document.body.classList.contains('tab')) return;
    // The popup closes as soon as Notion opens, so leave the steps in a tab right before it.
    event.preventDefault();
    void browser.tabs.create({ url: browser.runtime.getURL('/popup.html?view=settings'), active: false }).then(() => browser.tabs.create({ url: link.href }));
  });
}
$('restart').addEventListener('click', () => browser.runtime.reload());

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

// Where files go ------------------------------------------------------------------------------

const FOLDER_PAGE = '/popup.html?view=folder';

async function readFolder(): Promise<void> {
  const handle = await getFolder().catch(() => undefined);
  folder = handle && { handle, state: await folderState(handle).catch(() => 'permission' as const) };
  renderFolder();
}

/** The row in the settings, and the page with the steps. */
function renderFolder(): void {
  const name = folder?.handle.name ?? '';
  $('saveToArea').hidden = !$<HTMLInputElement>('folderToggle').checked || (!folder && !canPickFolder());
  const gone = folder?.state === 'gone', done = folder?.state === 'ready';
  setFeedback('folderLost', !folder || done ? '' : gone ? t().folderGone(name) : t().folderLost(name), 'error');
  $('allowFolder').hidden = !folder || done;
  $('allowFolder').textContent = gone ? t().pick : t().allowFolder;
  $('saveTo').replaceChildren(...[['downloads', t().downloads], ...(folder ? [['folder', name]] : []), ['choose', folder ? t().chooseOther : t().chooseFolder]]
    .map(([value, textContent]) => Object.assign(document.createElement('option'), { value, textContent })));
  $<HTMLSelectElement>('saveTo').value = folder ? 'folder' : 'downloads';

  const picked = !!folder && !gone;
  $('folderNow').textContent = !folder ? t().folderUnset : gone ? t().folderGone(name) : done ? t().folderSet(name) : t().folderHalf(name);
  $('folderSteps').hidden = done;
  $('folderStep1Text').textContent = picked ? t().folderPicked(name) : t().folderStep1Text;
  $('pickFolder').textContent = picked ? t().pickAgain : t().pick;
  $('pickFolder').classList.toggle('primary', !picked);
  $('keepFolder').classList.toggle('primary', picked);
  $<HTMLButtonElement>('keepFolder').disabled = !picked;
  $('otherFolder').hidden = !done;
  $('useDownloads').hidden = !folder;
}

function openFolderPage(): void {
  if (document.body.classList.contains('tab')) show('folder');
  else void browser.tabs.create({ url: browser.runtime.getURL(FOLDER_PAGE as never) });
}

/** Chrome tells whether it will remember the folder only once this page has been left. The background brings it back. */
const reopen = () => sendToBackground({ type: 'xstash:reopen' });

/** While another Postkeep tab is open, Chrome keeps even a permission that will not last, so nobody could tell. */
async function alone(): Promise<boolean> {
  setFeedback('folderFeedback');
  const tabs = await browser.runtime.getContexts({ contextTypes: ['TAB'] });
  if (tabs.length > 1) setFeedback('folderFeedback', t().folderTabs, 'error');
  return tabs.length <= 1;
}

async function chooseFolder(): Promise<void> {
  try {
    if (!await alone()) return;
    const picked = await pickFolder();
    if (!picked) return;
    await setFolder(picked);
    await reopen();
  } catch (error) {
    console.error('[Postkeep] could not choose a folder', error);
    setFeedback('folderFeedback', t().folderError, 'error');
  }
}
async function useDownloads(): Promise<void> {
  await setFolder(undefined);
  await readFolder();
}

$('saveTo').addEventListener('change', () => {
  const { value } = $<HTMLSelectElement>('saveTo');
  renderFolder(); // choosing a folder takes more than this; until then nothing has changed
  if (value === 'downloads') void useDownloads();
  else if (value === 'choose') openFolderPage();
});
$('allowFolder').addEventListener('click', openFolderPage);
for (const id of ['pickFolder', 'otherFolder']) $(id).addEventListener('click', () => void chooseFolder());
$('useDownloads').addEventListener('click', () => { setFeedback('folderFeedback'); void useDownloads(); });
$('keepFolder').addEventListener('click', async () => {
  if (!await alone()) return;
  const allowed = await askToWrite(folder!.handle).catch(() => false);
  if (!allowed) { setFeedback('folderFeedback', t().folderAgain, 'error'); return; }
  sessionStorage.setItem('asked', '1');
  await reopen();
});
$('closeFolder').addEventListener('click', () => { renderSettings(); show('settings'); });

// Header and first run ----------------------------------------------------------------------

for (const el of all('.ribbon')) ribbon(el);
$('welcome').querySelector('.where')!.innerHTML = WHERE;
// What the bookmark looks like on X; here it is only a picture.
$('welcome').querySelector('.choices')!.append(...(['markdown', 'pdf', 'notion'] as const).map((format) =>
  Object.assign(document.createElement('div'), { className: 'choice', innerHTML: `${ICONS[format]}<span>${format === 'markdown' ? '<b data-i18n="folder"></b>' : `<b>${{ pdf: 'PDF', notion: 'Notion' }[format]}</b>`}</span>` })));

function chooseLanguage(next: Language): void {
  applyLanguage(next);
  settings.uiLanguage = next;
  void setSettings({ uiLanguage: next });
}
for (const button of all('.language')) {
  button.addEventListener('click', () => {
    chooseLanguage(language === 'zh' ? 'en' : 'zh');
    if (view === 'export') void renderExport();
  });
}
for (const row of all('[data-format]')) row.insertAdjacentHTML('afterbegin', ICONS[row.dataset.format as ExportFormat]);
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
  const folderRead = readFolder();
  settings = await getSettings();
  settingUp = !isConnected() && !!(await browser.storage.session.get('notionSetup').catch(() => ({}) as Record<string, unknown>)).notionSetup;
  renderSettings();
  applyLanguage(resolveLanguage(settings.uiLanguage));
  const requested = new URLSearchParams(location.search).get('view');
  document.body.classList.toggle('tab', requested !== null); // opened as a full page, not from the toolbar
  if (settingUp && requested !== null) document.title = t().guideTitle; // to be found again among other tabs
  if (requested === 'folder') {
    await folderRead;
    document.title = t().folderPageTitle;
    if (sessionStorage.getItem('asked') && folder?.state === 'permission') setFeedback('folderFeedback', t().folderAgain, 'error');
    sessionStorage.removeItem('asked');
  }
  if (!hasConsent()) show('welcome');
  else if (requested === 'folder') show('folder');
  else show(requested === 'settings' || settingUp ? 'settings' : 'export');
}

void init();
