import { browser } from 'wxt/browser';
import type { Document } from './model';
import type { FolderProblem } from './folder';
import type { Language } from './i18n';
import type { Preview } from './preview';
import type { NotionExportResult, NotionTargetsResult, NotionValidationResult } from './notion/client';

/** Content script or popup → service worker. */
export type BackgroundRequest =
  | { type: 'xstash:download-markdown'; jobId: string; doc: Document; baseName: string; lang: Language; frontmatter: boolean }
  | { type: 'xstash:open-pdf'; doc: Document; lang: Language }
  | { type: 'xstash:notion-export'; jobId: string; doc: Document; lang: Language; force?: boolean }
  /** Where can this token save to? `link` is the id from a pasted link. */
  | { type: 'xstash:notion-targets'; token: string; link?: string }
  | { type: 'xstash:notion-validate'; token: string; databaseId?: string; parentPageId?: string }
  | { type: 'xstash:open-settings'; view?: 'folder' }
  /** From the page that asks for the folder: leave it and come back, so that Chrome offers to remember it. */
  | { type: 'xstash:reopen' }
  | { type: 'xstash:show-download'; id: number }
  /** Also reaches the offscreen page, which stops fetching images for the job. */
  | { type: 'xstash:cancel'; jobId: string };

export interface DownloadResult {
  ok: boolean;
  total?: number;
  missing?: number;
  missingVideos?: number;
  /** Videos saved in a lower quality, because the best was too large or too slow. */
  lowerVideos?: number;
  textOnly?: boolean;
  /** One ZIP instead of a folder, because Chrome is set to ask where to save every single file. */
  zipped?: boolean;
  /** The folder the user chose. The post is there, unless `folderProblem` says why it is in the downloads folder. */
  folder?: string;
  folderProblem?: FolderProblem;
  /** Started, but not finished yet: a large file, or a save dialog that is still open. */
  pending?: boolean;
  /** Chrome's id of the download, to show the file in its folder. */
  id?: number;
  error?: 'cancelled' | 'failed' | 'no-response' | 'reloaded';
}

export interface BackgroundResponses {
  'xstash:download-markdown': DownloadResult;
  'xstash:open-pdf': { ok: boolean };
  'xstash:notion-export': NotionExportResult;
  'xstash:notion-targets': NotionTargetsResult;
  'xstash:notion-validate': NotionValidationResult;
  'xstash:open-settings': { ok: boolean };
  'xstash:reopen': { ok: boolean };
  'xstash:show-download': { ok: boolean };
  'xstash:cancel': { ok: boolean };
}

/** Service worker → offscreen page (which can create blob: URLs). */
export type OffscreenRequest =
  | { type: 'xstash:offscreen-bundle'; jobId: string; doc: Document; baseName: string; lang: Language; frontmatter: boolean }
  | { type: 'xstash:offscreen-save'; jobId: string; title: string; fallback: string; files: BundledFile[] }
  | { type: 'xstash:offscreen-zip'; name: string; files: BundledFile[] }
  | { type: 'xstash:offscreen-release'; urls: string[] };
/** `path` is relative to the export's folder. */
export interface BundledFile { path: string; url: string }
export interface BundledFiles { name: string; files: BundledFile[]; total: number; missing: number; missingVideos: number; lowerVideos: number }
export type BundleResult = BundledFiles | { cancelled: true };
/** `folder` is missing when the user has not chosen one. */
export interface FolderResult { folder?: string; outcome?: 'saved' | 'cancelled' | FolderProblem }

/** Progress for a running job; relayed to the tab that started it. For the step `video`, the numbers are bytes. */
export interface ProgressMessage { type: 'xstash:progress'; jobId: string; step?: 'images' | 'video'; done: number; total: number; part?: number }

/** Popup → content script in the active tab. */
export type PageAction = 'markdown' | 'pdf' | 'notion';
export type PageRequest =
  | { type: 'xstash:page-info'; thread: boolean }
  | { type: 'xstash:page-export'; action: PageAction; thread: boolean };
/** `loading`: this is a post page, but X has not shown the post yet. `null`: not a post page. */
export type PageInfoReply = PageInfo | { loading: true } | null;
export interface PageInfo { preview: Preview; kind: Document['kind']; threadLength: number }

/** After an update or reload, content scripts already on a page lose their extension. */
export const isExtensionReloaded = (error?: unknown): boolean =>
  !browser.runtime?.id || /context invalidated/i.test(String(error ?? ''));

/** Send a request to the service worker. A missing reply or a dead worker becomes an `error` value. */
export async function sendToBackground<T extends BackgroundRequest>(
  request: T,
): Promise<BackgroundResponses[T['type']] | { ok: false; error: 'no-response' | 'reloaded' }> {
  try {
    return (await browser.runtime.sendMessage(request)) ?? { ok: false, error: 'no-response' };
  } catch (error) {
    if (isExtensionReloaded(error)) return { ok: false, error: 'reloaded' };
    console.warn('[Postkeep] background request failed', request.type, error);
    return { ok: false, error: 'no-response' };
  }
}
