import { pdfText } from '@/lib/i18n';
import { docBaseName } from '@/lib/naming';
import { printImageUrl } from '@/lib/images';
import { collectMedia } from '@/lib/model';
import { fetchImage, fetchImages, type ImageData } from '@/lib/net';
import { readPdfJob, type PdfJob } from '@/lib/pdf-job';
import { renderPdfBody, type LoadedImage, type LoadedImages } from '@/lib/render/pdf';
import { isLongImage, sliceOffsets } from '@/lib/render/slices';
import { getPagePreferences } from '@/lib/settings';
import { ribbon, status, tint, type StatusAction, type StatusContent } from '@/lib/ui/parts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const images: LoadedImages = {};
const bookmark = ribbon($('mark'));

/** Everything that is not the document stands on its bookmark. */
function say(content: StatusContent, actions: StatusAction[] = [], help = ''): void {
  const el = status(content, actions);
  if (help) el.querySelector('.message')!.after(Object.assign(document.createElement('p'), { className: 'help', textContent: help }));
  bookmark.querySelector('.status')?.remove();
  bookmark.append(el);
  tint(bookmark, content);
}

/** How much each pixel row of a picture varies, from 0 (one flat colour) to 255. */
function rowContrast(bitmap: ImageBitmap): (y: number) => number {
  const width = 200;
  const height = Math.min(bitmap.height, 8000); // stay well inside Chrome's canvas limits
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(bitmap, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  return (y) => {
    const row = Math.min(height - 1, Math.floor(y / bitmap.height * height)) * width * 4;
    let low = 255;
    let high = 0;
    for (let i = row; i < row + width * 4; i += 4) {
      const light = 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
      if (light < low) low = light;
      if (light > high) high = light;
    }
    return Math.round(high - low);
  };
}

/** Make a fetched image printable. A long one is planned as several page-sized pieces. */
async function prepare({ bytes, mime }: ImageData): Promise<LoadedImage> {
  const blob = new Blob([bytes], { type: mime });
  const src = URL.createObjectURL(blob);
  try {
    // Reading the size does not decode the picture; only a long one needs its pixels.
    const { naturalWidth: width, naturalHeight: height } = await new Promise<HTMLImageElement>((resolve, reject) => {
      const probe = new Image();
      probe.onload = () => resolve(probe);
      probe.onerror = reject;
      probe.src = src;
    });
    if (!isLongImage(width, height)) return { src };
    const bitmap = await createImageBitmap(blob);
    const offsets = sliceOffsets(width, height, rowContrast(bitmap));
    bitmap.close();
    return { src, slices: { width, height, offsets } };
  } catch { return { src }; } // cannot be measured: print it whole
}

/** Load what is still missing and return the addresses that failed. `sources` maps an image to the rendition to print. */
async function loadImages(sources: Map<string, string>, onProgress: (done: number) => void): Promise<string[]> {
  const pending = [...sources.keys()].filter((url) => !images[url]);
  const loaded = sources.size - pending.length;
  const found = await fetchImages(pending, (url, signal) => fetchImage(sources.get(url)!, signal), {
    onProgress: (done) => onProgress(loaded + done),
  });
  for (const [url, image] of found) images[url] = await prepare(image); // one at a time: decoded pictures are large
  return pending.filter((url) => !images[url]);
}

/** Never print with missing images unless the reader chose to continue without them. */
function askAboutMissing(missing: number, total: number, text: ReturnType<typeof pdfText>): Promise<'retry' | 'continue'> {
  return new Promise((resolve) => {
    say({ kind: 'warning', message: text.failed(missing, total) }, [
      { label: text.retry, run: () => resolve('retry') },
      { label: text.continue, run: () => resolve('continue') },
    ], text.failedHelp);
    bookmark.querySelector('button')!.focus();
  });
}

async function show({ doc, lang }: PdfJob): Promise<void> {
  const text = pdfText(lang);
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  document.title = docBaseName(doc); // Chrome suggests this as the PDF file name

  // Show the text at once; images take their places when all of them are here.
  const page = $('page');
  const render = (loading: boolean) => { page.innerHTML = renderPdfBody(doc, images, lang, { loading }); }; // the renderer escapes every value from X
  render(true);

  const sources = new Map(collectMedia(doc).map((media) => [media.remoteUrl, printImageUrl(media)]));
  const total = sources.size;
  const progress = (done: number) => say(total
    ? { kind: 'progress', message: text.loading, count: text.images(done, total), part: done / total }
    : { kind: 'progress', message: text.preparing });
  const load = () => { progress(0); return loadImages(sources, progress); };
  let missing = await load();
  render(false);
  while (missing.length && await askAboutMissing(missing.length, total, text) === 'retry') {
    render(true);
    missing = await load();
    render(false);
  }
  await Promise.all([...page.querySelectorAll('img')].map((img) => img.decode().catch(() => {})));

  say({ kind: 'success', message: text.ready }, [{ label: text.print, run: () => window.print() }], text.readyHelp);
  window.print();
}

const job = await readPdfJob(new URLSearchParams(location.search).get('job') ?? '');
if (job) await show(job);
else say({ kind: 'error', message: pdfText((await getPagePreferences()).lang).expired });
