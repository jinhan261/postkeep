import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { buildMarkdownBundle } from './zip';
import type { ImageFetcher } from './net';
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
const open = async (blob: Blob) => JSZip.loadAsync(await blob.arrayBuffer());

describe('buildMarkdownBundle', () => {
  it('returns a plain .md when there are no images', async () => {
    const bundle = await buildMarkdownBundle(docWithImages(), fetchFake);
    expect(bundle).toMatchObject({ filename: 'hello.md', total: 0, missing: 0 });
    expect(await bundle.blob.text()).toContain('hello');
  });

  it('nests md + images under a same-named folder; md references local paths', async () => {
    const bundle = await buildMarkdownBundle(docWithImages('AAA', 'BBB'), fetchFake);
    expect(bundle).toMatchObject({ filename: 'hello.zip', total: 2, missing: 0 });
    const zip = await open(bundle.blob);
    expect(Object.keys(zip.files)).toEqual(expect.arrayContaining(['hello/hello.md', 'hello/images/AAA.png', 'hello/images/BBB.png']));
    const md = await zip.file('hello/hello.md')!.async('string');
    expect(md).toContain('![](images/AAA.png)');
    expect(md).not.toContain('pbs.twimg.com');
  });

  it('reports images that failed, keeps their remote URL, and leaves the input unchanged', async () => {
    const doc = docWithImages('AAA', 'BBB');
    const before = structuredClone(doc);
    const bundle = await buildMarkdownBundle(doc, async (url) => (url.includes('AAA') ? fetchFake(url) : null), { baseName: 'custom' });
    expect(bundle).toMatchObject({ filename: 'custom.zip', total: 2, missing: 1 });
    const md = await (await open(bundle.blob)).file('custom/custom.md')!.async('string');
    expect(md).toContain('https://pbs.twimg.com/media/BBB');
    expect(doc).toEqual(before);
  });

  it('still delivers the text and the images it has when fetching is stopped', async () => {
    const job = new AbortController();
    const ids = Array.from({ length: 12 }, (_, i) => `I${i}`);
    const bundle = await buildMarkdownBundle(docWithImages(...ids), async (url) => {
      if (url.includes('I5')) job.abort();
      return fetchFake(url);
    }, { signal: job.signal });
    expect(bundle).toMatchObject({ total: 12, missing: 6 });
    expect(await (await open(bundle.blob)).file('hello/hello.md')!.async('string')).toContain('https://pbs.twimg.com/media/I11');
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
    }, { onProgress: (done) => progress.push(done) });
    expect(calls).toBe(12);
    expect(peak).toBe(6);
    expect(progress.at(-1)).toBe(12);
  });
});
