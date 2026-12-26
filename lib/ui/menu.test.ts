// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pageText } from '../i18n';
import { closeMenu, toggleMenu } from './menu';

const root = () => document.querySelector('.xstash-menu')?.shadowRoot ?? null;
const open = (over: Partial<Parameters<typeof toggleMenu>[1]> = {}) => {
  const anchor = document.querySelector('button') as HTMLElement;
  const onSelect = vi.fn();
  toggleMenu(anchor, { text: pageText('en'), formats: ['markdown'], threadLength: 1, onSelect, ...over });
  return { anchor, onSelect };
};

describe('save menu', () => {
  beforeEach(() => { closeMenu(); document.body.innerHTML = '<button aria-expanded="false"></button>'; });

  it('always offers copy, plus the enabled formats, in the chosen language', () => {
    open({ formats: ['markdown', 'notion'] });
    expect([...root()!.querySelectorAll('b')].map((b) => b.textContent)).toEqual(['Copy Markdown', 'Markdown', 'Notion']);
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
    root()!.querySelector<HTMLButtonElement>('[data-action="copy"]')!.click();
    expect(onSelect).toHaveBeenCalledWith('copy', true);
  });
});
