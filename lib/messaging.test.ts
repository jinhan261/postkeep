import { beforeEach, describe, expect, it, vi } from 'vitest';

const sendMessage = vi.hoisted(() => vi.fn());

vi.mock('wxt/browser', () => ({
  browser: { runtime: { sendMessage } },
}));

import { fetchImageViaBackground } from './messaging';

beforeEach(() => sendMessage.mockReset());

describe('fetchImageViaBackground', () => {
  it('uses the stable pre-brand protocol so an older service worker can reply', async () => {
    sendMessage.mockResolvedValue({ ok: true, base64: 'aW1n', mime: 'image/png' });
    await expect(fetchImageViaBackground('https://pbs.twimg.com/media/x'))
      .resolves.toEqual({ base64: 'aW1n', mime: 'image/png' });
    expect(sendMessage).toHaveBeenCalledWith({
      type: 'x-md:fetch-image',
      url: 'https://pbs.twimg.com/media/x',
    });
  });
});
