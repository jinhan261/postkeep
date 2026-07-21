import { beforeEach, describe, expect, it, vi } from 'vitest';

const sendMessage = vi.hoisted(() => vi.fn());

vi.mock('wxt/browser', () => ({
  browser: { runtime: { sendMessage } },
}));

import { sendNotionExport, sendNotionValidation } from './messaging';
import type { Document } from '../model';

const doc: Document = {
  kind: 'tweet',
  meta: {
    id: '1', url: 'https://x.com/a/status/1',
    author: { name: 'A', handle: 'a' }, createdAt: '2026-01-01T00:00:00.000Z',
  },
  blocks: [{ type: 'paragraph', runs: [{ content: 'hello' }] }],
};

beforeEach(() => sendMessage.mockReset());

describe('sendNotionExport', () => {
  it('uses the stable pre-brand protocol so an older service worker can reply', async () => {
    sendMessage.mockResolvedValue({ ok: true, url: 'https://notion.so/page' });
    await expect(sendNotionExport(doc)).resolves.toMatchObject({ ok: true });
    expect(sendMessage).toHaveBeenCalledWith({ type: 'x-md:notion-export', doc });
  });

  it('reports a missing reply instead of treating it as success', async () => {
    sendMessage.mockResolvedValue(undefined);
    await expect(sendNotionExport(doc)).resolves.toEqual({ error: 'no-response' });
  });
});

describe('sendNotionValidation', () => {
  it('asks the background to verify a transient token and parent page', async () => {
    sendMessage.mockResolvedValue({ ok: true });
    await expect(sendNotionValidation('secret_test', 'page1')).resolves.toEqual({ ok: true });
    expect(sendMessage).toHaveBeenCalledWith({
      type: 'x-md:notion-validate', token: 'secret_test', parentPageId: 'page1',
    });
  });

  it('reports a missing background reply', async () => {
    sendMessage.mockResolvedValue(undefined);
    await expect(sendNotionValidation('secret_test', 'page1')).resolves.toEqual({ error: 'no-response' });
  });
});
