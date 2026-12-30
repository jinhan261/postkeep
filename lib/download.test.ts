import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mock, listeners } = vi.hoisted(() => {
  const listeners = new Set<(delta: any) => void>();
  return { listeners, mock: {
    offscreen: { createDocument: vi.fn() },
    runtime: { sendMessage: vi.fn() },
    downloads: {
      download: vi.fn(), search: vi.fn(),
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
const bundle = { url: 'blob:x', filename: 'Title.zip', total: 2, missing: 1, missingVideos: 0 };
const released = () => mock.runtime.sendMessage.mock.calls.filter(([m]) => m.type === 'xstash:offscreen-release').length;

describe('downloadMarkdown', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mock.offscreen.createDocument.mockResolvedValue(undefined);
    mock.runtime.sendMessage.mockImplementation(async (m: any) => (m.type === 'xstash:offscreen-bundle' ? bundle : undefined));
    mock.downloads.download.mockResolvedValue(7);
    mock.downloads.search.mockResolvedValue([{ state: 'complete' }]);
  });
  afterEach(() => { vi.useRealTimers(); });

  it('saves the bundle, reports missing images and frees the file', async () => {
    await expect(downloadMarkdown(request)).resolves.toEqual({ ok: true, id: 7, total: 2, missing: 1, missingVideos: 0 });
    expect(mock.downloads.download).toHaveBeenCalledWith({ url: 'blob:x', filename: 'Title.zip', saveAs: false });
    expect(released()).toBe(1);
    expect(listeners.size).toBe(0);
  });
  it('says so when the download is still going, and leaves its file alone', async () => {
    vi.useFakeTimers();
    mock.downloads.search.mockResolvedValue([{ state: 'in_progress' }]);
    const result = downloadMarkdown(request);
    await vi.advanceTimersByTimeAsync(20_000);
    await expect(result).resolves.toMatchObject({ ok: true, pending: true });
    expect(released()).toBe(0);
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
    expect(mock.downloads.download.mock.lastCall![0].filename).toBe('tweet-1.zip');
    mock.runtime.sendMessage.mockResolvedValue(undefined);
    await expect(downloadMarkdown(request)).resolves.toEqual({ ok: true, id: 7, textOnly: true });
    expect(mock.downloads.download.mock.lastCall![0]).toMatchObject({ filename: 'Title.md', url: expect.stringMatching(/^data:text\/markdown/) });
  });
  it('tells a cancelled save dialog from a failure', async () => {
    mock.downloads.search.mockResolvedValue([{ state: 'interrupted', error: 'USER_CANCELED' }]);
    await expect(downloadMarkdown(request)).resolves.toMatchObject({ ok: false, error: 'cancelled' });
    mock.downloads.search.mockResolvedValue([{ state: 'interrupted', error: 'FILE_NO_SPACE' }]);
    await expect(downloadMarkdown(request)).resolves.toMatchObject({ ok: false, error: 'failed' });
  });
});
