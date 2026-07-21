import { browser } from 'wxt/browser';
import type { Document } from '../model';
import type { NotionExportResult, NotionValidationResult } from './client';

export interface NotionExportRequest { type: 'x-md:notion-export'; doc: Document }
export interface NotionValidationRequest {
  type: 'x-md:notion-validate';
  token: string;
  parentPageId: string;
}

/** Ask the background SW to export this Document to Notion. */
export async function sendNotionExport(doc: Document): Promise<NotionExportResult> {
  try {
    const r = (await browser.runtime.sendMessage({ type: 'x-md:notion-export', doc } as NotionExportRequest)) as NotionExportResult | undefined;
    // The SW may be evicted mid-flight and resolve with no reply (undefined) — coerce.
    return r ?? { error: 'no-response' };
  } catch (e) {
    return { error: String(e) };
  }
}

/** Ask the background SW to verify credentials without persisting the candidate token. */
export async function sendNotionValidation(token: string, parentPageId: string): Promise<NotionValidationResult> {
  try {
    const r = (await browser.runtime.sendMessage({
      type: 'x-md:notion-validate', token, parentPageId,
    } as NotionValidationRequest)) as NotionValidationResult | undefined;
    return r ?? { error: 'no-response' };
  } catch {
    return { error: 'network-error' };
  }
}
