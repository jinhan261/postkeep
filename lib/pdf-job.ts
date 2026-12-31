import { browser } from 'wxt/browser';
import type { Document } from './model';
import type { Language } from './i18n';

export interface PdfJob { doc: Document; lang: Language; createdAt: number }

const PREFIX = 'pdf:';
const KEEP = 5;

/** Hand a document to the preview tab through session storage: memory only, extension pages only. */
export async function createPdfJob(doc: Document, lang: Language): Promise<string> {
  const stored = await browser.storage.session.get(null) as Record<string, PdfJob>;
  const stale = Object.entries(stored)
    .filter(([key]) => key.startsWith(PREFIX))
    .sort(([, a], [, b]) => b.createdAt - a.createdAt)
    .slice(KEEP - 1)
    .map(([key]) => key);
  if (stale.length) await browser.storage.session.remove(stale);
  const id = crypto.randomUUID();
  await browser.storage.session.set({ [PREFIX + id]: { doc, lang, createdAt: Date.now() } satisfies PdfJob });
  return id;
}

export async function readPdfJob(id: string): Promise<PdfJob | null> {
  const key = PREFIX + id;
  return ((await browser.storage.session.get(key)) as Record<string, PdfJob>)[key] ?? null;
}
