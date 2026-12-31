import type { PageText } from '../i18n';
import type { Preview } from '../preview';
import { ALL_EXPORT_FORMATS, type ExportFormat } from '../settings';
import { choice, GEAR, iconFor, KEYS } from './parts';
import { Ribbon } from './ribbon';

interface MenuOptions {
  text: PageText;
  formats: ExportFormat[];
  /** Posts in the author's thread; the choice is offered only when there is more than one. */
  threadLength: number;
  /** What will be saved, or null when the post could not be read. */
  preview: (wholeThread: boolean) => Preview | null;
  /** The mouse button is still down on the anchor: letting go over a choice picks it. */
  held?: boolean;
  byKeyboard?: boolean;
  /** The ribbon stays out for whatever happens next. */
  onSelect: (format: ExportFormat, wholeThread: boolean, ribbon: Ribbon) => void;
  onSettings: () => void;
}

const CSS = `
  .menu { outline:none; }
  .head { display:flex; gap:4px; min-height:32px; padding-left:12px; }
  .summary { flex:1; align-self:center; min-width:0; margin:0; font-weight:500; word-break:keep-all; overflow-wrap:anywhere; }
  .thread { display:flex; align-items:center; gap:10px; margin:8px 0; padding:0 12px; cursor:pointer; }
  .thread span { flex:1; min-width:0; }
  .thread small { display:block; color:var(--ribbon-note); font-size:var(--size-note); line-height:1.45; }
  .choices { margin-top:4px; }
`;

/** The menu follows its button through small shifts, such as X loading more posts, up to this many pixels. */
const MAX_DRIFT = 80;

let closeCurrent: (() => void) | null = null;
export const closeMenu = (): void => closeCurrent?.();

const add = <K extends keyof HTMLElementTagNameMap>(parent: Element, tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] =>
  parent.appendChild(Object.assign(document.createElement(tag), props));

/** Pull the menu out from behind `anchor`, or put it back when it is already out there. */
export function toggleMenu(anchor: HTMLElement, { text, formats, threadLength, preview, held = false, byKeyboard = false, onSelect, onSettings }: MenuOptions): void {
  const wasOpen = anchor.getAttribute('aria-expanded') === 'true';
  closeMenu();
  if (wasOpen) return;

  const ribbon = new Ribbon(() => (anchor.isConnected ? anchor : null));
  const { host, slot } = ribbon;
  const menu = Object.assign(document.createElement('div'), { className: 'menu' });
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', text.menuLabel);
  add(menu, 'style', { textContent: CSS });

  const head = add(menu, 'div', { className: 'head' });
  const summary = add(head, 'p', { className: 'summary' });
  summary.setAttribute('role', 'status');
  const buttons: { format: ExportFormat; button: HTMLButtonElement }[] = [];
  const describe = (wholeThread: boolean) => {
    const found = preview(wholeThread);
    summary.textContent = found ? text.contents(found.contents) : text.unreadable;
    // Without the rest of the thread there may be no images left, and then no folder either.
    if (found) for (const { format, button } of buttons) {
      choice(button, text.formats(found.contents)[format], { icon: iconFor(format, found.contents), key: KEYS[format], note: text.formatNotes(found.contents)[format] });
    }
    return !!found;
  };
  const settings = add(head, 'button', { type: 'button', className: 'corner', innerHTML: GEAR, title: text.settings });
  settings.dataset.action = 'settings';
  settings.setAttribute('role', 'menuitem');
  settings.setAttribute('aria-label', text.settings);
  settings.addEventListener('click', () => { close(); onSettings(); });

  let thread: HTMLInputElement | null = null;
  if (threadLength > 1) {
    const label = add(menu, 'label', { className: 'thread' });
    const words = add(label, 'span', { textContent: text.thread });
    add(words, 'small', { textContent: text.threadHint(threadLength) });
    thread = add(label, 'input', { type: 'checkbox', className: 'switch', checked: true });
    thread.setAttribute('role', 'menuitemcheckbox');
    thread.addEventListener('change', () => void describe(thread!.checked));
  }
  const readable = !!preview(!!thread);
  ribbon.panel.classList.toggle('failed', !readable);

  const choices = add(menu, 'div', { className: 'choices' });
  choices.setAttribute('role', 'none');
  buttons.push(...ALL_EXPORT_FORMATS.filter((format) => readable && formats.includes(format)).map((format) => {
    const button = add(choices, 'button');
    button.setAttribute('role', 'menuitem');
    button.dataset.action = format;
    button.addEventListener('click', () => {
      if (!release()) return;
      menu.inert = true;
      onSelect(format, !!thread?.checked, ribbon);
    });
    return { format, button };
  }));
  describe(!!thread);

  if (!readable) { // nothing to save: offer what helps instead of formats that cannot work
    const reload = choice(add(choices, 'button'), text.reload);
    reload.setAttribute('role', 'menuitem');
    reload.addEventListener('click', () => location.reload());
  }

  /** Stop being the open menu. The ribbon itself stays where it is. */
  const release = (returnFocus = false): boolean => {
    if (closeCurrent !== closeThis) return false;
    closeCurrent = null;
    anchor.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('pointerup', onPointerUp, true);
    window.removeEventListener('scroll', follow, true);
    if (returnFocus) anchor.focus();
    return true;
  };
  const close = (returnFocus = false) => { if (release(returnFocus)) ribbon.retract(); };
  const closeThis = () => close();
  const onPointerDown = (event: Event) => {
    const path = event.composedPath();
    // The anchor's own click handler does the toggling.
    if (!path.includes(host) && !path.includes(anchor)) close();
  };
  // Press the button, move to a format, let go: one movement instead of two clicks.
  const onPointerUp = (event: Event) => {
    if (!held) return;
    held = false;
    const path = event.composedPath();
    if (path.includes(anchor)) return;
    const picked = buttons.find(({ button }) => path.includes(button));
    if (picked) picked.button.click();
    else if (!path.includes(host)) close();
  };
  const opened = anchor.getBoundingClientRect();
  // Any scroll on the page arrives here, also in unrelated panels; only the button's own movement matters.
  function follow(): void {
    const { left, top } = anchor.getBoundingClientRect();
    if (!anchor.isConnected || Math.max(Math.abs(left - opened.left), Math.abs(top - opened.top)) > MAX_DRIFT) close();
  }

  closeCurrent = closeThis;
  anchor.setAttribute('aria-expanded', 'true');
  ribbon.fill(menu);
  ribbon.pull();
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('pointerup', onPointerUp, true);
  window.addEventListener('scroll', follow, true);

  const focusable: HTMLElement[] = [...(thread ? [thread] : []), ...choices.querySelectorAll('button'), settings];
  slot.addEventListener('keydown', (event) => {
    if (closeCurrent !== closeThis) return;
    // X has single-key shortcuts; keys pressed in our menu must not reach them.
    event.stopPropagation();
    const index = focusable.indexOf(host.shadowRoot!.activeElement as HTMLElement);
    const next = (index + 1) % focusable.length;
    const previous = (Math.max(index, 0) - 1 + focusable.length) % focusable.length;
    const move: Record<string, number> = {
      ArrowRight: next, ArrowDown: next, ArrowLeft: previous, ArrowUp: previous,
      Home: 0,
      End: focusable.length - 1,
    };
    const lettered = event.metaKey || event.ctrlKey || event.altKey ? undefined : buttons.find(({ format }) => KEYS[format] === event.key.toUpperCase());
    if (event.key === 'Escape') { event.preventDefault(); close(true); }
    else if (event.key === 'Tab') close(true);
    else if (lettered) { event.preventDefault(); lettered.button.click(); }
    else if (event.key in move) { event.preventDefault(); focusable[move[event.key]].focus(); }
  });
  // The keyboard starts at the first format. After a mouse click only the menu itself takes the keys, or a ring would show.
  menu.tabIndex = -1;
  (byKeyboard ? focusable.find((el) => el !== thread)! : menu).focus({ preventScroll: true });
}
