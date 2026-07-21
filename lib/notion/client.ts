import { renderNotion, DB_SCHEMA } from '../render/notion';
import { getSettings, setSettings } from '../settings';
import type { Document } from '../model';

export const NOTION_VERSION = '2022-06-28';
const BASE = 'https://api.notion.com/v1';

export class NotionError extends Error {
  constructor(public status: number, message: string) { super(message); this.name = 'NotionError'; }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(token: string, method: string, path: string, body?: unknown): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Notion-Version': NOTION_VERSION,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 429 && attempt < 4) {
      const ra = Number(res.headers.get('Retry-After') ?? '1');
      await sleep((Number.isFinite(ra) ? ra : 1) * 1000);
      continue;
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new NotionError(res.status, json?.message ?? res.statusText ?? 'Notion error');
    return json;
  }
}

export async function ensureDatabase(token: string, parentPageId: string): Promise<string> {
  const db = await call(token, 'POST', '/databases', {
    parent: { type: 'page_id', page_id: parentPageId },
    title: [{ type: 'text', text: { content: 'XStash Archive' } }],
    properties: DB_SCHEMA,
  });
  return db.id;
}

export async function createRow(token: string, dbId: string, properties: Record<string, any>, children: any[]): Promise<{ id: string; url: string }> {
  const page = await call(token, 'POST', '/pages', {
    parent: { type: 'database_id', database_id: dbId },
    properties,
    children,
  });
  return { id: page.id, url: page.url };
}

export async function appendBlocks(token: string, pageId: string, children: any[]): Promise<void> {
  await call(token, 'PATCH', `/blocks/${pageId}/children`, { children });
}

export type NotionValidationResult =
  | { ok: true }
  | { error: 'invalid-token' | 'parent-inaccessible' | 'network-error' | 'notion-error' | 'no-response' };

/** Verify the transient token and that its integration can read the configured parent page. */
export async function validateNotionConnection(token: string, parentPageId: string): Promise<NotionValidationResult> {
  try {
    await call(token, 'GET', `/pages/${parentPageId}`);
    return { ok: true };
  } catch (error) {
    if (error instanceof NotionError) {
      if (error.status === 401) return { error: 'invalid-token' };
      if (error.status === 403 || error.status === 404) return { error: 'parent-inaccessible' };
      return { error: 'notion-error' };
    }
    return { error: 'network-error' };
  }
}

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

/** Upload an mp4 (fetched by URL) to Notion; returns the file_upload id, or null on failure. */
async function uploadMp4(token: string, url: string): Promise<string | null> {
  const res = await fetch(url, { credentials: 'omit' });
  if (!res.ok) return null;
  const blob = await res.blob();
  if (blob.size > 20 * 1024 * 1024) return null; // too large → caller falls back to the poster
  const fu = await call(token, 'POST', '/file_uploads', { mode: 'single_part', filename: 'media.mp4', content_type: 'video/mp4' });
  const form = new FormData();
  form.append('file', blob, 'media.mp4');
  const send = await fetch(`${BASE}/file_uploads/${fu.id}/send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Notion-Version': NOTION_VERSION },
    body: form,
  });
  return send.ok ? fu.id : null;
}

/**
 * Resolve `_poster`-tagged external video blocks (from renderNotion): X's video.twimg.com
 * blocks hotlinking, so upload the mp4 to Notion and reference it as a file_upload; if that
 * fails, fall back to the static poster image (visible) rather than a broken external video.
 */
async function resolveVideoUploads(token: string, blocks: any[]): Promise<void> {
  for (const b of blocks) {
    if (!b || !b._poster) continue;
    const mp4 = b.video?.external?.url;
    let fileId: string | null = null;
    try { if (mp4) fileId = await uploadMp4(token, mp4); } catch { fileId = null; }
    if (fileId) {
      b.video = { type: 'file_upload', file_upload: { id: fileId } };
    } else {
      b.type = 'image';
      b.image = { type: 'external', external: { url: b._poster } };
      delete b.video;
    }
    delete b._poster;
  }
}

export interface NotionExportResult { ok?: boolean; url?: string; error?: string }

/** Full SW-side orchestration: settings → ensure DB → create row → append remaining blocks. */
export async function runNotionExport(doc: Document): Promise<NotionExportResult> {
  try {
    const s = await getSettings();
    if (!s.notionToken) return { error: 'no-token' };
    if (!s.notionParentPageId) return { error: 'no-parent' };
    const token = s.notionToken;

    let dbId = s.notionDbId;
    if (!dbId) {
      dbId = await ensureDatabase(token, s.notionParentPageId);
      await setSettings({ notionDbId: dbId });
    }

    const { properties, blocks } = renderNotion(doc);
    await resolveVideoUploads(token, blocks); // upload any animated_gif/video mp4s (X blocks hotlinking)
    let page: { id: string; url: string };
    try {
      page = await createRow(token, dbId, properties, blocks.slice(0, 100));
    } catch (e) {
      // Only a 404 means the cached DB is gone (deleted/unshared) → recreate once.
      // A 400 is a malformed payload — let it surface instead of spawning a duplicate DB.
      if (e instanceof NotionError && e.status === 404) {
        dbId = await ensureDatabase(token, s.notionParentPageId);
        await setSettings({ notionDbId: dbId });
        page = await createRow(token, dbId, properties, blocks.slice(0, 100));
      } else throw e;
    }
    for (const part of chunk(blocks.slice(100), 100)) await appendBlocks(token, page.id, part);
    return { ok: true, url: page.url };
  } catch (e) {
    const status = e instanceof NotionError ? ` (${e.status})` : '';
    return { error: (e instanceof Error ? e.message : String(e)) + status };
  }
}
