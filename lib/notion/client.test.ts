import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ensureDatabase, createRow, appendBlocks, validateNotionConnection, NOTION_VERSION } from './client';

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

describe('validateNotionConnection', () => {
  it('verifies that the token can read the configured parent page', async () => {
    mockFetch([{ json: { id: 'page1' } }]);
    await expect(validateNotionConnection('tok', 'page1')).resolves.toEqual({ ok: true });
    expect(calls[0].url).toBe('https://api.notion.com/v1/pages/page1');
    expect(calls[0].init.method).toBe('GET');
  });

  it('distinguishes an invalid token from an inaccessible parent page', async () => {
    mockFetch([{ status: 401, json: { message: 'unauthorized' } }]);
    await expect(validateNotionConnection('bad', 'page1')).resolves.toEqual({ error: 'invalid-token' });

    calls = [];
    mockFetch([{ status: 404, json: { message: 'not found' } }]);
    await expect(validateNotionConnection('tok', 'missing')).resolves.toEqual({ error: 'parent-inaccessible' });
  });
});
