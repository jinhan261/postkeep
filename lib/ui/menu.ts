import type { PageText } from '../i18n';
import type { ExportFormat } from '../settings';
import { createSurface } from './theme';

export type MenuAction = 'copy' | ExportFormat | 'settings';
interface MenuOptions {
  text: PageText;
  formats: ExportFormat[];
  /** Posts in the author's thread; the choice is offered only when there is more than one. */
  threadLength: number;
  onSelect: (action: MenuAction, wholeThread: boolean) => void;
}

const ICONS: Record<Exclude<MenuAction, 'settings'>, string> = {
  copy: '<path d="M9 9h10v11H9zM15 9V4H5v11h4"/>',
  markdown: '<path d="M4 6h16v12H4zM7 15v-5l2.5 2.5L12 10v5m3-2 2 2 2-2"/>',
  pdf: '<path d="M7 3h7l4 4v14H7zM14 3v5h5M9.5 16.5v-4h1.2a1.2 1.2 0 0 1 0 2.4H9.5m4.2 1.6v-4h1a2 2 0 0 1 0 4z"/>',
  notion: '<path d="M5 4.5 16.5 3 20 5.5v13L7 21l-3-2.5zM7 8h3l5 8V8h2M9 8v9"/>',
};

const CSS = `
  .root { position:fixed; z-index:2147483647; width:268px; padding:6px; border:1px solid var(--line); border-radius:16px; background:var(--bg); box-shadow:var(--shadow); }
  .item { display:grid; grid-template-columns:32px 1fr; gap:10px; align-items:center; width:100%; min-height:48px; padding:6px 8px; border:0; border-radius:10px; background:none; text-align:left; }
  .item:hover, .item:focus-visible { background:var(--hover); }
  .glyph { display:grid; width:32px; height:32px; place-items:center; border-radius:9px; background:var(--tint); color:var(--accent); }
  svg { width:18px; height:18px; fill:none; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
  b { display:block; font-size:14px; font-weight:600; line-height:1.25; }
  small { display:block; margin-top:1px; color:var(--muted); font-size:12px; font-weight:400; line-height:1.3; }
  .thread { display:grid; grid-template-columns:18px 1fr; gap:9px; align-items:start; margin-bottom:4px; padding:9px 10px; border-bottom:1px solid var(--line); border-radius:10px 10px 0 0; cursor:pointer; }
  .thread input { width:16px; height:16px; margin:1px 0 0; accent-color:var(--accent); }
  .thread span { font-size:13px; font-weight:600; }
  .settings { width:100%; min-height:34px; margin-top:4px; padding:0 10px; border:0; border-top:1px solid var(--line); border-radius:0 0 10px 10px; background:none; color:var(--muted); font-size:12px; text-align:left; }
  .settings:hover, .settings:focus-visible { background:var(--hover); color:var(--ink); }
`;

/** The menu follows its button through small shifts, such as X loading more posts, up to this many pixels. */
const MAX_DRIFT = 80;

let closeCurrent: (() => void) | null = null;
export const closeMenu = (): void => closeCurrent?.();

/** Open the save menu under `anchor`, or close it when it is already open there. */
export function toggleMenu(anchor: HTMLElement, { text, formats, threadLength, onSelect }: MenuOptions): void {
  const wasOpen = anchor.getAttribute('aria-expanded') === 'true';
  closeMenu();
  if (wasOpen) return;

  const { host, root, shadow } = createSurface('xstash-menu', CSS);
  root.setAttribute('role', 'menu');
  root.setAttribute('aria-label', text.menuLabel);

  let threadInput: HTMLInputElement | null = null;
  if (threadLength > 1) {
    const label = document.createElement('label');
    label.className = 'thread';
    threadInput = Object.assign(document.createElement('input'), { type: 'checkbox', checked: true });
    threadInput.setAttribute('role', 'menuitemcheckbox');
    const copy = document.createElement('span');
    copy.textContent = text.thread(threadLength);
    copy.appendChild(Object.assign(document.createElement('small'), { textContent: text.threadHint }));
    label.append(threadInput, copy);
    root.appendChild(label);
  }

  const select = (action: MenuAction) => () => {
    close();
    onSelect(action, !!threadInput?.checked);
  };
  const items: Exclude<MenuAction, 'settings'>[] = ['copy', ...(['markdown', 'pdf', 'notion'] as const).filter((f) => formats.includes(f))];
  for (const action of items) {
    const button = Object.assign(document.createElement('button'), { type: 'button', className: 'item' });
    button.setAttribute('role', 'menuitem');
    button.dataset.action = action;
    button.innerHTML = `<span class="glyph"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[action]}</svg></span><span><b></b><small></small></span>`;
    button.querySelector('b')!.textContent = text[action];
    button.querySelector('small')!.textContent = text[`${action}Desc`];
    button.addEventListener('click', select(action));
    root.appendChild(button);
  }
  const settings = Object.assign(document.createElement('button'), { type: 'button', className: 'settings', textContent: text.settings });
  settings.setAttribute('role', 'menuitem');
  settings.addEventListener('click', select('settings'));
  root.appendChild(settings);

  const close = (returnFocus = false) => {
    if (closeCurrent !== closeThis) return;
    closeCurrent = null;
    host.remove();
    anchor.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('scroll', follow, true);
    window.removeEventListener('resize', follow);
    if (returnFocus) anchor.focus();
  };
  const closeThis = () => close();
  const onPointerDown = (event: Event) => {
    const path = event.composedPath();
    // The anchor's own click handler does the toggling.
    if (!path.includes(host) && !path.includes(anchor)) close();
  };

  closeCurrent = closeThis;
  anchor.setAttribute('aria-expanded', 'true');
  document.body.appendChild(host);

  const place = () => {
    const rect = anchor.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = root;
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
    const below = rect.bottom + 8;
    const top = below + height <= window.innerHeight ? below : rect.top - height - 8;
    root.style.left = `${Math.round(left)}px`;
    root.style.top = `${Math.round(Math.max(8, top))}px`;
  };
  const opened = anchor.getBoundingClientRect();
  // Any scroll on the page arrives here, also in unrelated panels; only the button's own movement matters.
  function follow(): void {
    const { left, top } = anchor.getBoundingClientRect();
    const drift = Math.max(Math.abs(left - opened.left), Math.abs(top - opened.top));
    if (!anchor.isConnected || drift > MAX_DRIFT) close();
    else place();
  }
  place();

  document.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('scroll', follow, true);
  window.addEventListener('resize', follow);

  const focusable = [...root.querySelectorAll<HTMLElement>('input, button')];
  root.addEventListener('keydown', (event) => {
    // X has single-key shortcuts; keys pressed in our menu must not reach them.
    event.stopPropagation();
    const index = focusable.indexOf(shadow.activeElement as HTMLElement);
    const move: Record<string, number> = {
      ArrowDown: (index + 1) % focusable.length,
      ArrowUp: (index - 1 + focusable.length) % focusable.length,
      Home: 0,
      End: focusable.length - 1,
    };
    if (event.key === 'Escape') { event.preventDefault(); close(true); }
    else if (event.key === 'Tab') close(true);
    else if (event.key in move) { event.preventDefault(); focusable[move[event.key]].focus(); }
  });
  root.querySelector<HTMLElement>('.item')?.focus({ preventScroll: true });
}
