import JSZip from 'jszip';
import { collectMedia, type Document, type MediaRef } from './model';
import { renderMarkdown, type MarkdownOptions } from './render/markdown';
import { imageBasename, extFromMime } from './images';
import { docBaseName } from './naming';
import { fetchImages, type ImageFetcher, type VideoFetcher } from './net';

/** The files are held in memory until they are saved, so all videos of one export share this much. */
export const VIDEO_BUDGET = 200 * 1024 * 1024;

/**
 * `images`: files so far, of all files. `video`: bytes so far, of the video being fetched.
 * `part`: how much of the whole bundle is done, from 0 to 1; it never goes back.
 */
export interface BundleProgress { step: 'images' | 'video'; done: number; total: number; part: number }
/** Videos are so much larger than images that they take nearly all of the time. */
const IMAGES_PART = 0.1;
export interface BundleOptions extends MarkdownOptions {
  baseName?: string;
  onProgress?: (progress: BundleProgress) => void;
  /** Stops fetching media. The bundle is still built, with links for the files not fetched. */
  signal?: AbortSignal;
  /** When `signal` will fire by itself (as in `Date.now()`), so that a video can be chosen to arrive before. */
  deadline?: number;
}
export interface BundleFile { path: string; blob: Blob }
export interface Bundle {
  /** Names the text, and the folder around it when it comes with images or videos. */
  name: string;
  /** The text first, then what it links to. Paths are relative to the folder. */
  files: BundleFile[];
  total: number;
  /** Images that stayed links because they could not be fetched. */
  missing: number;
  /** Videos that stayed links because they could not be fetched or are too large. */
  missingVideos: number;
  /** Videos that are here, but not in their best quality. */
  lowerVideos: number;
}

const playable = (media: MediaRef): string[] => media.videoVariants ?? (media.videoUrl ? [media.videoUrl] : []);

/** Fetch the videos one after another. Returns the file for each video address that arrived, and how many are not the best quality. */
async function fetchVideos(media: MediaRef[], fetchVideo: VideoFetcher, { signal, deadline, onProgress }: BundleOptions): Promise<{ videos: Map<string, Blob>; lower: number }> {
  const videos = new Map(media.filter((m) => m.videoUrl).map((m) => [m.videoUrl!, playable(m)]));
  const found = new Map<string, Blob>();
  let left = VIDEO_BUDGET;
  let reached = IMAGES_PART;
  let lower = 0;
  for (const [index, [url, variants]] of [...videos].entries()) {
    let reported = 0;
    const video = signal?.aborted ? null : await fetchVideo(variants, {
      maxBytes: left,
      deadline,
      signal,
      onLowerQuality: () => { lower += 1; },
      onProgress: (done, total) => {
        // Data arrives in thousands of small pieces; a few updates per second are enough.
        if (Date.now() - reported < 250) return;
        reported = Date.now();
        const share = (index + (total ? Math.min(1, done / total) : 0)) / videos.size;
        reached = Math.max(reached, IMAGES_PART + (1 - IMAGES_PART) * share); // a lower quality starts again
        onProgress?.({ step: 'video', done, total, part: reached });
      },
    });
    if (!video) continue;
    found.set(url, video);
    left -= video.size;
  }
  return { videos: found, lower };
}

/**
 * Build the files of a Markdown export: the .md alone, or with an `images/` and a `videos/`
 * folder beside it. Media that cannot be fetched keep their remote URL and are counted.
 */
export async function buildMarkdownBundle(source: Document, fetchImage: ImageFetcher, fetchVideo: VideoFetcher, options: BundleOptions = {}): Promise<Bundle> {
  const doc = structuredClone(source); // local paths are written below; never leak them into the caller's copy
  const base = options.baseName ?? docBaseName(doc);
  const media = collectMedia(doc);
  const textFile = (): BundleFile => ({ path: `${base}.md`, blob: new Blob([renderMarkdown(doc, options)], { type: 'text/markdown;charset=utf-8' }) });
  if (!media.length) {
    return { name: base, files: [textFile()], total: 0, missing: 0, missingVideos: 0, lowerVideos: 0 };
  }

  const files = new Map<string, Blob>();
  const add = (folder: string, name: string, blob: Blob): string => {
    let path = `${folder}/${name}`;
    while (files.has(path)) path = path.replace(/(\.[A-Za-z0-9]+)$/, '_x$1');
    files.set(path, blob);
    return path;
  };

  const imagesPart = media.some((m) => m.videoUrl) ? IMAGES_PART : 1;
  // Images first: they are small, and a large video must not use up their time.
  const images = await fetchImages([...new Set(media.map((m) => m.remoteUrl))], fetchImage, {
    signal: options.signal,
    onProgress: (done, total) => options.onProgress?.({ step: 'images', done, total, part: done / total * imagesPart }),
  });
  const { videos, lower } = await fetchVideos(media, fetchVideo, options);
  const videoPaths = new Map<string, string>();
  for (const [url, file] of videos) videoPaths.set(url, add('videos', `${imageBasename(url)}.mp4`, file));
  for (const m of media) if (m.videoUrl) m.localVideoPath = videoPaths.get(m.videoUrl);

  // A video that is there needs no still.
  const stills = media.filter((m) => !m.localVideoPath);
  const urls = new Set(stills.map((m) => m.remoteUrl));
  const paths = new Map<string, string>();
  for (const [url, image] of images) {
    if (urls.has(url)) paths.set(url, add('images', `${imageBasename(url)}.${extFromMime(image.mime)}`, new Blob([image.bytes], { type: image.mime })));
  }
  for (const m of stills) m.localPath = paths.get(m.remoteUrl);

  return {
    name: base,
    files: [textFile(), ...[...files].map(([path, blob]) => ({ path, blob }))],
    total: urls.size,
    missing: urls.size - paths.size,
    missingVideos: new Set(stills.flatMap((m) => m.videoUrl ?? [])).size,
    lowerVideos: lower,
  };
}

/** The same folder as one file, for when Chrome would ask about every file in it. */
export async function zipBundle({ name, files }: Pick<Bundle, 'name' | 'files'>): Promise<Blob> {
  const zip = new JSZip();
  for (const { path, blob } of files) zip.file(`${name}/${path}`, await blob.arrayBuffer());
  return zip.generateAsync({ type: 'blob' });
}
