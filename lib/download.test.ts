import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mock, listeners } = vi.hoisted(() => {
  const listeners = new Set<(delta: any) => void>();
  return { listeners, mock: {
    offscreen: { createDocument: vi.fn() },
    runtime: { sendMessage: vi.fn() },
    storage: { local: { get: vi.fn(), set: vi.fn() } },
    downloads: {
      download: vi.fn(), search: vi.fn(), cancel: vi.fn(), removeFile: vi.fn(), erase: vi.fn(),
      onChanged: { addListener: (l: any) => listeners.add(l), removeListener: (l: any) => listeners.delete(l) },
    },
  } };
});
vi.mock('wxt/browser', () => ({ browser: mock }));
import { downloadMarkdown } from './download';

const request = {
  type: 'xstash:download-markdown' as const, jobId: 'j', baseName: 'Title', lang: 'en' as const, frontmatter: false,
  doc: { kind: 'tweet' as const, meta: { id: '1', url: 'https://x.com/a/status/1', author: { name: 'A', handle: 'a' }, createdAt: '2026-01-01T00:00:00.000Z' }, blocks: [] },
};
const alone = { name: 'Title', files: [{ path: 'Title.md', url: 'blob:text' }], total: 0, missing: 0, missingVideos: 0, lowerVideos: 0 };
const bundle = { name: 'Title', files: [...alone.files, { path: 'images/A.jpg', url: 'blob:a' }, { path: 'videos/B.mp4', url: 'blob:b' }], total: 2, missing: 1, missingVideos: 0, lowerVideos: 0 };
const released = () => mock.runtime.sendMessage.mock.calls.map(([m]) => m).filter((m) => m.type === 'xstash:offscreen-release').flatMap((m) => m.urls);
const asked = () => mock.downloads.download.mock.calls.map(([o]) => o.filename);

/** Chrome's downloads: `disk` holds the files, `asks` is the setting that shows a dialog for each of them. */
let disk: Map<string, number>;
let items: Map<number, any>;
let asks: boolean;
let broken: (filename: string) => string | undefined;
let local: Record<string, unknown>;
let found: typeof bundle | undefined;
/** What the hidden page says about the folder the user chose. */
let chosen: { folder?: string; outcome?: string };

describe('downloadMarkdown', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    disk = new Map(); items = new Map(); asks = false; broken = () => undefined; local = {}; found = bundle; chosen = {};
    mock.offscreen.createDocument.mockResolvedValue(undefined);
    mock.runtime.sendMessage.mockImplementation(async (m: any) => (m.type === 'xstash:offscreen-bundle' ? found
      : m.type === 'xstash:offscreen-save' ? chosen : m.type === 'xstash:offscreen-zip' ? { path: `${m.name}.zip`, url: 'blob:zip' } : undefined));
    mock.storage.local.get.mockImplementation(async () => local);
    mock.storage.local.set.mockImplementation(async (patch: any) => { Object.assign(local, patch); });
    mock.downloads.download.mockImplementation(async ({ filename, conflictAction }: any) => {
      const id = items.size + 1;
      let path = `/Downloads/${filename}`;
      for (let n = 1; conflictAction === 'uniquify' && disk.has(path); n += 1) path = `/Downloads/${filename}`.replace(/(\.\w+)$/, ` (${n})$1`);
      const finish = () => {
        const error = broken(filename);
        items.set(id, error ? { state: 'interrupted', error, filename: path } : { state: 'complete', filename: path });
        if (!error) disk.set(path, id);
        for (const listener of listeners) listener({ id, state: { current: error ? 'interrupted' : 'complete' }, error: { current: error } });
      };
      if (asks) { items.set(id, { state: 'in_progress', filename: '' }); setTimeout(finish, 3000); } else finish();
      return id;
    });
    mock.downloads.search.mockImplementation(async ({ id }: any) => [items.get(id)]);
    mock.downloads.cancel.mockResolvedValue(undefined);
    mock.downloads.removeFile.mockImplementation(async (id: number) => { if (!disk.delete(items.get(id).filename)) throw new Error('no file'); });
    mock.downloads.erase.mockResolvedValue([]);
  });
  afterEach(() => { vi.useRealTimers(); });

  it('saves a folder with the text and its media, reports what is missing, and frees the files', async () => {
    await expect(downloadMarkdown(request)).resolves.toEqual({ ok: true, id: 1, total: 2, missing: 1, missingVideos: 0, lowerVideos: 0 });
    expect([...disk.keys()]).toEqual(['/Downloads/Title/Title.md', '/Downloads/Title/images/A.jpg', '/Downloads/Title/videos/B.mp4']);
    expect(mock.downloads.erase.mock.calls).toEqual([[{ id: 2 }], [{ id: 3 }]]); // one line in Chrome's list
    expect(released()).toEqual(['blob:text', 'blob:a', 'blob:b']);
    expect(listeners.size).toBe(0);
  });
  it('finishes when the list of downloads is cleared in the meantime', async () => {
    let looks = 0;
    mock.downloads.search.mockImplementation(async ({ id }: any) => (id === 1 && (looks += 1) > 2 ? [] : [items.get(id)]));
    await expect(downloadMarkdown(request)).resolves.toMatchObject({ ok: true, id: 1 });
    expect(disk.size).toBe(3);
  });
  it('uses the folder the user chose, and the downloads folder when that does not work', async () => {
    const counts = { total: 2, missing: 1, missingVideos: 0, lowerVideos: 0 };
    chosen = { folder: 'Notes', outcome: 'saved' };
    await expect(downloadMarkdown(request)).resolves.toEqual({ ok: true, folder: 'Notes', ...counts });
    expect(disk.size).toBe(0);
    expect(released()).toEqual(['blob:text', 'blob:a', 'blob:b']);
    chosen = { folder: 'Notes', outcome: 'cancelled' };
    await expect(downloadMarkdown(request)).resolves.toEqual({ ok: false, error: 'cancelled' });
    expect(disk.size).toBe(0);
    chosen = { folder: 'Notes', outcome: 'permission' };
    await expect(downloadMarkdown(request)).resolves.toEqual({ ok: true, id: 1, folder: 'Notes', folderProblem: 'permission', ...counts });
    expect(disk.size).toBe(3);
  });
  it('saves a text without media as one file, not in a folder', async () => {
    found = alone;
    await expect(downloadMarkdown(request)).resolves.toMatchObject({ ok: true, id: 1 });
    expect([...disk.keys()]).toEqual(['/Downloads/Title.md']);
  });
  it('never mixes two exports in one folder', async () => {
    await downloadMarkdown(request);
    await downloadMarkdown(request);
    await downloadMarkdown(request);
    expect([...disk.keys()].filter((path) => path.endsWith('.md'))).toEqual(['/Downloads/Title/Title.md', '/Downloads/Title 2/Title.md', '/Downloads/Title 3/Title.md']);
    expect(disk.has('/Downloads/Title 3/videos/B.mp4')).toBe(true);
  });
  it('takes a name that ends in a number as it is', async () => {
    found = { ...bundle, name: 'Part (2)', files: [{ path: 'Part (2).md', url: 'blob:text' }, bundle.files[1]] };
    await downloadMarkdown(request);
    expect([...disk.keys()]).toEqual(['/Downloads/Part (2)/Part (2).md', '/Downloads/Part (2)/images/A.jpg']);
  });
  it('leaves nothing behind when one of the files cannot be saved', async () => {
    broken = (filename) => (filename.endsWith('.mp4') ? 'FILE_NO_SPACE' : undefined);
    await expect(downloadMarkdown(request)).resolves.toMatchObject({ ok: false, error: 'failed' });
    expect(disk.size).toBe(0);
    broken = (filename) => (filename.endsWith('.mp4') ? 'USER_CANCELED' : undefined);
    await expect(downloadMarkdown(request)).resolves.toMatchObject({ ok: false, error: 'cancelled' });
  });
  it('saves one ZIP when Chrome would ask about every file, and remembers that until it stops asking', async () => {
    vi.useFakeTimers();
    asks = true;
    const first = downloadMarkdown(request);
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(first).resolves.toMatchObject({ ok: true, zipped: true, missing: 1 });
    expect([...disk.keys()]).toEqual(['/Downloads/Title.zip']);
    expect(released()).toContain('blob:zip');

    mock.downloads.download.mockClear();
    const second = downloadMarkdown(request);
    await vi.advanceTimersByTimeAsync(10_000);
    await second;
    expect(asked()).toEqual(['Title.zip']); // one question only

    asks = false;
    await downloadMarkdown(request);
    mock.downloads.download.mockClear();
    await expect(downloadMarkdown(request)).resolves.not.toHaveProperty('zipped');
    expect(asked()[0]).toBe('Title/Title.md');
  });
  it('says so when the download is still going, and leaves its file alone', async () => {
    vi.useFakeTimers();
    found = alone;
    mock.downloads.search.mockResolvedValue([{ state: 'in_progress', filename: '/Downloads/Title.md' }]);
    mock.downloads.download.mockResolvedValue(7);
    const result = downloadMarkdown(request);
    await vi.advanceTimersByTimeAsync(20_000);
    await expect(result).resolves.toMatchObject({ ok: true, pending: true });
    expect(released()).toEqual([]);
  });
  it('downloads nothing after a cancellation', async () => {
    mock.runtime.sendMessage.mockResolvedValue({ cancelled: true });
    await expect(downloadMarkdown(request)).resolves.toEqual({ ok: false, error: 'cancelled' });
    const job = new AbortController();
    job.abort();
    mock.runtime.sendMessage.mockClear();
    await expect(downloadMarkdown(request, job.signal)).resolves.toEqual({ ok: false, error: 'cancelled' });
    expect(mock.runtime.sendMessage).not.toHaveBeenCalled(); // no images are fetched either
    expect(mock.downloads.download).not.toHaveBeenCalled();
  });
  it('opens the hidden page again when it had just closed itself', async () => {
    mock.runtime.sendMessage.mockRejectedValueOnce(new Error('Receiving end does not exist.'));
    await expect(downloadMarkdown(request)).resolves.toMatchObject({ ok: true });
    expect(mock.offscreen.createDocument).toHaveBeenCalledTimes(2);
  });
  it('falls back to a safe name, and to plain text when bundling fails', async () => {
    mock.downloads.download.mockRejectedValueOnce(new Error('Invalid filename'));
    await expect(downloadMarkdown(request)).resolves.toMatchObject({ ok: true });
    expect(asked().slice(1)).toEqual(['tweet-1/tweet-1.md', 'tweet-1/images/A.jpg', 'tweet-1/videos/B.mp4']);
    mock.runtime.sendMessage.mockResolvedValue(undefined);
    await expect(downloadMarkdown(request)).resolves.toMatchObject({ ok: true, textOnly: true });
    expect(mock.downloads.download.mock.lastCall![0]).toMatchObject({ filename: 'Title.md', url: expect.stringMatching(/^data:text\/markdown/) });
  });
  it('tells a cancelled save dialog from a failure', async () => {
    found = alone;
    broken = () => 'USER_CANCELED';
    await expect(downloadMarkdown(request)).resolves.toMatchObject({ ok: false, error: 'cancelled' });
    broken = () => 'FILE_NO_SPACE';
    await expect(downloadMarkdown(request)).resolves.toMatchObject({ ok: false, error: 'failed' });
  });
});
