// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pageText } from '../i18n';
import type { Preview } from '../preview';
import { closeMenu, toggleMenu } from './menu';

const root = () => document.querySelector('.xstash-menu')?.shadowRoot ?? null;
const open = (over: Partial<Parameters<typeof toggleMenu>[1]> = {}) => {
  const anchor = document.querySelector('button') as HTMLElement;
  const onSelect = vi.fn();
  toggleMenu(anchor, { text: pageText('en'), formats: ['markdown'], threadLength: 1, preview: () => post(3), onSelect, ...over });
  return { anchor, onSelect };
};
const post = (images: number, over: Partial<Preview> = {}): Preview => (
  { author: { name: 'A', handle: 'a' }, title: '', text: 'Hello', contents: { images, videos: 0, posts: 0 }, ...over });

describe('save menu', () => {
  beforeEach(() => { closeMenu(); document.body.innerHTML = '<button aria-expanded="false"></button>'; });

  it('offers the enabled formats, in the chosen language', () => {
    open({ formats: ['markdown', 'notion'] });
    expect([...root()!.querySelectorAll('b')].map((b) => b.textContent)).toEqual(['Markdown', 'Notion']);
    expect(root()!.querySelector('[data-action="settings"]')!.getAttribute('aria-label')).toBe('Settings');
    expect(root()!.querySelector('.root')!.textContent).not.toMatch(/\p{Script=Han}/u);
  });
  it('closes when the button is pressed again', () => {
    const { anchor } = open();
    expect(anchor.getAttribute('aria-expanded')).toBe('true');
    open();
    expect(root()).toBeNull();
    expect(anchor.getAttribute('aria-expanded')).toBe('false');
  });
  it('ignores scrolling elsewhere, follows small shifts, and closes once the button has moved away', () => {
    const { anchor } = open();
    let top = 0;
    anchor.getBoundingClientRect = () => ({ left: 0, top, bottom: top + 30, right: 30, width: 30, height: 30 }) as DOMRect;
    window.dispatchEvent(new Event('scroll'));
    expect(root()).not.toBeNull();
    top = 40;
    window.dispatchEvent(new Event('scroll'));
    expect(root()!.querySelector<HTMLElement>('.root')!.style.top).toBe('78px');
    top = 200;
    window.dispatchEvent(new Event('scroll'));
    expect(root()).toBeNull();
  });
  it('closes when X removes the button, and on Escape', () => {
    const { anchor } = open();
    anchor.remove();
    window.dispatchEvent(new Event('scroll'));
    expect(root()).toBeNull();
    document.body.append(anchor);
    open();
    root()!.querySelector('.root')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(root()).toBeNull();
  });
  it('offers the thread choice only when there is a thread, and passes it on', () => {
    open();
    expect(root()!.querySelector('input')).toBeNull();
    closeMenu();
    const { onSelect } = open({ threadLength: 3 });
    expect(root()!.querySelector('.thread')!.textContent).toContain('3 posts');
    root()!.querySelector<HTMLButtonElement>('[data-action="markdown"]')!.click();
    expect(onSelect).toHaveBeenCalledWith('markdown', true);
  });
  it('says what will be saved, and updates it when the thread choice changes', () => {
    open({ threadLength: 2, preview: (whole) => post(whole ? 5 : 1) });
    const line = () => root()!.querySelector('.summary')!;
    expect(line().textContent).toBe('Text, 5 images');
    expect(root()!.querySelector('.leaf')!.hasAttribute('data-stack')).toBe(true);
    const box = root()!.querySelector('input')!;
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    expect(line().textContent).toBe('Text, 1 image');
    expect(root()!.querySelector('.leaf')!.hasAttribute('data-stack')).toBe(false);
  });
  it('warns when the post could not be read', () => {
    open({ preview: () => null });
    expect(root()!.querySelector('.summary.error')!.textContent).toBe('Nothing could be read. Reload the page.');
  });
  it('shows the page itself, with a picture only when X already shows it', () => {
    open({ preview: () => post(1, { title: '<b>Title</b>' }), picture: () => undefined });
    expect(root()!.querySelector('.print')!.textContent).toBe('<b>Title</b>\nHello');
    expect(root()!.querySelector('.print img')).toBeNull();
    closeMenu();
    open({ preview: () => post(1, { text: '' }), picture: () => 'https://pbs.twimg.com/media/A?name=small' });
    expect(root()!.querySelector('.title')!.textContent).toBe('@a');
    expect(root()!.querySelector<HTMLImageElement>('.print img')!.src).toContain('/media/A');
  });
  it('explains a destination while it is pointed at', () => {
    open();
    const tile = root()!.querySelector('[data-action="markdown"]')!;
    tile.dispatchEvent(new Event('pointerenter'));
    expect(root()!.querySelector('[data-hint] .hint')!.textContent).toBe('File with images, videos');
    tile.dispatchEvent(new Event('pointerleave'));
    expect(root()!.querySelector('[data-hint]')).toBeNull();
  });
});
