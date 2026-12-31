import { renderNotion, statProperties, DB_SCHEMA, NOTION_ARRAY_LIMIT } from '../render/notion';
import { getSettings, setSettings } from '../settings';
import { extFromMime } from '../images';
import { fetchImage, imageCandidates, mapPool, timeLimit, wait, MEDIA_TIME_LIMIT } from '../net';
import type { Language } from '../i18n';
import type { Document, MediaRef } from '../model';

export const NOTION_VERSION = '2022-06-28';
const BASE = 'https://api.notion.com/v1';
const DATABASE_TITLE = 'Postkeep Archive';
/** The extension used to be called XStash. Archives made then go on being used, under their old name. */
const isArchive = (title?: string) => title === DATABASE_TITLE || title === 'XStash Archive';
const MIB = 1024 * 1024;
const SINGLE_PART_LIMIT = 20 * MIB;   // larger files need Notion's multi-part flow
const FREE_PLAN_LIMIT = 5 * MIB;      // used when the workspace limit cannot be read
const CONCURRENT_UPLOADS = 3;         // Notion allows about three requests per second
const MAX_BLOCKS_PER_REQUEST = 900;   // the documented limit is 1000 including children
const MAX_BYTES_PER_REQUEST = 400_000;

export class NotionError extends Error {
  constructor(public status: number, message: string) { super(message); this.name = 'NotionError'; }
}

/** JSON or multipart request. Waits and retries when Notion says it is busy. */
async function call(token: string, method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<any> {
  const multipart = body instanceof FormData;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Notion-Version': NOTION_VERSION,
        ...(multipart ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : multipart ? body : JSON.stringify(body),
      signal,
    });
    // 429/529/503 mean the request was not processed, so repeating it cannot duplicate anything.
    if ([429, 503, 529].includes(res.status) && attempt < 4) {
      const seconds = Number(res.headers.get('Retry-After') ?? '1');
      await wait(Math.min(Number.isFinite(seconds) ? seconds : 1, 20) * 1000, signal);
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
    title: [{ type: 'text', text: { content: DATABASE_TITLE } }],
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

export type NotionFailure = 'invalid-token' | 'parent-inaccessible' | 'network-error' | 'notion-error' | 'no-response' | 'reloaded';
export type NotionValidationResult = { ok: true; title: string } | { error: NotionFailure };

/** Where posts can go: an existing database, or a page that will hold a new archive. */
export interface NotionTarget { title: string; databaseId?: string; parentPageId?: string }
export type NotionTargetsResult = { targets: NotionTarget[] } | { error: NotionFailure };

function failure(error: unknown): NotionFailure {
  if (!(error instanceof NotionError)) {
    if (/failed to fetch|networkerror/i.test(String(error))) return 'network-error';
    console.error('[Postkeep] could not read the reply from Notion', error);
    return 'notion-error';
  }
  if (error.status === 401) return 'invalid-token';
  return error.status === 403 || error.status === 404 ? 'parent-inaccessible' : 'notion-error';
}

const isTrashed = (object: any) => !!(object?.archived || object?.in_trash);
const bareId = (id?: string) => id?.replace(/-/g, '');
const plainText = (text?: any[]) => (text ?? []).map((part) => part.plain_text ?? '').join('').trim();
const databaseTarget = (db: any): NotionTarget => ({ title: plainText(db.title), databaseId: bareId(db.id), parentPageId: bareId(db.parent?.page_id) });
const pageTarget = (page: any): NotionTarget => ({
  title: plainText((Object.values(page.properties ?? {}) as any[]).find((property) => property?.type === 'title')?.title),
  parentPageId: bareId(page.id),
});

/** Links to databases and to pages look alike, so try both. */
async function readTarget(token: string, id: string): Promise<NotionTarget> {
  const db = await call(token, 'GET', `/databases/${id}`).catch((error) => {
    if (error instanceof NotionError && [400, 404].includes(error.status)) return null;
    throw error;
  });
  if (db && !isTrashed(db)) return databaseTarget(db);
  const page = await call(token, 'GET', `/pages/${id}`);
  if (isTrashed(page)) throw new NotionError(404, 'In the trash');
  return pageTarget(page);
}

/** Everything the connection can see, newest first, up to 300. Notion lists new permissions with some delay. */
async function search(token: string, object: 'page' | 'database', query?: string): Promise<any[]> {
  const found: any[] = [];
  let cursor: string | undefined;
  for (let request = 0; request < 3; request += 1) {
    const reply = await call(token, 'POST', '/search', {
      ...(query ? { query } : {}),
      filter: { property: 'object', value: object },
      sort: { timestamp: 'last_edited_time', direction: 'descending' },
      page_size: 100,
      ...(cursor ? { start_cursor: cursor } : {}),
    });
    found.push(...(reply.results ?? []));
    cursor = reply.has_more ? reply.next_cursor : undefined;
    if (!cursor) break;
  }
  return found.filter((item) => !isTrashed(item));
}

/**
 * The places a connection can save to: archives made earlier, then the pages the user gave it.
 * Pages inside those, and rows of databases, come along with them and are left out. With `link`,
 * only the page or database that has this id.
 */
export async function findNotionTargets(token: string, link?: string): Promise<NotionTargetsResult> {
  try {
    if (link) return { targets: [await readTarget(token, link)] };
    const [databases, pages] = await Promise.all([search(token, 'database', 'Archive'), search(token, 'page')]);
    const visible = new Set(pages.map((page) => bareId(page.id)));
    const outer = pages.filter(({ parent }) => !/^(database|data_source)_id$/.test(parent?.type) && !visible.has(bareId(parent?.page_id)));
    // A page inside a column or toggle does not tell which page it is on; offer it only when nothing else is there.
    const certain = outer.filter(({ parent }) => parent?.type !== 'block_id');
    return { targets: [
      ...databases.map(databaseTarget).filter(({ title }) => isArchive(title)),
      ...(certain.length ? certain : outer).map(pageTarget),
    ] };
  } catch (error) {
    return { error: failure(error) };
  }
}

/** Verify that the token works and still reaches the place posts are saved to. */
export async function validateNotionConnection(token: string, { databaseId, parentPageId }: Omit<NotionTarget, 'title'>): Promise<NotionValidationResult> {
  try {
    const db = databaseId ? await readTarget(token, databaseId).catch((error) => {
      if (parentPageId && failure(error) === 'parent-inaccessible') return null; // deleted: the next save makes a new one
      throw error;
    }) : null;
    return { ok: true, title: (db ?? await readTarget(token, parentPageId!)).title };
  } catch (error) {
    return { error: failure(error) };
  }
}

interface Database { id: string; properties: Record<string, { type?: string }> }

async function readDatabase(token: string, id: string): Promise<Database | null> {
  try {
    const db = await call(token, 'GET', `/databases/${id}`);
    return isTrashed(db) ? null : { id: db.id, properties: db.properties ?? {} };
  } catch (error) {
    if (error instanceof NotionError && error.status === 404) return null;
    throw error;
  }
}

/** Find an archive created earlier, for example before reconnecting or on another device. */
async function findDatabase(token: string, parentPageId: string): Promise<Database | null> {
  const found = (await search(token, 'database', 'Archive').catch(() => []))
    .find((db) => bareId(db.parent?.page_id) === bareId(parentPageId) && isArchive(plainText(db.title)));
  if (found) return { id: found.id, properties: found.properties ?? {} };
  // Search can miss what was shared a moment ago, and a second archive would be confusing: look at the page itself.
  const { results = [] } = await call(token, 'GET', `/blocks/${parentPageId}/children?page_size=100`).catch(() => ({}));
  const child = results.find((block: any) => block.type === 'child_database' && !isTrashed(block) && isArchive(block.child_database?.title));
  return child ? readDatabase(token, child.id) : null;
}

let resolving: Promise<Database> | null = null;

/** Reuse the archive database or create it. Concurrent exports share one lookup so only one is made. */
function resolveDatabase(token: string, parentPageId?: string, cachedId?: string): Promise<Database> {
  resolving ??= (async () => {
    let db = cachedId ? await readDatabase(token, cachedId) : null;
    if (!db && !parentPageId) throw new NotionError(404, 'The database is gone'); // it was not on a page
    db ??= await findDatabase(token, parentPageId!);
    db ??= { id: await ensureDatabase(token, parentPageId!), properties: {} };
    if (db.id !== cachedId) await setSettings({ notionDbId: db.id });
    return db;
  })().finally(() => { resolving = null; });
  return resolving;
}

/** People rename or remove columns. Send only what still fits; the title column can have any name. */
export function fitProperties(properties: Record<string, any>, schema: Database['properties']): Record<string, any> {
  if (!Object.keys(schema).length) return properties;
  const titleName = Object.keys(schema).find((name) => schema[name].type === 'title');
  return Object.fromEntries(Object.entries(properties).flatMap(([name, value]) => {
    const type = Object.keys(value)[0];
    if (type === 'title') return titleName ? [[titleName, value]] : [];
    return schema[name]?.type === type ? [[name, value]] : [];
  }));
}

interface ArchivedPage { id: string; url: string; complete: boolean }

/**
 * A thread shares its address with its first post, so a saved single post, or a thread saved when
 * fewer posts were loaded, must not pass for the whole. Unknown columns count as complete.
 */
function holdsAll(page: any, doc: Document): boolean {
  if (doc.kind !== 'thread') return true;
  const type = page.properties?.Type?.select?.name;
  const posts = page.properties?.Posts?.number;
  if (type === 'tweet') return false;
  return typeof posts !== 'number' || posts >= (doc.posts ?? 0);
}

async function findExisting(token: string, db: Database, doc: Document): Promise<ArchivedPage | null> {
  if (Object.keys(db.properties).length && db.properties.URL?.type !== 'url') return null;
  const { results = [] } = await call(token, 'POST', `/databases/${db.id}/query`, {
    filter: { property: 'URL', url: { equals: doc.meta.url } },
    page_size: 20,
  });
  const complete = results.find((page: any) => holdsAll(page, doc));
  const page = complete ?? results[0];
  return page ? { id: page.id, url: page.url, complete: !!complete } : null;
}

async function uploadLimit(token: string): Promise<number> {
  const me = await call(token, 'GET', '/users/me').catch(() => null);
  const limit = me?.bot?.workspace_limits?.max_file_upload_size_in_bytes;
  return Math.min(typeof limit === 'number' && limit > 0 ? limit : FREE_PLAN_LIMIT, SINGLE_PART_LIMIT);
}

async function uploadFile(token: string, blob: Blob, filename: string, signal: AbortSignal): Promise<string> {
  const upload = await call(token, 'POST', '/file_uploads', { mode: 'single_part', filename, content_type: blob.type }, signal);
  const form = new FormData();
  form.append('file', blob, filename);
  await call(token, 'POST', `/file_uploads/${upload.id}/send`, form, signal);
  return upload.id;
}

async function uploadImage(token: string, url: string, limit: number, signal: AbortSignal): Promise<string | null> {
  for (const candidate of imageCandidates(url)) {
    const image = await fetchImage(candidate, signal);
    if (!image) return null;
    if (image.bytes.byteLength > limit) continue; // try a smaller rendition
    return uploadFile(token, new Blob([image.bytes], { type: image.mime }), `image.${extFromMime(image.mime)}`, signal);
  }
  return null;
}

/** Upload the best quality that fits the workspace limit. */
async function uploadVideo(token: string, media: MediaRef, limit: number, signal: AbortSignal): Promise<string | null> {
  for (const url of media.videoVariants ?? (media.videoUrl ? [media.videoUrl] : [])) {
    const res = await fetch(url, { credentials: 'omit', signal });
    if (!res.ok) continue;
    if (Number(res.headers.get('content-length') ?? 0) > limit) { await res.body?.cancel(); continue; }
    const blob = await res.blob();
    if (blob.size <= limit) return uploadFile(token, new Blob([blob], { type: 'video/mp4' }), 'media.mp4', signal);
  }
  return null;
}

/**
 * Copy media into the workspace. Anything that cannot be uploaded stays visible as a linked
 * image (plus a link to the video) and is counted, so the user hears about it.
 */
async function uploadMedia(token: string, blocks: any[], signal: AbortSignal, onProgress?: (done: number, total: number) => void): Promise<number> {
  const pending = blocks.filter((block) => block._media);
  if (!pending.length) return 0;
  const limit = await uploadLimit(token);
  let done = 0;
  let linked = 0;
  onProgress?.(0, pending.length);
  await mapPool(pending, CONCURRENT_UPLOADS, async (block) => {
    const media: MediaRef = block._media;
    delete block._media;
    const attempt = (task: Promise<string | null>) => task.catch((error) => {
      if (error instanceof NotionError && error.status === 401) throw error;
      return null;
    });
    const caption = (content?: string, link?: string) => (content
      ? { caption: [{ type: 'text', text: { content: content.slice(0, 2000), link: link ? { url: link } : null } }] }
      : {});
    const videoId = media.videoUrl ? await attempt(uploadVideo(token, media, limit, signal)) : null;
    if (videoId) {
      block.video = { type: 'file_upload', file_upload: { id: videoId }, ...caption(media.alt) };
    } else {
      const imageId = await attempt(uploadImage(token, media.remoteUrl, limit, signal));
      if (!imageId || media.videoUrl) linked += 1;
      block.type = 'image';
      delete block.video;
      block.image = {
        ...(imageId
          ? { type: 'file_upload', file_upload: { id: imageId } }
          : { type: 'external', external: { url: media.remoteUrl } }),
        ...(media.videoUrl ? caption('▶ Video / GIF', media.videoUrl) : caption(media.alt)),
      };
    }
    done += 1;
    onProgress?.(done, pending.length);
  });
  return linked;
}

const nestedBlocks = (block: any): any[] => block[block.type]?.children ?? [];

/** Group blocks into requests that respect Notion's count and size limits. */
export function batchBlocks(blocks: any[]): any[][] {
  const batches: any[][] = [];
  let batch: any[] = [];
  let count = 0;
  let bytes = 0;
  for (const block of blocks) {
    const weight = 1 + nestedBlocks(block).length;
    const size = new TextEncoder().encode(JSON.stringify(block)).length;
    if (batch.length && (batch.length >= NOTION_ARRAY_LIMIT || count + weight > MAX_BLOCKS_PER_REQUEST || bytes + size > MAX_BYTES_PER_REQUEST)) {
      batches.push(batch);
      batch = []; count = 0; bytes = 0;
    }
    batch.push(block);
    count += weight;
    bytes += size;
  }
  if (batch.length) batches.push(batch);
  return batches;
}

export interface NotionExportResult {
  ok?: boolean;
  url?: string;
  /** The post was already archived; only its numbers were refreshed. */
  existing?: boolean;
  /** That archived page holds fewer posts of the thread than this export does. */
  partial?: boolean;
  /** Images or videos that are linked rather than stored in Notion. */
  linked?: number;
  error?: string;
}

export interface NotionExportOptions {
  lang?: Language;
  /** Create a new page even when the post is already in the database. */
  force?: boolean;
  onProgress?: (done: number, total: number) => void;
  /** Cancels the export, as long as its page has not been created yet. */
  signal?: AbortSignal;
}

/** Service-worker side of a Notion export: database → duplicate check → media → page → remaining blocks. */
export async function runNotionExport(doc: Document, { lang, force, onProgress, signal }: NotionExportOptions = {}): Promise<NotionExportResult> {
  try {
    const { notionToken: token, notionParentPageId: parentId, notionDbId } = await getSettings();
    if (!token) return { error: 'no-token' };
    if (!parentId && !notionDbId) return { error: 'no-parent' };

    const db = await resolveDatabase(token, parentId, notionDbId);
    const existing = force ? null : await findExisting(token, db, doc);
    if (signal?.aborted) return { error: 'cancelled' };
    if (existing) {
      // Leave the body alone: the user may have added notes to it.
      await call(token, 'PATCH', `/pages/${existing.id}`, { properties: fitProperties(statProperties(doc), db.properties) });
      return { ok: true, url: existing.url, existing: true, ...(existing.complete ? {} : { partial: true }) };
    }

    const { properties, blocks } = renderNotion(doc, lang);
    const media = timeLimit(MEDIA_TIME_LIMIT, signal);
    const linked = await uploadMedia(token, blocks, media.signal, onProgress).finally(media.release);
    if (signal?.aborted) return { error: 'cancelled' };
    const [first = [], ...rest] = batchBlocks(blocks);
    const page = await createRow(token, db.id, fitProperties(properties, db.properties), first);
    try {
      for (const batch of rest) await appendBlocks(token, page.id, batch);
    } catch (error) {
      // Do not leave half an article behind, or the next attempt would find it and stop.
      await call(token, 'PATCH', `/pages/${page.id}`, { archived: true }).catch(() => {});
      throw error;
    }
    return { ok: true, url: page.url, linked };
  } catch (error) {
    if (!(error instanceof NotionError)) {
      return { error: /failed to fetch|networkerror/i.test(String(error)) ? 'network-error' : String(error) };
    }
    const reason = failure(error);
    return { error: reason === 'notion-error' ? `${error.message} (${error.status})` : reason };
  }
}
