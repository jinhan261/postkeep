// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mock, state } = vi.hoisted(() => {
  const state = { sync: {} as Record<string, any>, local: {} as Record<string, any>, session: {} as Record<string, any>, active: {} as any, xTabs: [] as any[], answer: (_id: number, _m: any): any => null };
  const area = (name: 'sync' | 'local' | 'session') => ({
    get: async (keys: string | string[]) => Object.fromEntries([keys].flat().filter((k) => k in state[name]).map((k) => [k, state[name][k]])),
    set: async (patch: any) => { Object.assign(state[name], patch); },
    remove: async (keys: string | string[]) => { for (const key of [keys].flat()) delete state[name][key]; },
  });
  return { state, mock: {
    storage: { sync: area('sync'), local: area('local'), session: area('session') },
    tabs: {
      query: async (q: any) => (q.url ? state.xTabs : [state.active]),
      sendMessage: async (id: number, m: any) => state.answer(id, m),
      reload: vi.fn(async () => {}), create: vi.fn(async (_options: any) => {}),
    },
    runtime: { id: 'x', sendMessage: vi.fn(), reload: vi.fn(), getURL: (path: string) => `chrome-extension://x${path}`, getContexts: async (): Promise<unknown[]> => [] },
  } };
});
vi.mock('wxt/browser', () => ({ browser: mock }));
/** The folder chosen for posts, what Chrome says about it, and how many Postkeep tabs are open. */
const disk = vi.hoisted(() => ({ folder: undefined as { name: string } | undefined, state: 'ready', tabs: 1, picked: undefined as { name: string } | undefined, allows: true }));
vi.mock('@/lib/folder', () => ({
  getFolder: async () => disk.folder, setFolder: async (folder: any) => { disk.folder = folder; }, folderState: async () => disk.state,
  canPickFolder: () => true, pickFolder: async () => disk.picked, askToWrite: async () => disk.allows,
}));

const html = readFileSync('entrypoints/popup/index.html', 'utf8').match(/<body>([\s\S]*)<script/)![1];
const $ = (id: string) => document.getElementById(id) as HTMLElement;
const info = { preview: { author: { name: 'A', handle: 'a' }, title: '', text: 'Hello', contents: { images: 2, videos: 0, posts: 0 } }, kind: 'tweet', threadLength: 1 };
/** Numbers stick to their units with a space that does not break. */
const plain = (id: string) => $(id).textContent!.replaceAll('\u00a0', ' ');
const gone = () => { throw new Error('Receiving end does not exist.'); };
async function openPopup() {
  document.body.innerHTML = html;
  vi.resetModules();
  await import('./main');
  await vi.waitFor(() => expect(['welcome', 'export', 'settings', 'folder'].some((id) => !$(id).hidden)).toBe(true));
}

describe('popup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.sync = { uiLanguage: 'en', privacyConsentVersion: 1, exportFormats: ['markdown'] };
    state.local = {};
    state.session = {};
    state.active = { id: 1, url: 'https://x.com/a/status/1' };
    state.xTabs = [];
    state.answer = () => info;
    Object.assign(disk, { folder: undefined, state: 'ready', tabs: 1, picked: undefined, allows: true });
    history.replaceState(null, '', '/popup.html');
    sessionStorage.clear();
    mock.runtime.getContexts = async () => Array(disk.tabs).fill({});
  });

  it('starts with one click on “Agree and enable”', async () => {
    delete state.sync.privacyConsentVersion;
    delete state.sync.exportFormats;
    await openPopup();
    expect($('welcome').hidden).toBe(false);
    expect($('welcome').textContent).toContain('you agree that Postkeep may read');
    expect(state.sync.privacyConsentVersion).toBeUndefined();
    $('enable').click();
    await vi.waitFor(() => expect($('export').hidden).toBe(false));
    expect(state.sync).toMatchObject({ privacyConsentVersion: 1, exportFormats: ['markdown', 'pdf'] });
  });
  it('keeps the formats of someone who withdrew consent and came back', async () => {
    delete state.sync.privacyConsentVersion;
    await openPopup();
    $('enable').click();
    await vi.waitFor(() => expect($('export').hidden).toBe(false));
    expect(state.sync.exportFormats).toEqual(['markdown']);
  });
  it('asks again when the thread choice changes', async () => {
    state.answer = (_id, m) => ({ ...info, threadLength: 3, preview: { ...info.preview, contents: { images: m.thread ? 5 : 2, videos: 0, posts: 0 } } });
    await openPopup();
    await vi.waitFor(() => expect(plain('contents')).toBe('Text, 5 images'));
    ($('thread') as HTMLInputElement).click();
    await vi.waitFor(() => expect(plain('contents')).toBe('Text, 2 images'));
  });
  it('offers to reload X pages that were open before, and only those', async () => {
    state.active = { id: 9 };
    state.xTabs = [{ id: 2 }, { id: 3 }, { id: 4, discarded: true }];
    state.answer = (id) => (id === 2 ? gone() : null);
    await openPopup();
    await vi.waitFor(() => expect($('emptyRibbon').textContent).toContain('Reload X page'));
    $('emptyRibbon').querySelector('button')!.click();
    await vi.waitFor(() => expect($('exportFeedback').textContent).toContain('Reloaded'));
    expect(mock.tabs.reload.mock.calls).toEqual([[2]]);
  });
  it('waits for a post that is still loading instead of asking for a reload', async () => {
    let asked = 0;
    state.answer = () => ((asked += 1) < 3 ? { loading: true } : info);
    await openPopup();
    await vi.waitFor(() => expect($('emptyTitle').textContent).toBe('Reading this post…'));
    await vi.waitFor(() => expect($('post').hidden).toBe(false), { timeout: 3000 });
    expect($('postText').textContent).toBe('Hello');
  });
  it('asks for a reload when Postkeep is not running on the page', async () => {
    state.answer = gone;
    await openPopup();
    await vi.waitFor(() => expect($('emptyTitle').textContent).toBe('Reload this page'));
  });
  it('starts in English, also in a Chinese browser', async () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('zh-CN');
    state.sync = {};
    await openPopup();
    expect($('enable').textContent).toBe('Agree and enable');
    expect($('welcome').querySelector('.language')!.textContent).toBe('中文');
  });
  it('switches the language on every screen, with a button named in the other language', async () => {
    const button = (view: string) => $(view).querySelector<HTMLElement>('.language')!;
    delete state.sync.privacyConsentVersion;
    await openPopup();
    expect(button('welcome').textContent).toBe('中文');
    button('welcome').click();
    await vi.waitFor(() => expect($('enable').textContent).toBe('同意并启用'));
    expect(state.sync.uiLanguage).toBe('zh');
    state.sync.privacyConsentVersion = 1;
    await openPopup();
    await vi.waitFor(() => expect(plain('contents')).toBe('正文、2 张图片'));
    expect(button('export').textContent).toBe('English');
    button('export').click();
    await vi.waitFor(() => expect(plain('contents')).toBe('Text, 2 images'));
    expect($('post').textContent).toContain('Folder');
    $('openSettings').click();
    button('settings').click();
    expect($('settings').textContent).toContain('保存方式');
    expect(state.sync.uiLanguage).toBe('zh');
  });
  it('names the first format after what this post gives', async () => {
    await openPopup();
    await vi.waitFor(() => expect($('post').querySelector('[data-export="markdown"]')!.textContent).toBe('Folder'));
    state.answer = () => ({ ...info, preview: { ...info.preview, contents: { images: 0, videos: 0, posts: 0 } } });
    await openPopup();
    await vi.waitFor(() => expect($('post').querySelector('[data-export="markdown"]')!.textContent).toBe('Markdown file'));
  });
  it('keeps at least one format on', async () => {
    await openPopup();
    $('openSettings').click();
    const markdown = document.querySelector<HTMLInputElement>('input[name="format"][value="markdown"]')!;
    markdown.click();
    expect(markdown.checked).toBe(true);
    expect($('notionFeedback').textContent).toBe('Keep at least one format on.');
    expect(state.sync.exportFormats).toEqual(['markdown']);
  });
  describe('connecting Notion', () => {
    const archive = { title: 'Postkeep Archive', databaseId: 'db', parentPageId: 'sync' };
    const message = () => $('notionFeedback').textContent;
    const submit = (form: string) => $(form).dispatchEvent(new Event('submit', { cancelable: true }));
    async function enterToken(...replies: any[]) {
      for (const reply of replies) mock.runtime.sendMessage.mockResolvedValueOnce(reply);
      await openPopup();
      $('openSettings').click();
      $('notionToggle').click();
      expect($('notionForm').hidden).toBe(false);
      ($('token') as HTMLInputElement).value = ' ntn_\u200btest ';
      submit('notionForm');
    }

    it('needs only the token when there is an archive already', async () => {
      await enterToken({ targets: [archive, { title: 'Sync', parentPageId: 'sync' }] });
      await vi.waitFor(() => expect(message()).toBe('Connected. Posts go to “Postkeep Archive”.'));
      expect(mock.runtime.sendMessage).toHaveBeenCalledWith({ type: 'xstash:notion-targets', token: 'ntn_test' });
      expect(state.local.notionToken).toBe('ntn_test');
      expect(state.sync).toMatchObject({ notionDbId: 'db', notionParentPageId: 'sync', exportFormats: ['markdown', 'notion'] });
      expect($('notionConnected').hidden).toBe(false);
    });
    it('does not blame the network when Postkeep itself is out of date, and offers to restart it', async () => {
      await enterToken(undefined); // a background from before an update does not know the question
      await vi.waitFor(() => expect(message()).toContain('This is not your network'));
      expect($('restart').hidden).toBe(false);
      $('restart').click();
      expect(mock.runtime.reload).toHaveBeenCalledTimes(1);
      mock.runtime.sendMessage.mockResolvedValueOnce({ error: 'network-error' });
      submit('notionForm');
      await vi.waitFor(() => expect(message()).toContain('Could not reach Notion'));
      expect($('restart').hidden).toBe(true);
    });
    it('cleans a pasted token, and does not send one that cannot be right', async () => {
      await enterToken({ targets: [archive] });
      await vi.waitFor(() => expect(state.local.notionToken).toBe('ntn_test'));
      state.local = {};
      state.sync.exportFormats = ['markdown'];
      await enterToken();
      ($('token') as HTMLInputElement).value = '••••••';
      mock.runtime.sendMessage.mockClear();
      submit('notionForm');
      await vi.waitFor(() => expect(message()).toContain('not valid'));
      expect(mock.runtime.sendMessage).not.toHaveBeenCalled();
    });
    it('leaves the steps open in a tab when it goes to Notion from the popup', async () => {
      await openPopup();
      $('openSettings').click();
      $('notionToggle').click();
      document.querySelector<HTMLElement>('.notion-link')!.click();
      await vi.waitFor(() => expect(mock.tabs.create).toHaveBeenCalledTimes(2));
      expect(mock.tabs.create.mock.calls.map(([o]) => o)).toEqual([
        { url: 'chrome-extension://x/popup.html?view=settings', active: false }, { url: 'https://www.notion.so/my-integrations' },
      ]);
    });
    it('lets the user choose between several pages', async () => {
      await enterToken({ targets: [{ title: 'Notes', parentPageId: 'n' }, { title: 'Sync', parentPageId: 'sync' }] });
      await vi.waitFor(() => expect($('notionPlace').hidden).toBe(false));
      const select = $('place') as HTMLSelectElement;
      expect([...select.options].map((o) => o.text)).toEqual(['Notes', 'Sync', 'Somewhere else…']);
      expect(select.value).toBe('0');
      expect([$('placeHelp').hidden, $('placeLink').hidden]).toEqual([true, true]);
      select.value = '1';
      submit('notionPlace');
      await vi.waitFor(() => expect(state.sync.notionParentPageId).toBe('sync'));
    });
    it('explains what to do when the connection has no page, and is still there after a visit to Notion', async () => {
      await enterToken({ targets: [] });
      await vi.waitFor(() => expect($('placeHelp').hidden).toBe(false));
      expect(state.sync.exportFormats).toEqual(['markdown']); // not on offer yet

      await openPopup(); // it closed while the user was in Notion
      expect($('settings').hidden).toBe(false);
      expect($('placeHelp').hidden).toBe(false);
      expect(mock.runtime.sendMessage).toHaveBeenCalledTimes(1); // opening does not send the token
      mock.runtime.sendMessage.mockResolvedValueOnce({ targets: [] }).mockResolvedValueOnce({ targets: [archive] });
      submit('notionPlace');
      await vi.waitFor(() => expect(message()).toContain('No page to be seen yet'));
      ($('link') as HTMLInputElement).value = 'https://app.notion.com/p/0123456789abcdef0123456789abcdef?v=fedcba9876543210fedcba9876543210';
      submit('notionPlace');
      await vi.waitFor(() => expect(state.sync.notionDbId).toBe('db'));
      expect(mock.runtime.sendMessage).toHaveBeenLastCalledWith({ type: 'xstash:notion-targets', token: 'ntn_test', link: '0123456789abcdef0123456789abcdef' });
      expect(state.session.notionSetup).toBeUndefined();
    });
    it('deletes the token when the setup is cancelled', async () => {
      await enterToken({ targets: [] });
      await vi.waitFor(() => expect($('notionPlace').hidden).toBe(false));
      $('cancelPlace').click();
      await vi.waitFor(() => expect(state.local.notionToken).toBeUndefined());
      expect(($('notionToggle') as HTMLInputElement).checked).toBe(false);
    });
    it('moves to another place, and keeps the current one on cancel', async () => {
      state.local.notionToken = 't';
      Object.assign(state.sync, { notionParentPageId: 'old', notionDbId: 'olddb', exportFormats: ['notion'] });
      mock.runtime.sendMessage.mockResolvedValue({ targets: [{ title: 'New', parentPageId: 'new' }] });
      await openPopup();
      $('openSettings').click();
      $('change').click();
      await vi.waitFor(() => expect($('notionPlace').hidden).toBe(false));
      $('cancelPlace').click();
      expect(state.sync.notionDbId).toBe('olddb');
      expect($('notionConnected').hidden).toBe(false);
      $('change').click();
      await vi.waitFor(() => expect($('notionPlace').hidden).toBe(false));
      submit('notionPlace');
      await vi.waitFor(() => expect(state.sync.notionParentPageId).toBe('new'));
      expect(state.sync.notionDbId).toBeUndefined(); // another page gets its own archive
    });
  });
  it('deletes the Notion token only after a second click', async () => {
    state.local.notionToken = 't';
    Object.assign(state.sync, { notionParentPageId: 'p', exportFormats: ['markdown', 'notion'] });
    await openPopup();
    $('openSettings').click();
    $('disconnect').click();
    expect($('disconnect').textContent).toBe('Really disconnect?');
    expect(state.local.notionToken).toBe('t');
    $('disconnect').click();
    await vi.waitFor(() => expect(state.local.notionToken).toBeUndefined());
    expect(state.sync.exportFormats).toEqual(['markdown']);
  });

  describe('the folder for posts', () => {
    const saveTo = () => $('saveTo') as HTMLSelectElement;
    const options = () => [...saveTo().options].map(({ textContent }) => textContent);
    const select = (value: string) => { saveTo().value = value; saveTo().dispatchEvent(new Event('change')); };
    const openFolderPage = async () => { history.replaceState(null, '', '/popup.html?view=folder'); await openPopup(); };
    const reopened = () => mock.runtime.sendMessage.mock.calls.filter(([m]: any) => m.type === 'xstash:reopen').length;

    it('is the downloads folder at first, and is chosen in a tab', async () => {
      await openPopup();
      $('openSettings').click();
      expect(options()).toEqual(['Downloads', 'Choose a folder…']);
      expect($('allowFolder').hidden).toBe(true);
      expect($('saveToArea').hidden).toBe(false);
      select('choose');
      expect(mock.tabs.create).toHaveBeenCalledWith({ url: 'chrome-extension://x/popup.html?view=folder' });
      expect(saveTo().value).toBe('downloads'); // nothing has changed yet
    });
    it('is chosen first and then remembered by Chrome', async () => {
      await openFolderPage();
      expect($('folder').hidden).toBe(false);
      expect(($('keepFolder') as HTMLButtonElement).disabled).toBe(true);
      $('pickFolder').click(); // and closes the dialog again
      await new Promise((resolve) => setTimeout(resolve));
      expect(reopened()).toBe(0);
      disk.picked = { name: 'Notes' };
      $('pickFolder').click();
      await vi.waitFor(() => expect(reopened()).toBe(1));
      expect(disk.folder).toEqual({ name: 'Notes' });

      disk.state = 'permission'; // as Chrome does when the page is left
      await openFolderPage();
      expect($('folderNow').textContent).toBe('One step left: let Chrome remember “Notes”.');
      disk.allows = false;
      $('keepFolder').click();
      await vi.waitFor(() => expect($('folderFeedback').textContent).toContain('Allow on every visit'));
      expect(reopened()).toBe(1);
      disk.allows = true;
      $('keepFolder').click();
      await vi.waitFor(() => expect(reopened()).toBe(2));

      await openFolderPage(); // “Allow this time” does not last
      expect($('folderFeedback').textContent).toContain('has not remembered it yet');
      disk.state = 'ready';
      await openFolderPage();
      expect($('folderSteps').hidden).toBe(true);
      expect($('folderNow').textContent).toContain('From now on, posts go to “Notes”');
    });
    it('can be the downloads folder again', async () => {
      disk.folder = { name: 'Notes' };
      await openPopup();
      $('openSettings').click();
      await vi.waitFor(() => expect(options()).toEqual(['Downloads', 'Notes', 'Another folder…']));
      expect(saveTo().value).toBe('folder');
      select('downloads');
      await vi.waitFor(() => expect(options()).toEqual(['Downloads', 'Choose a folder…']));
      expect(disk.folder).toBeUndefined();
    });
    it('says so when Chrome has taken the permission back', async () => {
      Object.assign(disk, { folder: { name: 'Notes' }, state: 'permission' });
      await openPopup();
      $('openSettings').click();
      await vi.waitFor(() => expect($('folderLost').textContent).toContain('no longer allows writing to “Notes”'));
      expect($('allowFolder').textContent).toBe('Allow again');
    });
    it('asks for another folder when the chosen one is gone', async () => {
      Object.assign(disk, { folder: { name: 'Notes' }, state: 'gone' });
      await openFolderPage();
      expect($('folderNow').textContent).toContain('“Notes” cannot be found');
      expect($('folderSteps').hidden).toBe(false);
      expect(($('keepFolder') as HTMLButtonElement).disabled).toBe(true);
      expect($('allowFolder').textContent).toBe('Choose folder');
    });
    it('waits until other Postkeep pages are closed, because only then the answer is certain', async () => {
      Object.assign(disk, { picked: { name: 'Notes' }, tabs: 2 });
      await openFolderPage();
      $('pickFolder').click();
      await vi.waitFor(() => expect($('folderFeedback').textContent).toContain('Close the other open Postkeep pages'));
      expect(disk.folder).toBeUndefined();
      expect(reopened()).toBe(0);
    });
  });
});
