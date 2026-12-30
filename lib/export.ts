import type { Document } from './model';
import { pageText, type Language, type PageText } from './i18n';
import { sendToBackground, type DownloadResult, type PageAction, type ProgressMessage } from './messages';
import { docBaseName } from './naming';
import { previewOf } from './preview';
import { resolveDocument } from './resolve';
import { getPagePreferences, type PagePreferences } from './settings';
import { Toast, type ToastAction, type ToastContent } from './ui/toast';
import { shownPicture } from './x-page';

export interface ExportTarget { id: string; article: HTMLElement | null; wholeThread: boolean }

const running = new Set<string>();
const progressListeners = new Map<string, (progress: ProgressMessage) => void>();

export function handleProgress(progress: ProgressMessage): void {
  progressListeners.get(progress.jobId)?.(progress);
}

/** One export in progress. */
interface Job { doc: Document; text: PageText; prefs: PagePreferences; jobId: string; force: boolean; retry: ToastAction; saveCopy: () => void }

function sentences(parts: string[], lang: Language): string {
  if (parts.length < 2) return parts[0] ?? '';
  const stop = lang === 'zh' ? '。' : '.';
  return parts.map((part) => part.replace(/[。.]$/, '') + stop).join(lang === 'zh' ? '' : ' ');
}

/** What the reader should know about an export that otherwise succeeded. */
function notes(doc: Document, text: PageText): string[] {
  const unsupported = doc.blocks.filter((block) => block.type === 'unsupported').length;
  return [...(doc.truncated ? [text.truncated] : []), ...(unsupported ? [text.unsupported(unsupported)] : [])];
}

/** The result of an export that worked, with everything that is missing from it. */
function success({ doc, text, prefs }: Job, message: string, { incomplete = false, actions }: { incomplete?: boolean; actions?: ToastAction[] } = {}): ToastContent {
  const extra = notes(doc, text);
  return { kind: incomplete || extra.length ? 'warning' : 'success', message: sentences([message, ...extra], prefs.lang), actions };
}

async function download(job: Job): Promise<ToastContent> {
  const { doc, text, prefs, jobId, retry } = job;
  const result = await sendToBackground({
    type: 'xstash:download-markdown', jobId, doc,
    baseName: docBaseName(doc, prefs.filenameStyle), lang: prefs.lang, frontmatter: prefs.frontmatter,
  });
  if (!result.ok) {
    if (result.error === 'cancelled') return { kind: 'warning', message: text.cancelled };
    if (result.error === 'reloaded') return { kind: 'error', message: text.reloaded };
    return { kind: 'error', message: result.error === 'no-response' ? text.errors['no-response'] : text.downloadFailed, actions: [retry] };
  }
  const { id } = result as DownloadResult;
  const show: ToastAction[] = id === undefined ? [] : [{ label: text.showFile, run: () => void sendToBackground({ type: 'xstash:show-download', id }) }];
  if ('textOnly' in result && result.textOnly) return success(job, text.savedTextOnly, { incomplete: true, actions: [retry] });
  const { missing = 0, missingVideos = 0, total = missing } = result as DownloadResult;
  if (missing || missingVideos) {
    const message = sentences([
      missing ? text.savedMissing(missing, total) : text.saved,
      ...(missingVideos ? [text.videosLinked(missingVideos)] : []),
    ], prefs.lang);
    return success(job, message, { incomplete: true, actions: [retry] });
  }
  return 'pending' in result && result.pending ? success(job, text.savePending) : success(job, text.saved, { actions: show });
}

async function openPdf(job: Job): Promise<ToastContent> {
  const { doc, text, prefs, retry } = job;
  const result = await sendToBackground({ type: 'xstash:open-pdf', doc, lang: prefs.lang });
  if (result.ok) return success(job, text.openingPdf);
  if ('error' in result && result.error === 'reloaded') return { kind: 'error', message: text.reloaded };
  return { kind: 'error', message: text.pdfFailed, actions: [retry] };
}

async function saveToNotion(job: Job): Promise<ToastContent> {
  const { doc, text, prefs, jobId, force, retry, saveCopy } = job;
  const result = await sendToBackground({ type: 'xstash:notion-export', jobId, doc, lang: prefs.lang, force });
  if (!result.ok) {
    const error = result.error ?? 'no-response';
    if (error === 'cancelled') return { kind: 'warning', message: text.cancelled };
    if (error === 'reloaded') return { kind: 'error', message: text.reloaded };
    const needsSettings = ['no-token', 'no-parent', 'invalid-token'].includes(error);
    return {
      kind: 'error',
      message: text.errors[error] ?? text.notionFailed(error),
      actions: [needsSettings ? { label: text.openSettings, run: openSettings } : retry],
    };
  }
  const { url, existing, partial, linked } = result as { url?: string; existing?: boolean; partial?: boolean; linked?: number };
  const open = url && /^https:\/\//.test(url)
    ? [{ label: text.open, run: () => void window.open(url, '_blank', 'noopener') }]
    : [];
  if (existing) {
    return {
      kind: partial ? 'warning' : 'success',
      message: partial ? text.notionPartial(doc.posts ?? 0) : text.notionExisting,
      actions: [...open, { label: partial ? text.saveThread : text.saveAgain, run: saveCopy }],
    };
  }
  if (linked) return success(job, text.notionLinked(linked), { incomplete: true, actions: open });
  return success(job, text.notionSaved, { actions: open });
}

export const openSettings = (): void => void sendToBackground({ type: 'xstash:open-settings' });

/** Run one export with a single status message from start to result. */
export async function runExport(action: PageAction, target: ExportTarget, { force = false } = {}): Promise<void> {
  let prefs: PagePreferences;
  try { prefs = await getPagePreferences(); } catch {
    // Storage is unavailable only when this page outlived an extension update.
    const text = pageText(document.documentElement.lang.startsWith('zh') ? 'zh' : 'en');
    new Toast(text, { kind: 'error', message: text.reloaded });
    return;
  }
  const text = pageText(prefs.lang);
  const retry: ToastAction = { label: text.retry, run: () => void runExport(action, target, { force }) };
  const key = `${action}:${target.id}`;
  if (running.has(key)) { new Toast(text, { kind: 'warning', message: text.busy }); return; }

  const doc = resolveDocument(target.id, target.article, target.wholeThread);
  if (!doc) { new Toast(text, { kind: 'error', message: text.notFound, actions: [retry] }); return; }

  running.add(key);
  const jobId = crypto.randomUUID();
  const starting = { markdown: text.packing(0, 0), pdf: text.openingPdf, notion: text.notionWorking }[action];
  let cancelling = false;
  const cancel: ToastAction = {
    label: text.cancel,
    keepOpen: true, // the job decides how it ends: it may have finished just before
    run: () => {
      cancelling = true;
      toast.update({ kind: 'progress', message: text.cancelling, actions: [] });
      void sendToBackground({ type: 'xstash:cancel', jobId });
    },
  };
  const cancellable = action === 'markdown' || action === 'notion';
  const preview = previewOf(doc);
  const toast = new Toast(text, { kind: 'progress', message: starting, actions: cancellable ? [cancel] : [] }, { of: preview, picture: shownPicture(target.article, preview.picture) });
  progressListeners.set(jobId, ({ step, done, total, part = total ? done / total : undefined }) => {
    if (cancelling) return;
    const message = action === 'notion' ? (done < total ? text.notionImages(done, total) : text.notionWorking)
      : step === 'video' ? text.packingVideo(done, total) : text.packing(done, total);
    toast.update({ kind: 'progress', message, part });
  });

  const job: Job = { doc, text, prefs, jobId, force, retry, saveCopy: () => void runExport(action, target, { force: true }) };
  try {
    const outcome = await { markdown: download, pdf: openPdf, notion: saveToNotion }[action](job);
    progressListeners.delete(jobId);
    toast.update(outcome);
  } catch (error) {
    console.error('[XStash] export failed', action, error);
    toast.update({ kind: 'error', message: text.exportFailed, actions: [retry] });
  } finally {
    progressListeners.delete(jobId);
    running.delete(key);
  }
}
