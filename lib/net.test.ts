import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchImage, fetchImages, timeLimit } from './net';

const URL_ORIG = 'https://pbs.twimg.com/media/A?format=jpg&name=orig';
const reply = (status: number, type = 'image/jpeg') => new Response(status === 200 ? 'img' : '', { status, headers: { 'content-type': type } });

describe('fetchImage', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const run = async (fetchMock: ReturnType<typeof vi.fn>, url = URL_ORIG) => {
    vi.stubGlobal('fetch', fetchMock);
    const result = fetchImage(url);
    await vi.runAllTimersAsync();
    return result;
  };

  it('retries a temporary failure', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(reply(503)).mockResolvedValueOnce(reply(200));
    expect(await run(fetchMock)).toMatchObject({ mime: 'image/jpeg' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('falls back to a smaller rendition when the original does not exist', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(reply(404)).mockResolvedValueOnce(reply(200));
    expect(await run(fetchMock)).not.toBeNull();
    expect(fetchMock.mock.calls[1][0]).toContain('name=4096x4096');
  });
  it('uses the original when the print size does not exist', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(reply(404)).mockResolvedValueOnce(reply(200));
    expect(await run(fetchMock, URL_ORIG.replace('orig', 'large'))).not.toBeNull();
    expect(fetchMock.mock.calls[1][0]).toBe(URL_ORIG);
  });
  it('stops waiting and retrying as soon as the job is cancelled', async () => {
    const job = new AbortController();
    const fetchMock = vi.fn().mockResolvedValue(reply(503));
    vi.stubGlobal('fetch', fetchMock);
    const result = fetchImage(URL_ORIG, job.signal);
    await vi.advanceTimersByTimeAsync(100);
    job.abort();
    expect(await result).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('gives up on the rest when the image host is unreachable', async () => {
    const fetcher = vi.fn(async () => { await new Promise((resolve) => setTimeout(resolve, 60_000)); return null; });
    const onProgress = vi.fn();
    const result = fetchImages(Array.from({ length: 30 }, (_, i) => `u${i}`), fetcher, { onProgress });
    await vi.advanceTimersByTimeAsync(130_000);
    expect((await result).size).toBe(0);
    expect(fetcher.mock.calls.length).toBeLessThanOrEqual(12);
    expect(onProgress).toHaveBeenLastCalledWith(30, 30);
  });
  it('combines a time limit with the signal of the job', () => {
    const job = new AbortController();
    const byTime = timeLimit(1000, job.signal);
    const byJob = timeLimit(5000, job.signal);
    vi.advanceTimersByTime(1000);
    expect([byTime.signal.aborted, byJob.signal.aborted]).toEqual([true, false]);
    job.abort();
    expect(byJob.signal.aborted).toBe(true);
  });
  it('refuses other hosts and non-image replies', async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply(200, 'text/html'));
    expect(await run(fetchMock)).toBeNull();
    fetchMock.mockClear();
    expect(await run(fetchMock, 'https://example.com/a.jpg')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
