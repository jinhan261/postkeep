// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { send, state } = vi.hoisted(() => ({ send: vi.fn(), state: { doc: null as any } }));
vi.mock('wxt/browser', () => ({ browser: { runtime: { id: 'x', sendMessage: send } } }));
vi.mock('./resolve', () => ({ resolveDocument: () => state.doc }));
vi.mock('./settings', () => ({ getPagePreferences: async () => ({ formats: [], lang: 'en', frontmatter: false, filenameStyle: 'title' }) }));
import { handleProgress, runExport } from './export';

const target = { id: '1', article: null, wholeThread: false };
const base = {
  kind: 'tweet', blocks: [{ type: 'paragraph', runs: [{ content: 'hello' }] }],
  meta: { id: '1', url: 'https://x.com/a/status/1', author: { name: 'A', handle: 'a' }, createdAt: '2026-01-01T00:00:00.000Z' },
};
/** What the newest bookmark says. */
const shown = () => {
  const host = [...document.querySelectorAll('.xstash-ribbon')].filter((el) => el.shadowRoot!.querySelector('.slot[data-open]')).at(-1)!;
  const el = host.shadowRoot!.querySelector('.status:not(.leaving)') as HTMLElement;
  const buttons = [...el.querySelectorAll<HTMLButtonElement>('.choice')];
  const count = el.querySelector<HTMLElement>('.count');
  return {
    kind: el.dataset.kind, message: el.querySelector('.message')!.textContent, count: count && !count.hidden ? count.textContent!.replaceAll('\u00a0', ' ') : '',
    labels: buttons.map((b) => b.textContent), close: el.querySelector<HTMLButtonElement>('.corner')!,
    press: (label: string) => buttons.find((b) => b.textContent === label)!.click(),
  };
};
const requests = (type: string) => send.mock.calls.map(([m]) => m).filter((m) => m.type === type);

describe('runExport', () => {
  beforeEach(() => {
    send.mockReset();
    state.doc = structuredClone(base);
    document.body.innerHTML = '<button class="xstash-export-btn" data-post="1"></button>';
  });

  it('offers to try again after a failure', async () => {
    send.mockResolvedValueOnce({ ok: false, error: 'failed' }).mockResolvedValueOnce({ ok: true });
    await runExport('markdown', target);
    expect(shown()).toMatchObject({ kind: 'error', message: 'Download failed. Try again.', labels: ['Retry'] });
    shown().press('Retry');
    await vi.waitFor(() => expect(shown()).toMatchObject({ kind: 'success', message: 'Saved to your downloads' }));
  });
  it('goes on using the same bookmark, from the first moment to a second try', async () => {
    send.mockResolvedValueOnce({ ok: false, error: 'failed' }).mockResolvedValueOnce({ ok: true });
    await runExport('markdown', target);
    shown().press('Retry');
    await vi.waitFor(() => expect(shown().kind).toBe('success'));
    expect(document.querySelectorAll('.xstash-ribbon')).toHaveLength(1);
  });
  it('names the folder the user chose, or says why the post is elsewhere', async () => {
    const counts = { total: 0, missing: 0, missingVideos: 0, lowerVideos: 0 };
    send.mockResolvedValue({ ok: true, folder: 'Notes', ...counts });
    await runExport('markdown', target);
    expect(shown()).toMatchObject({ kind: 'success', message: 'Saved to “Notes”' });
    send.mockResolvedValue({ ok: true, id: 7, folder: 'Notes', folderProblem: 'permission', ...counts });
    await runExport('markdown', target);
    expect(shown()).toMatchObject({ kind: 'warning', message: 'Chrome no longer allows writing to “Notes”, so this went to your downloads.' });
  });
  it('says so when a video is not in its best quality', async () => {
    send.mockResolvedValue({ ok: true, id: 7, total: 0, missing: 0, missingVideos: 0, lowerVideos: 1 });
    await runExport('markdown', target);
    expect(shown()).toMatchObject({ kind: 'warning', message: expect.stringContaining('1 video is in a lower quality') });
  });
  it('says why there is a ZIP when it could not be a folder', async () => {
    send.mockResolvedValue({ ok: true, id: 7, zipped: true });
    await runExport('markdown', target);
    expect(shown()).toMatchObject({ kind: 'success', message: expect.stringContaining('Chrome asks where to save each file'), labels: ['Show file'] });
  });
  it('keeps the button of a saved post orange, and only that one', async () => {
    const button = document.querySelector('.xstash-export-btn')!;
    send.mockResolvedValueOnce({ ok: false, error: 'failed' });
    await runExport('markdown', { ...target, id: '1' });
    expect(button.hasAttribute('data-kept')).toBe(false);
    send.mockResolvedValueOnce({ ok: true });
    await runExport('markdown', target);
    expect(button.hasAttribute('data-kept')).toBe(true);
  });
  it('shows the saved file in its folder', async () => {
    send.mockResolvedValue({ ok: true, id: 7 });
    await runExport('markdown', target);
    shown().press('Show file');
    expect(requests('xstash:show-download')).toEqual([{ type: 'xstash:show-download', id: 7 }]);
  });
  it('can cancel a running export, and shows how it really ended', async () => {
    let finish!: (value: unknown) => void;
    send.mockImplementation((m: any) => (m.type === 'xstash:cancel' ? Promise.resolve({ ok: true }) : new Promise((resolve) => { finish = resolve; })));
    const done = runExport('markdown', target);
    await vi.waitFor(() => expect(requests('xstash:download-markdown')).toHaveLength(1));
    const { jobId } = requests('xstash:download-markdown')[0];
    handleProgress({ type: 'xstash:progress', jobId, done: 1, total: 9 });
    expect(shown()).toMatchObject({ message: 'Downloading images', count: '1/ 9', labels: ['Cancel'] });
    expect(shown().close.title).toBe('Hide. The export continues.');
    shown().press('Cancel');
    handleProgress({ type: 'xstash:progress', jobId, done: 2, total: 9 });
    expect(shown()).toMatchObject({ message: 'Cancelling…', labels: [] });
    expect(requests('xstash:cancel')).toEqual([{ type: 'xstash:cancel', jobId }]);
    finish({ ok: false, error: 'cancelled' });
    await done;
    expect(shown()).toMatchObject({ kind: 'cancelled', message: 'Cancelled', labels: [] });
  });
  it('reports everything that is missing, not only the first thing', async () => {
    state.doc.truncated = true;
    state.doc.blocks.push({ type: 'unsupported', label: 'poll' });
    send.mockResolvedValue({ ok: true, total: 3, missing: 1 });
    await runExport('markdown', target);
    expect(shown().kind).toBe('warning');
    expect(shown().message).toMatch(/1 of 3 images.*Only part of this post.*1 item could not be exported and is marked in the file\.$/);
  });
  it('shows how much of a video has arrived, and says when one stayed a link', async () => {
    let finish!: (value: unknown) => void;
    send.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const done = runExport('markdown', target);
    await vi.waitFor(() => expect(requests('xstash:download-markdown')).toHaveLength(1));
    const { jobId } = requests('xstash:download-markdown')[0];
    handleProgress({ type: 'xstash:progress', jobId, step: 'video', done: 12 * 1024 ** 2, total: 77 * 1024 ** 2 });
    expect(shown()).toMatchObject({ message: 'Downloading video', count: '12/ 77 MB' });
    handleProgress({ type: 'xstash:progress', jobId, step: 'video', done: 13 * 1024 ** 2, total: 0 });
    expect(shown().count).toBe('13MB');
    finish({ ok: true, total: 1, missing: 0, missingVideos: 1 });
    await done;
    expect(shown()).toMatchObject({ kind: 'warning', labels: ['Retry'] });
    expect(shown().message).toMatch(/^Saved to your downloads\. 1 video could not be included/);
  });
  it('does not claim that an unfinished download is saved', async () => {
    send.mockResolvedValue({ ok: true, pending: true });
    await runExport('markdown', target);
    expect(shown().message).toContain('Download started');
  });
  it('offers to save the whole thread when Notion holds only part of it', async () => {
    state.doc = { ...state.doc, kind: 'thread', posts: 5 };
    send.mockResolvedValueOnce({ ok: true, existing: true, partial: true, url: 'https://www.notion.so/p' }).mockResolvedValueOnce({ ok: true });
    await runExport('notion', target);
    expect(shown()).toMatchObject({ kind: 'warning', labels: ['Open', 'Save this thread'] });
    shown().press('Save this thread');
    await vi.waitFor(() => expect(requests('xstash:notion-export').at(-1)).toMatchObject({ force: true }));
  });
  it('counts a post that Notion already holds as kept', async () => {
    send.mockResolvedValue({ ok: true, existing: true, url: 'https://www.notion.so/p' });
    await runExport('notion', target);
    expect(shown()).toMatchObject({ kind: 'success', labels: ['Open', 'Save another copy'] });
  });
  it('points to settings when Notion is not connected', async () => {
    send.mockResolvedValue({ ok: false, error: 'no-token' });
    await runExport('notion', target);
    expect(shown().labels).toEqual(['Open settings']);
  });
});
