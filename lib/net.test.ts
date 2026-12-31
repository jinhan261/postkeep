import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchImage, fetchImages, fetchVideo, timeLimit } from './net';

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

describe('fetchVideo', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const HIGH = 'https://video.twimg.com/high.mp4';
  const LOW = 'https://video.twimg.com/low.mp4';
  const video = (text: string, size = text.length) => new Response(text, { headers: { 'content-type': 'video/mp4', 'content-length': String(size) } });
  const run = async (fetchMock: ReturnType<typeof vi.fn>, options: Partial<Parameters<typeof fetchVideo>[1]> = {}, variants = [HIGH, LOW]) => {
    vi.stubGlobal('fetch', fetchMock);
    const result = fetchVideo(variants, { maxBytes: 100, ...options });
    await vi.runAllTimersAsync();
    return (await result)?.text();
  };
  const asked = (fetchMock: ReturnType<typeof vi.fn>) => fetchMock.mock.calls.map(([url]) => url);

  it('takes the best quality and reports how much has arrived', async () => {
    const fetchMock = vi.fn(async () => video('best'));
    const onProgress = vi.fn();
    expect(await run(fetchMock, { onProgress })).toBe('best');
    expect(asked(fetchMock)).toEqual([HIGH]);
    expect(onProgress).toHaveBeenLastCalledWith(4, 4);
  });
  it('takes a lower quality when the best is too large or missing, and nothing when none fits', async () => {
    const tooLarge = vi.fn(async (url: string) => (url === HIGH ? video('x', 5000) : video('small')));
    expect(await run(tooLarge)).toBe('small');
    // The size is not always announced.
    expect(await run(vi.fn(async (url: string) => (url === HIGH ? new Response('y'.repeat(200)) : video('small'))))).toBe('small');
    expect(await run(vi.fn(async (url: string) => (url === HIGH ? new Response('', { status: 404 }) : video('small'))))).toBe('small');
    expect(await run(vi.fn(async () => video('x', 5000)))).toBeUndefined();
  });
  it('takes a lower quality when the best would not arrive in time', async () => {
    // One byte per second.
    const slow = (size: number) => new Response(new ReadableStream({
      async pull(controller) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        controller.enqueue(new Uint8Array(1));
        if ((size -= 1) === 0) controller.close();
      },
    }), { headers: { 'content-length': String(size) } });
    const fetchMock = vi.fn(async (url: string) => slow(url === HIGH ? 90 : 20));
    const onLowerQuality = vi.fn();
    expect(await run(fetchMock, { deadline: Date.now() + 60_000, onLowerQuality })).toHaveLength(20);
    expect(asked(fetchMock)).toEqual([HIGH, LOW]);
    expect(onLowerQuality).toHaveBeenCalledTimes(1); // so that the reader hears about it
    expect(await run(fetchMock, { deadline: Date.now() + 600_000, onLowerQuality })).toHaveLength(90);
    expect(onLowerQuality).toHaveBeenCalledTimes(1);
    expect(await run(fetchMock, { deadline: Date.now() + 5000 }, [LOW])).toHaveLength(20);
  });
  it('does not take a lower quality for a slow start, but does for a download that becomes too slow', async () => {
    const paced = (size: number, pause: (sent: number) => number) => {
      let sent = 0;
      return new Response(new ReadableStream({
        async pull(controller) {
          await new Promise((resolve) => setTimeout(resolve, pause(sent)));
          controller.enqueue(new Uint8Array(1));
          if ((sent += 1) === size) controller.close();
        },
      }), { headers: { 'content-length': String(size) } });
    };
    const deadline = () => Date.now() + 240_000;
    // Three bytes in 24 seconds, then ten per second.
    expect(await run(vi.fn(async (url: string) => (url === HIGH ? paced(90, (sent) => (sent < 3 ? 8000 : 100)) : video('low'))), { deadline: deadline() })).toHaveLength(90);
    // The other way round: the fast start must not hide that it will never finish.
    expect(await run(vi.fn(async (url: string) => (url === HIGH ? paced(90, (sent) => (sent < 30 ? 100 : 9000)) : video('low'))), { deadline: deadline() })).toBe('low');
  });
  it('starts again after a failure or an incomplete file, but not for ever', async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError('network')).mockResolvedValueOnce(video('par', 7)).mockResolvedValueOnce(video('whole'));
    expect(await run(fetchMock)).toBe('whole');
    expect(asked(fetchMock)).toEqual([HIGH, HIGH, HIGH]);
    const failing = vi.fn(async () => { throw new TypeError('network'); });
    expect(await run(failing)).toBeUndefined();
    expect(failing).toHaveBeenCalledTimes(3);
  });
  it('gives up on a connection that stalls', async () => {
    const stalled = vi.fn((_url: string, { signal }: RequestInit) => Promise.resolve(new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('a'));
        signal!.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')));
      },
    }))));
    expect(await run(stalled)).toBeUndefined();
    expect(stalled).toHaveBeenCalledTimes(3);
  });
  it('stops when the job is cancelled, and asks no other host', async () => {
    const job = new AbortController();
    job.abort();
    const fetchMock = vi.fn(async () => video('x'));
    expect(await run(fetchMock, { signal: job.signal })).toBeUndefined();
    expect(await run(fetchMock, {}, ['https://example.com/a.mp4', 'https://video.twimg.com.example.com/a.mp4'])).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
