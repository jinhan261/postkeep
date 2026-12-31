import { describe, it, expect, beforeEach, vi } from 'vitest';
const { settings } = vi.hoisted(() => ({ settings: {} as Record<string, any> }));
vi.mock('../settings', () => ({
  getSettings: async () => ({ ...settings }),
  setSettings: async (patch: Record<string, any>) => { Object.assign(settings, patch); },
}));

import {
  ensureDatabase, createRow, appendBlocks, findNotionTargets, validateNotionConnection, runNotionExport, batchBlocks, fitProperties, NOTION_VERSION,
} from './client';
import type { Document } from '../model';

let calls: any[] = [];
function mockFetch(sequence: Array<{ status?: number; json?: any; headers?: Record<string, string> }>) {
  let i = 0;
  (globalThis as any).fetch = vi.fn(async (url: string, init: any) => {
    calls.push({ url, init });
    const r = sequence[Math.min(i++, sequence.length - 1)];
    return {
      ok: (r.status ?? 200) < 400,
      status: r.status ?? 200,
      headers: { get: (k: string) => (r.headers ?? {})[k.toLowerCase()] ?? null },
      json: async () => r.json ?? {},
    };
  });
}
beforeEach(() => { calls = []; });

describe('ensureDatabase', () => {
  it('POSTs /databases with parent page + schema and returns the id', async () => {
    mockFetch([{ json: { id: 'db1' } }]);
    const id = await ensureDatabase('tok', 'page1');
    expect(id).toBe('db1');
    const c = calls[0];
    expect(c.url).toBe('https://api.notion.com/v1/databases');
    expect(c.init.method).toBe('POST');
    expect(c.init.headers.Authorization).toBe('Bearer tok');
    expect(c.init.headers['Notion-Version']).toBe(NOTION_VERSION);
    const body = JSON.parse(c.init.body);
    expect(body.parent).toEqual({ type: 'page_id', page_id: 'page1' });
    expect(body.properties.Title.title).toBeDefined();
  });
});

describe('createRow', () => {
  it('POSTs /pages with database parent, properties and children', async () => {
    mockFetch([{ json: { id: 'pg', url: 'https://notion.so/pg' } }]);
    const page = await createRow('tok', 'db1', { Title: { title: [] } }, [{ type: 'divider', divider: {} }]);
    expect(page.url).toBe('https://notion.so/pg');
    const body = JSON.parse(calls[0].init.body);
    expect(body.parent).toEqual({ type: 'database_id', database_id: 'db1' });
    expect(body.children.length).toBe(1);
  });
});

describe('appendBlocks', () => {
  it('PATCHes /blocks/{id}/children', async () => {
    mockFetch([{ json: {} }]);
    await appendBlocks('tok', 'pg', [{ type: 'divider', divider: {} }]);
    expect(calls[0].url).toBe('https://api.notion.com/v1/blocks/pg/children');
    expect(calls[0].init.method).toBe('PATCH');
  });
});

describe('429 retry', () => {
  it('retries after Retry-After then succeeds', async () => {
    mockFetch([{ status: 429, headers: { 'retry-after': '0' }, json: {} }, { json: { id: 'db1' } }]);
    const id = await ensureDatabase('tok', 'page1');
    expect(id).toBe('db1');
    expect(calls.length).toBe(2);
  });
});

describe('error', () => {
  it('throws NotionError with status on non-ok', async () => {
    mockFetch([{ status: 403, json: { message: 'restricted' } }]);
    await expect(ensureDatabase('tok', 'p')).rejects.toMatchObject({ status: 403 });
  });
});

/** Answers by method and path; anything else does not exist. */
function mockNotion(routes: Record<string, any>) {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
    const path = url.replace('https://api.notion.com/v1', '');
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ path, body });
    const route = routes[`${init.method} ${path}`];
    const json = typeof route === 'function' ? route(body) : route;
    return new Response(JSON.stringify(json ?? {}), { status: json ? json.status ?? 200 : 404 });
  }));
}
const text = (value: string) => [{ plain_text: value }];
const page = (id: string, title: string, parent: any = { type: 'workspace' }) => ({ id, parent, properties: { Name: { type: 'title', title: text(title) } } });
const archive = { id: 'd-b', title: text('Postkeep Archive'), parent: { type: 'page_id', page_id: 'sy-nc' } };
const found = (databases: any[], pages: any[]) => ({ 'POST /search': (body: any) => ({ results: body.filter.value === 'database' ? databases : pages }) });

describe('findNotionTargets', () => {
  it('offers the archive first, then the pages the user gave the connection', async () => {
    const old = { id: 'd-o', title: text('XStash Archive'), parent: { type: 'page_id', page_id: 'old' } }; // from before the new name
    mockNotion(found([archive, old, { id: 'x', title: text('Not Postkeep Archive') }], [
      page('sync', 'Sync'), page('inner', 'Inside Sync', { type: 'page_id', page_id: 'sy-nc' }),
      page('row', 'A saved post', { type: 'database_id', database_id: 'db' }), page('col', 'In a column', { type: 'block_id', block_id: 'b' }),
      page('given', 'Its parent is not shared', { type: 'page_id', page_id: 'hidden' }), { ...page('old', 'Deleted'), in_trash: true },
    ]));
    await expect(findNotionTargets('t')).resolves.toEqual({ targets: [
      { title: 'Postkeep Archive', databaseId: 'db', parentPageId: 'sync' },
      { title: 'XStash Archive', databaseId: 'do', parentPageId: 'old' },
      { title: 'Sync', parentPageId: 'sync' }, { title: 'Its parent is not shared', parentPageId: 'given' },
    ] });
  });
  it('finds nothing for a connection without any page', async () => {
    mockNotion(found([], []));
    await expect(findNotionTargets('t')).resolves.toEqual({ targets: [] });
  });
  it('takes a link to a database as well as one to a page', async () => {
    mockNotion({ 'GET /databases/db': archive, 'GET /pages/pg': page('pg', 'Notes') });
    await expect(findNotionTargets('t', 'db')).resolves.toEqual({ targets: [{ title: 'Postkeep Archive', databaseId: 'db', parentPageId: 'sync' }] });
    await expect(findNotionTargets('t', 'pg')).resolves.toEqual({ targets: [{ title: 'Notes', parentPageId: 'pg' }] });
    await expect(findNotionTargets('t', 'other')).resolves.toEqual({ error: 'parent-inaccessible' });
  });
  it('reports an invalid token', async () => {
    mockNotion({ 'POST /search': { status: 401 } });
    await expect(findNotionTargets('bad')).resolves.toEqual({ error: 'invalid-token' });
  });
});

describe('validateNotionConnection', () => {
  it('names the place, and accepts that the database was deleted while its page is still there', async () => {
    mockNotion({ 'GET /databases/db': archive, 'GET /pages/pg': page('pg', 'Notes') });
    await expect(validateNotionConnection('t', { databaseId: 'db', parentPageId: 'pg' })).resolves.toEqual({ ok: true, title: 'Postkeep Archive' });
    await expect(validateNotionConnection('t', { databaseId: 'gone', parentPageId: 'pg' })).resolves.toEqual({ ok: true, title: 'Notes' });
    await expect(validateNotionConnection('t', { databaseId: 'gone' })).resolves.toEqual({ error: 'parent-inaccessible' });
  });
  it('distinguishes an invalid token from an inaccessible page', async () => {
    mockNotion({ 'GET /databases/pg': { status: 401 } });
    await expect(validateNotionConnection('bad', { parentPageId: 'pg' })).resolves.toEqual({ error: 'invalid-token' });
    mockNotion({});
    await expect(validateNotionConnection('t', { parentPageId: 'pg' })).resolves.toEqual({ error: 'parent-inaccessible' });
  });
});

describe('runNotionExport', () => {
  const doc = (images = 0): Document => ({
    kind: 'tweet',
    meta: { id: '1', url: 'https://x.com/a/status/1', author: { name: 'A', handle: 'a' }, createdAt: '2026-01-01T00:00:00.000Z', stats: { likes: 5 } },
    blocks: [
      { type: 'paragraph', runs: [{ content: 'hello' }] },
      ...Array.from({ length: images }, (_, i) => ({ type: 'image' as const, media: { remoteUrl: `https://pbs.twimg.com/media/I${i}?format=jpg&name=orig` } })),
    ],
  });
  const schema = { Title: { type: 'title' }, Likes: { type: 'number' }, URL: { type: 'url' } };

  /** A tiny Notion: routes are matched as "METHOD /path-prefix". */
  function notion(routes: Record<string, (body: any, url: string) => { status?: number; json?: any }>, imageBytes = 10) {
    (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
      if (url.startsWith('https://pbs.twimg.com/')) {
        const size = url.includes('name=orig') ? imageBytes : 10;
        return new Response(new Uint8Array(size), { headers: { 'content-type': 'image/jpeg' } });
      }
      const path = url.replace('https://api.notion.com/v1', '');
      const method = init.method ?? 'GET';
      const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
      calls.push({ method, path, body });
      const key = Object.keys(routes).filter((k) => `${method} ${path}`.startsWith(k)).sort((a, b) => b.length - a.length)[0];
      const { status = 200, json = {} } = key ? routes[key](body, path) : { status: 404 };
      return new Response(JSON.stringify(json), { status });
    });
  }
  const happy = {
    'GET /databases/db': () => ({ json: { id: 'db', properties: schema } }),
    'POST /databases/db/query': () => ({ json: { results: [] } }),
    'GET /users/me': () => ({ json: { bot: { workspace_limits: { max_file_upload_size_in_bytes: 1000 } } } }),
    'POST /file_uploads': () => ({ json: { id: 'up' } }),
    'POST /pages': () => ({ json: { id: 'pg', url: 'https://www.notion.so/pg' } }),
  };
  const sent = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path);

  beforeEach(() => {
    for (const key of Object.keys(settings)) delete settings[key];
    Object.assign(settings, { notionToken: 't', notionParentPageId: 'parent', notionDbId: 'db' });
  });

  it('stores images inside Notion instead of linking to X', async () => {
    notion(happy);
    await expect(runNotionExport(doc(2))).resolves.toEqual({ ok: true, url: 'https://www.notion.so/pg', linked: 0 });
    const page = sent('POST', '/pages')[0].body;
    expect(page.children.slice(1).map((b: any) => b.image)).toEqual([
      { type: 'file_upload', file_upload: { id: 'up' } }, { type: 'file_upload', file_upload: { id: 'up' } },
    ]);
    expect(JSON.stringify(page)).not.toContain('_media');
    expect(Object.keys(page.properties)).toEqual(['Title', 'Likes', 'URL']); // columns the user removed are skipped
  });
  it('uses a smaller rendition when the original is over the workspace limit', async () => {
    notion(happy, 5000);
    await expect(runNotionExport(doc(1))).resolves.toMatchObject({ ok: true, linked: 0 });
  });
  it('links an image it cannot upload and says so', async () => {
    notion({ ...happy, 'POST /file_uploads': () => ({ status: 400 }) });
    await expect(runNotionExport(doc(1))).resolves.toMatchObject({ ok: true, linked: 1 });
    expect(sent('POST', '/pages')[0].body.children[1].image.type).toBe('external');
  });
  it('updates the numbers of a post that is already archived, unless a new copy is forced', async () => {
    notion({
      ...happy,
      'POST /databases/db/query': () => ({ json: { results: [{ id: 'old', url: 'https://www.notion.so/old' }] } }),
      'PATCH /pages/old': () => ({}),
    });
    await expect(runNotionExport(doc())).resolves.toEqual({ ok: true, url: 'https://www.notion.so/old', existing: true });
    expect(sent('PATCH', '/pages/old')[0].body).toEqual({ properties: { Likes: { number: 5 } } });
    expect(sent('POST', '/pages')).toHaveLength(0);
    await expect(runNotionExport(doc(), { force: true })).resolves.toMatchObject({ url: 'https://www.notion.so/pg' });
  });
  it('does not take a single post, or a shorter thread, for the whole thread', async () => {
    const thread: Document = { ...doc(), kind: 'thread', posts: 5 };
    const saved = (id: string, type: string, posts?: number) => ({ id, url: `https://www.notion.so/${id}`, properties: { Type: { select: { name: type } }, Posts: { number: posts ?? null } } });
    const run = (...results: any[]) => {
      notion({ ...happy, 'POST /databases/db/query': () => ({ json: { results } }), 'PATCH /pages/': () => ({}) });
      return runNotionExport(thread);
    };
    await expect(run(saved('one', 'tweet'))).resolves.toEqual({ ok: true, url: 'https://www.notion.so/one', existing: true, partial: true });
    await expect(run(saved('short', 'thread', 3))).resolves.toMatchObject({ partial: true });
    await expect(run(saved('one', 'tweet'), saved('full', 'thread', 5))).resolves.toEqual({ ok: true, url: 'https://www.notion.so/full', existing: true });
    await expect(run(saved('old', 'thread'))).resolves.toEqual({ ok: true, url: 'https://www.notion.so/old', existing: true }); // saved before posts were counted
  });
  it('uploads the best video quality that fits the workspace limit', async () => {
    notion(happy);
    const api = globalThis.fetch;
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
      if (!url.startsWith('https://video.twimg.com/')) return api(url, init);
      asked.push(url);
      return new Response(new Uint8Array(url.includes('high') ? 5000 : 500));
    }));
    const post = doc();
    post.blocks.push({ type: 'image', media: { remoteUrl: 'https://pbs.twimg.com/ext_tw_video_thumb/1/a.jpg', videoUrl: 'https://video.twimg.com/high.mp4', videoVariants: ['https://video.twimg.com/high.mp4', 'https://video.twimg.com/low.mp4', 'https://video.twimg.com/tiny.mp4'] } });
    await expect(runNotionExport(post)).resolves.toMatchObject({ ok: true, linked: 0 });
    expect(asked).toEqual(['https://video.twimg.com/high.mp4', 'https://video.twimg.com/low.mp4']);
    expect(sent('POST', '/pages')[0].body.children[1].video).toEqual({ type: 'file_upload', file_upload: { id: 'up' } });
  });
  it('creates no page once the export has been cancelled', async () => {
    const job = new AbortController();
    notion({ ...happy, 'POST /file_uploads': () => { job.abort(); return { json: { id: 'up' } }; } });
    await expect(runNotionExport(doc(8), { signal: job.signal })).resolves.toEqual({ error: 'cancelled' });
    expect(sent('POST', '/pages')).toHaveLength(0);
  });
  it('finds an archive that search does not list yet, instead of making a second one', async () => {
    delete settings.notionDbId;
    notion({
      ...happy, 'POST /search': () => ({ json: { results: [] } }),
      'GET /blocks/parent/children': () => ({ json: { results: [{ type: 'child_database', id: 'db', child_database: { title: 'Postkeep Archive' } }] } }),
    });
    await expect(runNotionExport(doc())).resolves.toMatchObject({ ok: true });
    expect(settings.notionDbId).toBe('db');
    expect(sent('POST', '/databases')).toHaveLength(0);
  });
  it('saves to a database without knowing the page it is on', async () => {
    delete settings.notionParentPageId;
    notion(happy);
    await expect(runNotionExport(doc())).resolves.toMatchObject({ ok: true });
    settings.notionDbId = 'gone';
    await expect(runNotionExport(doc())).resolves.toEqual({ error: 'parent-inaccessible' });
  });
  it('finds an existing archive before creating one, also one from before the new name, and creates only one for parallel exports', async () => {
    delete settings.notionDbId;
    notion({ ...happy, 'POST /search': () => ({ json: { results: [{ id: 'db', parent: { page_id: 'par-ent' }, title: [{ plain_text: 'XStash Archive' }], properties: schema }] } }) });
    await runNotionExport(doc());
    expect(settings.notionDbId).toBe('db');
    expect(sent('POST', '/databases')).toHaveLength(0);

    delete settings.notionDbId;
    calls = [];
    notion({ ...happy, 'POST /search': () => ({ json: { results: [] } }), 'POST /databases': () => ({ json: { id: 'db' } }) });
    await Promise.all([runNotionExport(doc()), runNotionExport(doc())]);
    expect(sent('POST', '/databases')).toHaveLength(1);
  });
  it('removes a half-written page when a later request fails', async () => {
    const long = doc();
    long.blocks = Array.from({ length: 150 }, () => ({ type: 'paragraph', runs: [{ content: 'x' }] }));
    notion({ ...happy, 'PATCH /blocks/pg/children': () => ({ status: 400, json: { message: 'bad' } }), 'PATCH /pages/pg': () => ({}) });
    await expect(runNotionExport(long)).resolves.toEqual({ error: 'bad (400)' });
    expect(sent('PATCH', '/pages/pg')[0].body).toEqual({ archived: true });
  });
  it('reports a revoked token in a way the page can explain', async () => {
    notion({ 'GET /databases/db': () => ({ status: 401 }) });
    await expect(runNotionExport(doc())).resolves.toEqual({ error: 'invalid-token' });
  });
});

describe('batchBlocks', () => {
  it('respects the array, nested-count and size limits and keeps order', () => {
    const paragraph = (n: number, text = 'x') => ({ type: 'paragraph', n, paragraph: { rich_text: [text] } });
    expect(batchBlocks(Array.from({ length: 250 }, (_, i) => paragraph(i))).map((b) => b.length)).toEqual([100, 100, 50]);
    const heavy = Array.from({ length: 5 }, (_, i) => paragraph(i, 'y'.repeat(150_000)));
    const batches = batchBlocks(heavy);
    expect(batches.map((b) => b.length)).toEqual([2, 2, 1]);
    expect(batches.flat().map((b) => b.n)).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('fitProperties', () => {
  it('follows a renamed title column and drops columns whose type changed', () => {
    expect(fitProperties(
      { Title: { title: [] }, Likes: { number: 1 } },
      { Name: { type: 'title' }, Likes: { type: 'rich_text' } },
    )).toEqual({ Name: { title: [] } });
  });
});
