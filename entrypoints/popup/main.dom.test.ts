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
      reload: vi.fn(async () => {}), create: vi.fn(),
    },
    runtime: { id: 'x', sendMessage: vi.fn() },
  } };
});
vi.mock('wxt/browser', () => ({ browser: mock }));

const html = readFileSync('entrypoints/popup/index.html', 'utf8').match(/<body>([\s\S]*)<script/)![1];
const $ = (id: string) => document.getElementById(id) as HTMLElement;
const info = { preview: { author: { name: 'A', handle: 'a' }, title: '', text: 'Hello', contents: { images: 2, videos: 0, posts: 0 } }, kind: 'tweet', threadLength: 1 };
const gone = () => { throw new Error('Receiving end does not exist.'); };
async function openPopup() {
  document.body.innerHTML = html;
  vi.resetModules();
  await import('./main');
  await vi.waitFor(() => expect(['welcome', 'export', 'settings'].some((id) => !$(id).hidden)).toBe(true));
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
  });

  it('starts with one click on “Agree and enable”', async () => {
    delete state.sync.privacyConsentVersion;
    delete state.sync.exportFormats;
    await openPopup();
    expect($('welcome').hidden).toBe(false);
    expect($('welcome').textContent).toContain('you agree that XStash may read');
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
    await vi.waitFor(() => expect($('contents').textContent).toBe('Text, 5 images'));
    ($('thread') as HTMLInputElement).click();
    await vi.waitFor(() => expect($('contents').textContent).toBe('Text, 2 images'));
  });
  it('offers to reload X pages that were open before, and only those', async () => {
    state.active = { id: 9 };
    state.xTabs = [{ id: 2 }, { id: 3 }, { id: 4, discarded: true }];
    state.answer = (id) => (id === 2 ? gone() : null);
    await openPopup();
    await vi.waitFor(() => expect($('emptyActions').textContent).toContain('Reload the open X page'));
    $('emptyActions').querySelector('button')!.click();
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
  it('asks for a reload when XStash is not running on the page', async () => {
    state.answer = gone;
    await openPopup();
    await vi.waitFor(() => expect($('emptyTitle').textContent).toBe('Reload this page'));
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
    const archive = { title: 'XStash Archive', databaseId: 'db', parentPageId: 'sync' };
    const message = () => $('notionFeedback').textContent;
    const submit = (form: string) => $(form).dispatchEvent(new Event('submit', { cancelable: true }));
    async function enterToken(...replies: any[]) {
      for (const reply of replies) mock.runtime.sendMessage.mockResolvedValueOnce(reply);
      await openPopup();
      $('openSettings').click();
      $('notionToggle').click();
      expect($('notionForm').hidden).toBe(false);
      ($('token') as HTMLInputElement).value = ' ntn_test ';
      submit('notionForm');
    }

    it('needs only the token when there is an archive already', async () => {
      await enterToken({ targets: [archive, { title: 'Sync', parentPageId: 'sync' }] });
      await vi.waitFor(() => expect(message()).toBe('Connected. Posts go to “XStash Archive”.'));
      expect(mock.runtime.sendMessage).toHaveBeenCalledWith({ type: 'xstash:notion-targets', token: 'ntn_test' });
      expect(state.local.notionToken).toBe('ntn_test');
      expect(state.sync).toMatchObject({ notionDbId: 'db', notionParentPageId: 'sync', exportFormats: ['markdown', 'notion'] });
      expect($('notionConnected').hidden).toBe(false);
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
});
