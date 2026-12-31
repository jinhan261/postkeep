import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { buildMarkdownBundle, zipBundle, VIDEO_BUDGET, type Bundle, type BundleProgress } from './bundle';
import type { ImageFetcher, VideoFetcher } from './net';
import type { Document } from './model';

function docWithImages(...ids: string[]): Document {
  return {
    kind: 'tweet',
    meta: { id: '99', url: 'https://x.com/a/status/99', author: { name: 'A', handle: 'a' }, createdAt: '2026-06-16T00:00:00.000Z' },
    blocks: [
      { type: 'paragraph', runs: [{ content: 'hello' }] },
      ...ids.map((id) => ({ type: 'image' as const, media: { remoteUrl: `https://pbs.twimg.com/media/${id}?format=jpg&name=orig` } })),
    ],
  };
}
const fetchFake: ImageFetcher = async (url) => ({ bytes: new TextEncoder().encode('IMG:' + url), mime: 'image/png' });
const noVideo: VideoFetcher = async () => { throw new Error('no video expected'); };
const paths = ({ files }: Bundle) => files.map(({ path }) => path);
const read = ({ files }: Bundle, path: string) => files.find((file) => file.path === path)!.blob.text();

describe('buildMarkdownBundle', () => {
  it('returns a plain .md when there are no images', async () => {
    const bundle = await buildMarkdownBundle(docWithImages(), fetchFake, noVideo);
    expect(bundle).toMatchObject({ name: 'hello', total: 0, missing: 0 });
    expect(paths(bundle)).toEqual(['hello.md']);
    expect(await read(bundle, 'hello.md')).toContain('hello');
  });

  it('puts the text first and the images beside it; the text references local paths', async () => {
    const bundle = await buildMarkdownBundle(docWithImages('AAA', 'BBB'), fetchFake, noVideo);
    expect(bundle).toMatchObject({ name: 'hello', total: 2, missing: 0 });
    expect(paths(bundle)).toEqual(['hello.md', 'images/AAA.png', 'images/BBB.png']);
    const md = await read(bundle, 'hello.md');
    expect(md).toContain('![](images/AAA.png)');
    expect(md).not.toContain('pbs.twimg.com');
  });

  it('reports images that failed, keeps their remote URL, and leaves the input unchanged', async () => {
    const doc = docWithImages('AAA', 'BBB');
    const before = structuredClone(doc);
    const bundle = await buildMarkdownBundle(doc, async (url) => (url.includes('AAA') ? fetchFake(url) : null), noVideo, { baseName: 'custom' });
    expect(bundle).toMatchObject({ name: 'custom', total: 2, missing: 1 });
    const md = await read(bundle, 'custom.md');
    expect(md).toContain('https://pbs.twimg.com/media/BBB');
    expect(doc).toEqual(before);
  });

  it('still delivers the text and the images it has when fetching is stopped', async () => {
    const job = new AbortController();
    const ids = Array.from({ length: 12 }, (_, i) => `I${i}`);
    const bundle = await buildMarkdownBundle(docWithImages(...ids), async (url) => {
      if (url.includes('I5')) job.abort();
      return fetchFake(url);
    }, noVideo, { signal: job.signal });
    expect(bundle).toMatchObject({ total: 12, missing: 6 });
    expect(await read(bundle, 'hello.md')).toContain('https://pbs.twimg.com/media/I11');
  });

  it('downloads several images at once, each only one time, and reports progress', async () => {
    let active = 0;
    let peak = 0;
    let calls = 0;
    const progress: number[] = [];
    const ids = Array.from({ length: 12 }, (_, i) => `I${i}`);
    await buildMarkdownBundle(docWithImages(...ids, 'I0'), async (url) => {
      calls += 1; active += 1; peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active -= 1;
      return fetchFake(url);
    }, noVideo, { onProgress: ({ done }) => progress.push(done) });
    expect(calls).toBe(12);
    expect(peak).toBe(6);
    expect(progress.at(-1)).toBe(12);
  });

  it('can go into one ZIP, with the folder in it', async () => {
    const zip = await JSZip.loadAsync(await (await zipBundle(await buildMarkdownBundle(docWithImages('AAA'), fetchFake, noVideo))).arrayBuffer());
    expect(Object.values(zip.files).filter((f) => !f.dir).map((f) => f.name)).toEqual(['hello/hello.md', 'hello/images/AAA.png']);
    expect(await zip.file('hello/images/AAA.png')!.async('string')).toMatch(/^IMG:/);
  });

  describe('with videos', () => {
    const still = (id: string) => `https://pbs.twimg.com/amplify_video_thumb/${id}/img/still${id}.jpg?format=jpg&name=orig`;
    const file = (id: string, quality = 'high') => `https://video.twimg.com/amplify_video/${id}/${quality}${id}.mp4?tag=29`;
    const video = (id: string) => ({ remoteUrl: still(id), videoUrl: file(id), videoVariants: [file(id), file(id, 'low')] });
    const withVideos = (...ids: string[]): Document => {
      const doc = docWithImages('AAA');
      doc.blocks.push(...ids.map((id) => ({ type: 'image' as const, media: video(id) })));
      return doc;
    };
    const fetchVideo: VideoFetcher = async ([url], { onProgress }) => { onProgress?.(3, 9); return new Blob([`VIDEO:${url}`]); };

    it('puts the file beside the text, plays it there, and leaves out its still', async () => {
      const doc = withVideos('1');
      doc.blocks.push({ type: 'tweet_ref', handle: 'bob', url: 'https://x.com/bob/status/2', text: 'Theirs', media: [video('2')] });
      const steps: BundleProgress[] = [];
      const bundle = await buildMarkdownBundle(doc, fetchFake, fetchVideo, { onProgress: (progress) => steps.push(progress) });
      expect(bundle).toMatchObject({ name: 'hello', total: 1, missing: 0, missingVideos: 0 });
      expect(paths(bundle)).toEqual(['hello.md', 'videos/high1.mp4', 'videos/high2.mp4', 'images/AAA.png']);
      expect(await read(bundle, 'videos/high1.mp4')).toBe(`VIDEO:${file('1')}`);
      const md = await read(bundle, 'hello.md');
      expect(md).toContain('![视频/GIF](videos/high1.mp4)\n\n[▶ 视频/GIF](videos/high1.mp4)');
      expect(md).toContain('> ![视频/GIF](videos/high2.mp4)');
      expect(md).not.toContain('twimg.com');
      expect(steps.at(-1)).toMatchObject({ step: 'video', done: 3, total: 9 });
      const parts = steps.map(({ part }) => part);
      expect(parts).toEqual([...parts].sort((a, b) => a - b)); // the bookmark never goes back up
      expect(parts.at(-1)).toBeCloseTo(0.7);
    });

    it('keeps the still and the link of a video that did not arrive, and counts it', async () => {
      const bundle = await buildMarkdownBundle(withVideos('1', '2'), fetchFake, async (variants, options) => (variants[0].includes('/1/') ? null : fetchVideo(variants, options)));
      expect(bundle).toMatchObject({ total: 2, missing: 0, missingVideos: 1 });
      const md = await read(bundle, 'hello.md');
      expect(md).toContain(`![](images/still1.png)\n\n[▶ 视频/GIF](${file('1')})`);
      expect(md).toContain('(videos/high2.mp4)');
    });

    it('shares one size limit between all videos, and fetches a repeated one once', async () => {
      const limits: number[] = [];
      await buildMarkdownBundle(withVideos('1', '2', '1'), fetchFake, async (_variants, { maxBytes }) => { limits.push(maxBytes); return new Blob(['12345']); });
      expect(limits).toEqual([VIDEO_BUDGET, VIDEO_BUDGET - 5]);
    });
  });
});
