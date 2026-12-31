import { collectMedia, type Document } from './model';
import { pageText, type Language, type PageText } from './i18n';
import { sendToBackground, type DownloadResult, type PageAction, type ProgressMessage } from './messages';
import { docBaseName } from './naming';
import { resolveDocument } from './resolve';
import { getPagePreferences, type PagePreferences } from './settings';
import { JobStatus, type JobAction, type JobContent } from './ui/job-status';
import { buttonOf, markKept } from './ui/post-button';
import { Ribbon } from './ui/ribbon';

export interface ExportTarget { id: string; article: HTMLElement | null; wholeThread: boolean }

const running = new Set<string>();
const progressListeners = new Map<string, (progress: ProgressMessage) => void>();

export function handleProgress(progress: ProgressMessage): void {
  progressListeners.get(progress.jobId)?.(progress);
}

/** One export in progress. */
interface Job { doc: Document; text: PageText; prefs: PagePreferences; jobId: string; force: boolean; retry: JobAction; saveCopy: JobAction['run'] }

/** `kept`: the post is now in a file or in Notion. */
type Outcome = JobContent & { kept?: boolean };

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
function success({ doc, text, prefs }: Job, message: string, { incomplete = false, kept = true, actions }: { incomplete?: boolean; kept?: boolean; actions?: JobAction[] } = {}): Outcome {
  const extra = notes(doc, text);
  return { kind: incomplete || extra.length ? 'warning' : 'success', message: sentences([message, ...extra], prefs.lang), actions, kept };
}

async function download(job: Job): Promise<Outcome> {
  const { doc, text, prefs, jobId, retry } = job;
  const result = await sendToBackground({
    type: 'xstash:download-markdown', jobId, doc,
    baseName: docBaseName(doc, prefs.filenameStyle), lang: prefs.lang, frontmatter: prefs.frontmatter,
  });
  if (!result.ok) {
    if (result.error === 'cancelled') return { kind: 'cancelled', message: text.cancelled };
    if (result.error === 'reloaded') return reloadNeeded(text);
    return { kind: 'error', message: result.error === 'no-response' ? text.errors['no-response'] : text.downloadFailed, actions: [retry] };
  }
  const { id, folder, folderProblem } = result as DownloadResult;
  const show: JobAction[] = id === undefined ? [] : [{ label: text.showFile, run: () => void sendToBackground({ type: 'xstash:show-download', id }) }];
  if ('textOnly' in result && result.textOnly) return success(job, text.savedTextOnly, { incomplete: true, actions: [retry] });
  const { missing = 0, missingVideos = 0, lowerVideos = 0, total = missing } = result as DownloadResult;
  const saved = folder && !folderProblem ? text.savedTo(folder) : text.saved;
  if (missing || missingVideos || lowerVideos || folderProblem) {
    const message = sentences([
      ...(folderProblem ? [text.folderProblems[folderProblem](folder!)] : []),
      ...(missing ? [text.savedMissing(missing, total)] : folderProblem ? [] : [saved]),
      ...(missingVideos ? [text.videosLinked(missingVideos)] : []),
      ...(lowerVideos ? [text.videosLower(lowerVideos)] : []),
    ], prefs.lang);
    const allow: JobAction = { label: folderProblem === 'permission' ? text.allowFolder : text.chooseFolder, run: () => openSettings('folder') };
    return success(job, message, { incomplete: true, actions: [folderProblem ? allow : retry] });
  }
  if ('pending' in result && result.pending) return success(job, text.savePending, { kept: false });
  return success(job, 'zipped' in result && result.zipped ? text.savedZip : saved, { actions: show });
}

async function openPdf(job: Job): Promise<Outcome> {
  const { doc, text, prefs, retry } = job;
  const result = await sendToBackground({ type: 'xstash:open-pdf', doc, lang: prefs.lang });
  if (result.ok) return success(job, text.openingPdf, { kept: false });
  if ('error' in result && result.error === 'reloaded') return reloadNeeded(text);
  return { kind: 'error', message: text.pdfFailed, actions: [retry] };
}

async function saveToNotion(job: Job): Promise<Outcome> {
  const { doc, text, prefs, jobId, force, retry, saveCopy } = job;
  const result = await sendToBackground({ type: 'xstash:notion-export', jobId, doc, lang: prefs.lang, force });
  if (!result.ok) {
    const error = result.error ?? 'no-response';
    if (error === 'cancelled') return { kind: 'cancelled', message: text.cancelled };
    if (error === 'reloaded') return reloadNeeded(text);
    const needsSettings = ['no-token', 'no-parent', 'invalid-token'].includes(error);
    return {
      kind: 'error',
      message: text.errors[error] ?? text.notionFailed(error),
      actions: [needsSettings ? { label: text.openSettings, run: () => openSettings() } : retry],
    };
  }
  const { url, existing, partial, linked } = result as { url?: string; existing?: boolean; partial?: boolean; linked?: number };
  const open = url && /^https:\/\//.test(url)
    ? [{ label: text.open, run: () => void window.open(url, '_blank', 'noopener') }]
    : [];
  if (existing) {
    return {
      kind: partial ? 'warning' : 'success',
      kept: !partial,
      message: partial ? text.notionPartial(doc.posts ?? 0) : text.notionExisting,
      actions: [...open, { label: partial ? text.saveThread : text.saveAgain, run: saveCopy, handsOn: true }],
    };
  }
  if (linked) return success(job, text.notionLinked(linked), { incomplete: true, actions: open });
  return success(job, text.notionSaved, { actions: open });
}

/** The page has to be loaded again before anything works. */
export const reloadNeeded = (text: PageText, message = text.reloaded): JobContent => ({ kind: 'error', message, actions: [{ label: text.reload, run: () => location.reload() }] });
export const openSettings = (view?: 'folder'): void => void sendToBackground({ type: 'xstash:open-settings', view });

/** Run one export. Its bookmark shows it from start to result; without one from the menu, it comes out of the post's button. */
export async function runExport(action: PageAction, target: ExportTarget, { force = false, ribbon = new Ribbon(() => buttonOf(target.id)) }: { force?: boolean; ribbon?: Ribbon } = {}): Promise<void> {
  let prefs: PagePreferences;
  try { prefs = await getPagePreferences(); } catch {
    // Storage is unavailable only when this page outlived an extension update.
    const text = pageText(document.documentElement.lang.startsWith('zh') ? 'zh' : 'en');
    new JobStatus(text, reloadNeeded(text), ribbon);
    return;
  }
  const text = pageText(prefs.lang);
  const retry: JobAction = { label: text.retry, handsOn: true, run: (same) => void runExport(action, target, { force, ribbon: same }) };
  const key = `${action}:${target.id}`;
  if (running.has(key)) { new JobStatus(text, { kind: 'warning', message: text.busy }, ribbon); return; }

  const doc = resolveDocument(target.id, target.article, target.wholeThread);
  if (!doc) { new JobStatus(text, reloadNeeded(text, text.notFound), ribbon); return; }

  running.add(key);
  const jobId = crypto.randomUUID();
  let cancelling = false;
  const cancel: JobAction = {
    label: text.cancel,
    handsOn: true, // the job decides how it ends: it may have finished just before
    run: () => {
      cancelling = true;
      job.update({ kind: 'progress', message: text.cancelling, actions: [] });
      void sendToBackground({ type: 'xstash:cancel', jobId });
    },
  };
  const pictures = collectMedia(doc).length;
  const starting: JobContent = action === 'pdf' ? { kind: 'progress', message: text.openingPdf }
    : action === 'notion' ? { kind: 'progress', message: text.notionWorking, actions: [cancel] }
      : { kind: 'progress', message: pictures ? text.gettingImages : text.preparing, count: pictures ? text.images(0, pictures) : undefined, part: pictures ? 0 : undefined, actions: [cancel] };
  const job = new JobStatus(text, starting, ribbon);
  progressListeners.set(jobId, ({ step, done, total, part = total ? done / total : undefined }) => {
    if (cancelling) return;
    if (action === 'notion') job.update({ kind: 'progress', part, ...(done < total ? { message: text.notionImages, count: text.images(done, total) } : { message: text.notionWorking }) });
    else if (step === 'video') job.update({ kind: 'progress', part, message: text.gettingVideo, count: text.megabytes(done, total) });
    else job.update({ kind: 'progress', part, ...(total ? { message: text.gettingImages, count: text.images(done, total) } : { message: text.preparing }) });
  });

  const context: Job = { doc, text, prefs, jobId, force, retry, saveCopy: (same) => void runExport(action, target, { force: true, ribbon: same }) };
  try {
    const { kept, ...outcome } = await { markdown: download, pdf: openPdf, notion: saveToNotion }[action](context);
    progressListeners.delete(jobId);
    if (kept) markKept(target.id);
    job.update(outcome);
  } catch (error) {
    console.error('[Postkeep] export failed', action, error);
    job.update({ kind: 'error', message: text.exportFailed, actions: [retry] });
  } finally {
    progressListeners.delete(jobId);
    running.delete(key);
  }
}
