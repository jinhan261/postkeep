import JSZip from 'jszip';
import { collectMedia, type Document } from './model';
import { renderMarkdown, type MarkdownOptions } from './render/markdown';
import { imageBasename, extFromMime } from './images';
import { docBaseName } from './naming';
import { fetchImages, type ImageFetcher } from './net';

export interface BundleOptions extends MarkdownOptions {
  baseName?: string;
  onProgress?: (done: number, total: number) => void;
  /** Stops fetching images. The bundle is still built, with links for the ones not fetched. */
  signal?: AbortSignal;
}
export interface Bundle { blob: Blob; filename: string; total: number; missing: number }

/**
 * Build the Markdown download: a plain .md, or a zip holding the .md and an `images/` folder.
 * Images that cannot be fetched keep their remote URL and are counted in `missing`.
 */
export async function buildMarkdownBundle(source: Document, fetchImage: ImageFetcher, options: BundleOptions = {}): Promise<Bundle> {
  const doc = structuredClone(source); // localPath is written below; never leak it into the caller's copy
  const base = options.baseName ?? docBaseName(doc);
  const media = collectMedia(doc);
  const urls = [...new Set(media.map((m) => m.remoteUrl))];
  if (!urls.length) {
    const blob = new Blob([renderMarkdown(doc, options)], { type: 'text/markdown;charset=utf-8' });
    return { blob, filename: `${base}.md`, total: 0, missing: 0 };
  }

  const zip = new JSZip();
  const used = new Set<string>();
  const paths = new Map<string, string>();
  const images = await fetchImages(urls, fetchImage, options);
  for (const [url, image] of images) {
    let name = `${imageBasename(url)}.${extFromMime(image.mime)}`;
    while (used.has(name)) name = name.replace(/(\.[A-Za-z0-9]+)$/, '_x$1');
    used.add(name);
    paths.set(url, `images/${name}`);
    zip.file(`${base}/images/${name}`, image.bytes);
  }
  for (const m of media) m.localPath = paths.get(m.remoteUrl);

  zip.file(`${base}/${base}.md`, renderMarkdown(doc, options));
  return {
    blob: await zip.generateAsync({ type: 'blob' }),
    filename: `${base}.zip`,
    total: urls.length,
    missing: urls.length - paths.size,
  };
}
