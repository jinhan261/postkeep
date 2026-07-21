import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { buildTweetZip } from './zip';
import { arrayBufferToBase64 } from './bytes';
import type { Document } from './model';

function docWithTwoImages(): Document {
  return {
    kind: 'tweet',
    meta: { id: '99', url: 'https://x.com/a/status/99', author: { name: 'A', handle: 'a' }, createdAt: '2026-06-16T00:00:00.000Z' },
    blocks: [
      { type: 'paragraph', runs: [{ content: 'hello' }] },
      { type: 'image', media: { remoteUrl: 'https://pbs.twimg.com/media/AAA?format=jpg&name=orig' } },
      { type: 'image', media: { remoteUrl: 'https://pbs.twimg.com/media/BBB?format=jpg&name=orig' } },
    ],
  };
}

const fakeFetcher = async (url: string) => ({
  base64: arrayBufferToBase64(new TextEncoder().encode('IMG:' + url).buffer),
  mime: 'image/png',
});

describe('buildTweetZip', () => {
  it('nests md + images under a same-named folder; md references local paths', async () => {
    // tweet first sentence "hello" → base name "hello"
    const { blob, mdName, folder } = await buildTweetZip(docWithTwoImages(), fakeFetcher);
    expect(mdName).toBe('hello.md');
    expect(folder).toBe('hello');
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const names = Object.keys(zip.files).sort();
    expect(names).toContain('hello/hello.md');
    expect(names).toContain('hello/images/AAA.png');
    expect(names).toContain('hello/images/BBB.png');
    const md = await zip.file('hello/hello.md')!.async('string');
    expect(md).toContain('![](images/AAA.png)'); // relative to the md, same folder level
    expect(md).toContain('![](images/BBB.png)');
    expect(md).not.toContain('pbs.twimg.com');
  });

  it('names the folder/md by the article title, and honors an explicit baseName', async () => {
    const article: Document = {
      kind: 'article',
      meta: { id: '777', url: 'u', author: { name: 'A', handle: 'a' }, createdAt: '2026-01-01T00:00:00.000Z' },
      title: '我的标题',
      blocks: [{ type: 'paragraph', runs: [{ content: 'x' }] }],
    };
    const auto = await buildTweetZip(article, async () => null);
    expect(auto.mdName).toBe('我的标题.md');
    expect(auto.folder).toBe('我的标题');

    const explicit = await buildTweetZip(article, async () => null, 'override-name');
    expect(explicit.folder).toBe('override-name');
    const zip = await JSZip.loadAsync(await explicit.blob.arrayBuffer());
    expect(Object.keys(zip.files)).toContain('override-name/override-name.md');
  });

  it('skips images whose fetch fails, leaving their remote URL', async () => {
    const onlyFirst = async (url: string) =>
      url.includes('AAA') ? { base64: arrayBufferToBase64(new TextEncoder().encode('x').buffer), mime: 'image/jpeg' } : null;
    const { blob } = await buildTweetZip(docWithTwoImages(), onlyFirst);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    expect(Object.keys(zip.files)).toContain('hello/images/AAA.jpg');
    const md = await zip.file('hello/hello.md')!.async('string');
    expect(md).toContain('![](images/AAA.jpg)');
    expect(md).toContain('https://pbs.twimg.com/media/BBB'); // failed one keeps remote URL
  });
});
