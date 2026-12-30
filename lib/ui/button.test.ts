// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../settings', () => ({ getPagePreferences: async () => ({ lang: 'en', formats: ['markdown'] }) }));
vi.mock('../export', () => ({ openSettings: vi.fn(), runExport: vi.fn() }));
const { mountExportButtons, pagePost } = await import('./button');

const post = (handle: string, id: string, inner = '') => `<article><span dir="ltr">@${handle}</span>${inner}<a href="/${handle}/status/${id}">Dec 25</a>
  <div role="group"><div data-engagement-action="reply"><button></button></div><div class="end"><button data-engagement-action="bookmark"></button><button data-engagement-action="share"></button></div></div></article>`;
const quote = `<div data-slot="embedded-tweet-frame"><a href="/bob/status/2"></a>${post('bob', '2')}</div>`;
const buttons = () => [...document.querySelectorAll('.xstash-export-btn')];
const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

describe('export buttons in the newer client', () => {
  let unmount = () => {};
  afterEach(() => { unmount(); document.body.innerHTML = ''; });

  it('sit right after Share, once per post, and not on quoted posts', async () => {
    window.history.pushState({}, '', '/amy/status/1');
    document.body.innerHTML = post('amy', '1', quote) + post('zoe', '3');
    unmount = mountExportButtons();
    await settle();
    document.body.append('x'); // a later change on the page must not add more
    await settle();
    expect(buttons()).toHaveLength(2);
    for (const button of buttons()) expect(button.previousElementSibling!.getAttribute('data-engagement-action')).toBe('share');
    expect(pagePost()).toMatchObject({ id: '1', article: document.querySelector('article') });
  });
  it('stay off timelines', async () => {
    window.history.pushState({}, '', '/home');
    document.body.innerHTML = post('amy', '1');
    unmount = mountExportButtons();
    await settle();
    expect(buttons()).toHaveLength(0);
  });
});
