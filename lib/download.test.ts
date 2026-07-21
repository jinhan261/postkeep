import { beforeEach, describe, expect, it, vi } from 'vitest';

const sendMessage = vi.hoisted(() => vi.fn());

vi.mock('wxt/browser', () => ({
  browser: { runtime: { sendMessage } },
}));

import { downloadViaBackground } from './download';

class FakeFileReader {
  result: string | ArrayBuffer | null = null;
  error: DOMException | null = null;
  onload: ((event: ProgressEvent<FileReader>) => void) | null = null;
  onerror: ((event: ProgressEvent<FileReader>) => void) | null = null;

  readAsDataURL(): void {
    this.result = 'data:text/plain;base64,eA==';
    this.onload?.({} as ProgressEvent<FileReader>);
  }
}

beforeEach(() => {
  sendMessage.mockReset();
  vi.stubGlobal('FileReader', FakeFileReader);
});

describe('downloadViaBackground', () => {
  it('uses the stable pre-brand protocol so an older service worker can reply', async () => {
    sendMessage.mockResolvedValue({ ok: true, id: 7 });
    await downloadViaBackground('post.md', new Blob(['x']));
    expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'x-md:download' }));
  });

  it('turns a missing service-worker reply into an explicit failure', async () => {
    sendMessage.mockResolvedValue(undefined);
    await expect(downloadViaBackground('post.md', new Blob(['x'])))
      .resolves.toEqual({ ok: false, error: 'no-response' });
  });
});
