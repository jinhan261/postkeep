// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mock, state } = vi.hoisted(() => {
  const state = { sync: {} as Record<string, any>, local: {} as Record<string, any>, active: {} as any, xTabs: [] as any[], answer: (_id: number, _m: any): any => null };
  const area = (name: 'sync' | 'local') => ({
    get: async (keys: string[]) => Object.fromEntries(keys.filter((k) => k in state[name]).map((k) => [k, state[name][k]])),
    set: async (patch: any) => { Object.assign(state[name], patch); },
    remove: async (keys: string | string[]) => { for (const key of [keys].flat()) delete state[name][key]; },
  });
  return { state, mock: {
    storage: { sync: area('sync'), local: area('local'), session: { get: async () => ({}), set: async () => {}, remove: async () => {} } },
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
const info = { title: 'Hello', handle: 'a', kind: 'tweet', threadLength: 1 };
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
    state.active = { id: 1, url: 'https://x.com/a/status/1' };
    state.xTabs = [];
    state.answer = () => info;
  });

  it('starts with one click on “Agree and enable”', async () => {
    delete state.sync.privacyConsentVersion;
    await openPopup();
    expect($('welcome').hidden).toBe(false);
    expect($('welcome').textContent).toContain('you agree that XStash may read');
    expect(state.sync.privacyConsentVersion).toBeUndefined();
    $('enable').click();
    await vi.waitFor(() => expect($('export').hidden).toBe(false));
    expect(state.sync).toMatchObject({ privacyConsentVersion: 1, exportFormats: ['markdown', 'pdf'] });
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
    expect($('postTitle').textContent).toBe('Hello');
  });
  it('asks for a reload when XStash is not running on the page', async () => {
    state.answer = gone;
    await openPopup();
    await vi.waitFor(() => expect($('emptyTitle').textContent).toBe('Reload this page'));
  });
  it('says what is missing from copied Markdown', async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, language: 'en', clipboard: { writeText } });
    state.answer = (_id, m) => (m.type === 'xstash:page-markdown' ? { markdown: '# x', note: 'Only part of this post was visible' } : info);
    await openPopup();
    await vi.waitFor(() => expect($('post').hidden).toBe(false));
    $('copy').click();
    await vi.waitFor(() => expect($('exportFeedback').textContent).toBe('Copied. Only part of this post was visible'));
    expect($('exportFeedback').classList.contains('warning')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('# x');
    vi.unstubAllGlobals();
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
