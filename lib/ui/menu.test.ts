// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pageText } from '../i18n';
import type { Preview } from '../preview';
import { closeMenu, toggleMenu } from './menu';

const root = () => document.querySelector('.xstash-ribbon')?.shadowRoot ?? null;
const choiceOf = (action: string) => root()!.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!;
const press = (key: string, over: KeyboardEventInit = {}) => root()!.querySelector('.menu')!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true, ...over }));
const open = (over: Partial<Parameters<typeof toggleMenu>[1]> = {}) => {
  const anchor = document.querySelector('button') as HTMLElement;
  const onSelect = vi.fn();
  const onSettings = vi.fn();
  toggleMenu(anchor, { text: pageText('en'), formats: ['markdown'], threadLength: 1, preview: () => post(3), onSelect, onSettings, ...over });
  return { anchor, onSelect, onSettings };
};
const post = (images: number, over: Partial<Preview> = {}): Preview => (
  { author: { name: 'A', handle: 'a' }, title: '', text: 'Hello', contents: { images, videos: 0, posts: 0 }, ...over });

describe('save menu', () => {
  beforeEach(() => { closeMenu(); document.body.innerHTML = '<button aria-expanded="false"></button>'; });

  it('offers the enabled formats, in the chosen language', () => {
    open({ formats: ['markdown', 'notion'] });
    expect([...root()!.querySelectorAll('.choice b')].map((b) => b.textContent)).toEqual(['Folder', 'Notion']);
    expect(root()!.querySelector('[data-action="settings"]')!.getAttribute('aria-label')).toBe('Settings');
    expect(root()!.querySelector('.slot')!.textContent).not.toMatch(/\p{Script=Han}/u);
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
    expect(root()!.querySelector<HTMLElement>('.slot')!.style.top).toBe('73px');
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
    root()!.querySelector('.menu')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(root()).toBeNull();
  });
  it('offers the thread choice only when there is a thread, and passes it on', () => {
    open();
    expect(root()!.querySelector('input')).toBeNull();
    closeMenu();
    const { onSelect } = open({ threadLength: 3 });
    expect(root()!.querySelector('.thread')!.textContent).toContain('3 posts');
    root()!.querySelector<HTMLButtonElement>('[data-action="markdown"]')!.click();
    expect(onSelect).toHaveBeenCalledWith('markdown', true, expect.anything());
    expect(root()).not.toBeNull(); // the bookmark stays out for the progress
  });
  it('says what will be saved, and updates it when the thread choice changes', () => {
    open({ threadLength: 2, preview: (whole) => post(whole ? 5 : 1) });
    const line = () => root()!.querySelector('.summary')!.textContent!.replaceAll('\u00a0', ' ');
    expect(line()).toBe('Text, 5 images');
    const box = root()!.querySelector('input')!;
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    expect(line()).toBe('Text, 1 image');
  });
  it('says what each format gives, for this post and this choice of posts', () => {
    const contents = (over: object) => ({ images: 0, videos: 0, posts: 0, ...over });
    open({ formats: ['markdown', 'pdf'], threadLength: 2, preview: (whole) => post(0, { contents: contents(whole ? { videos: 1 } : {}) }) });
    const words = () => [...root()!.querySelectorAll('.choice span')].map((el) => [...el.children].map((e) => e.textContent).join(': '));
    expect(words()).toEqual(['Folder: Markdown text and video', 'PDF: Videos become a cover and link']);
    const box = root()!.querySelector('input')!;
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    expect(words()).toEqual(['Markdown file: Text only', 'PDF: Laid out for printing']);
  });
  it('offers a reload instead of formats when the post could not be read', () => {
    open({ preview: () => null, formats: ['markdown', 'pdf'] });
    expect(root()!.querySelector('.ribbon')!.classList.contains('failed')).toBe(true);
    expect(root()!.querySelector('.summary')!.textContent).toBe('Nothing could be read here');
    expect([...root()!.querySelectorAll('.choice')].map((b) => b.textContent)).toEqual(['Reload page']);
  });
  it('takes the letter of a format, but leaves browser shortcuts alone', () => {
    const { onSelect } = open({ formats: ['markdown', 'pdf'] });
    press('p', { metaKey: true });
    press('n'); // Notion is not on
    expect(onSelect).not.toHaveBeenCalled();
    press('p');
    press('f'); // one choice is enough
    expect(onSelect.mock.calls.map(([format]) => format)).toEqual(['pdf']);
  });
  it('takes the format under the pointer when a press on the button ends there', () => {
    const { onSelect } = open({ held: true });
    choiceOf('markdown').dispatchEvent(new Event('pointerup', { bubbles: true, composed: true }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
  it('stays open after a plain click, and closes when a press ends somewhere else', () => {
    const { anchor, onSelect } = open({ held: true });
    anchor.dispatchEvent(new Event('pointerup', { bubbles: true, composed: true }));
    expect(root()).not.toBeNull();
    closeMenu();
    open({ held: true });
    document.body.dispatchEvent(new Event('pointerup', { bubbles: true, composed: true }));
    expect(root()).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
  });
  it('starts the keyboard at the first format, and shows no focus ring after a mouse click', () => {
    open({ byKeyboard: true, threadLength: 2 });
    expect(root()!.activeElement).toBe(choiceOf('markdown'));
    closeMenu();
    open();
    expect(root()!.activeElement).toBe(root()!.querySelector('.menu'));
    press('ArrowDown');
    expect(root()!.activeElement).toBe(choiceOf('markdown'));
  });
  it('puts itself away before the settings open', () => {
    const { onSettings } = open();
    choiceOf('settings').click();
    expect(root()).toBeNull();
    expect(onSettings).toHaveBeenCalledTimes(1);
  });
});
