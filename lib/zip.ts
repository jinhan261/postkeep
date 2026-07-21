import JSZip from 'jszip';
import type { Document, MediaRef } from './model';
import { renderMarkdown } from './render/markdown';
import { imageBasename, extFromMime } from './images';
import { docBaseName } from './naming';

export interface ImageBytes { base64: string; mime: string; }
export type ImageFetcher = (url: string) => Promise<ImageBytes | null>;

/** Collect every MediaRef that should be bundled (cover image first, then body images). */
function collectMedia(doc: Document): MediaRef[] {
  const refs: MediaRef[] = [];
  if (doc.coverImage) refs.push(doc.coverImage);
  for (const b of doc.blocks) if (b.type === 'image') refs.push(b.media);
  return refs;
}

/**
 * Fetch each image via `fetchImage`, write it into an `images/` folder, set the
 * MediaRef's localPath (so the renderer emits a local link), then render the md
 * and return a downloadable zip. Images that fail to fetch keep their remoteUrl.
 */
export async function buildTweetZip(
  doc: Document,
  fetchImage: ImageFetcher,
  baseName?: string,
): Promise<{ blob: Blob; mdName: string; folder: string }> {
  const zip = new JSZip();
  const folder = baseName ?? docBaseName(doc);
  const used = new Set<string>();
  for (const media of collectMedia(doc)) {
    const bytes = await fetchImage(media.remoteUrl);
    if (!bytes) continue;
    let name = `${imageBasename(media.remoteUrl)}.${extFromMime(bytes.mime)}`;
    while (used.has(name)) name = name.replace(/(\.[A-Za-z0-9]+)$/, '_x$1');
    used.add(name);
    media.localPath = `images/${name}`; // relative to the md (same folder level)
    zip.file(`${folder}/images/${name}`, bytes.base64, { base64: true });
  }
  const mdName = `${folder}.md`;
  zip.file(`${folder}/${mdName}`, renderMarkdown(doc));
  const blob = await zip.generateAsync({ type: 'blob' });
  return { blob, mdName, folder };
}
