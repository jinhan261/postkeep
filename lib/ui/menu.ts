import type { PageText } from '../i18n';
import type { Preview } from '../preview';
import { ALL_EXPORT_FORMATS, type ExportFormat } from '../settings';
import { fillTile, GEAR, leaf } from './parts';
import { createSurface, removeAfterTransition } from './theme';

export type MenuAction = ExportFormat | 'settings';
interface MenuOptions {
  text: PageText;
  formats: ExportFormat[];
  /** Posts in the author's thread; the choice is offered only when there is more than one. */
  threadLength: number;
  /** What will be saved, or null when the post could not be read. */
  preview: (wholeThread: boolean) => Preview | null;
  /** The address of the post's picture as X already shows it. */
  picture?: (preview: Preview) => string | undefined;
  onSelect: (action: MenuAction, wholeThread: boolean) => void;
}

const CSS = `
  .root { position:fixed; z-index:2147483647; width:300px; padding:14px; border-radius:var(--radius-panel); background:var(--bg); box-shadow:var(--shadow); opacity:0; scale:.97; transition:opacity var(--dur-quick) var(--ease-out),scale var(--dur-quick) var(--ease-out); }
  .root[data-open] { opacity:1; scale:1; transition-duration:var(--dur-open); }
  .root:not([data-open]) { pointer-events:none; }
  .head { display:flex; gap:14px; align-items:center; min-height:66px; }
  .about { flex:1; min-width:0; }
  p { margin:0; }
  .title { display:-webkit-box; overflow:hidden; font-weight:600; overflow-wrap:anywhere; -webkit-box-orient:vertical; -webkit-line-clamp:2; }
  .caption { position:relative; margin-top:3px; color:var(--muted); font-size:13px; line-height:18px; }
  .caption > * { display:block; transition:opacity var(--dur-quick); }
  .hint { position:absolute; inset:0 0 auto; overflow:hidden; opacity:0; white-space:nowrap; text-overflow:ellipsis; }
  .caption[data-hint] .hint { opacity:1; }
  .caption[data-hint] .summary { opacity:0; }
  .summary.error { color:var(--failed); }
  .settings { align-self:start; flex:none; display:grid; place-items:center; width:32px; height:32px; margin:-4px -6px 0 -8px; padding:0; border:0; border-radius:50%; background:none; color:var(--muted); transition:background-color var(--dur-quick),scale var(--dur-open) var(--ease-out); }
  .settings:active { scale:.95; background:var(--fill-press); transition-duration:var(--dur-press); }
  .settings:focus-visible { outline:2px solid var(--focus); outline-offset:-2px; }
  @media (hover:hover) and (pointer:fine) { .settings:hover:not(:active) { background:var(--fill); color:var(--ink); } }
  .settings svg { width:20px; height:20px; fill:none; stroke:currentColor; stroke-width:1.9; stroke-linecap:round; }
  .thread { display:flex; gap:12px; align-items:center; margin-top:14px; cursor:pointer; }
  .thread span { flex:1; min-width:0; }
  small { display:block; color:var(--muted); font-size:13px; line-height:18px; }
  .tiles { margin-top:14px; }
  @media (prefers-reduced-motion:reduce) { .root,.settings:active { scale:1; } }
`;

/** The menu follows its button through small shifts, such as X loading more posts, up to this many pixels. */
const MAX_DRIFT = 80;

let closeCurrent: (() => void) | null = null;
export const closeMenu = (): void => closeCurrent?.();
/** A menu that is still fading out. */
let leaving: HTMLElement | null = null;

const add = <K extends keyof HTMLElementTagNameMap>(parent: Element, tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] =>
  parent.appendChild(Object.assign(document.createElement(tag), props));

/** Open the save menu under `anchor`, or close it when it is already open there. */
export function toggleMenu(anchor: HTMLElement, { text, formats, threadLength, preview, picture, onSelect }: MenuOptions): void {
  const wasOpen = anchor.getAttribute('aria-expanded') === 'true';
  closeMenu();
  if (wasOpen) return;

  const { host, root, shadow } = createSurface('xstash-menu', CSS);
  root.setAttribute('role', 'menu');
  root.setAttribute('aria-label', text.menuLabel);

  // The page as it will be saved, and what it holds.
  const wholeThread = threadLength > 1;
  const first = preview(wholeThread);
  const head = add(root, 'div', { className: 'head' });
  const page = head.appendChild(leaf(first, (first && picture?.(first)) ?? undefined));
  const about = add(head, 'div', { className: 'about' });
  if (first) add(about, 'p', { className: 'title', textContent: first.title || first.text || `@${first.author.handle}` });
  const caption = add(about, 'p', { className: 'caption' });
  const summary = add(caption, 'span', { className: 'summary' });
  summary.setAttribute('role', 'status');
  const hint = add(caption, 'span', { className: 'hint' });
  hint.setAttribute('aria-hidden', 'true');
  const describe = (found: Preview | null, whole: boolean) => {
    summary.textContent = found ? text.contents(found.contents) : text.unreadable;
    summary.classList.toggle('error', !found);
    page.toggleAttribute('data-stack', whole);
  };
  describe(first, wholeThread);

  let threadInput: HTMLInputElement | null = null;
  const select = (action: MenuAction) => { close(); onSelect(action, !!threadInput?.checked); };

  const settings = add(head, 'button', { type: 'button', className: 'settings', innerHTML: GEAR, title: text.settings });
  settings.dataset.action = 'settings';
  settings.setAttribute('role', 'menuitem');
  settings.setAttribute('aria-label', text.settings);
  settings.addEventListener('click', () => select('settings'));

  if (wholeThread) {
    const label = add(root, 'label', { className: 'thread' });
    const words = add(label, 'span', { textContent: text.thread(threadLength) });
    add(words, 'small', { textContent: text.threadHint });
    threadInput = add(label, 'input', { type: 'checkbox', className: 'switch', checked: true });
    threadInput.setAttribute('role', 'menuitemcheckbox');
    threadInput.addEventListener('change', () => describe(preview(threadInput!.checked), threadInput!.checked));
  }

  const tiles = add(root, 'div', { className: 'tiles' });
  tiles.setAttribute('role', 'none');
  for (const to of ALL_EXPORT_FORMATS.filter((format) => formats.includes(format))) {
    const button = add(tiles, 'button');
    fillTile(button, to, text[to], text[`${to}Desc`]);
    button.setAttribute('role', 'menuitem');
    button.dataset.action = to;
    button.addEventListener('click', () => select(to));
    // While a destination is pointed at, the caption says what it gives.
    const explain = () => { hint.textContent = text[`${to}Desc`]; caption.toggleAttribute('data-hint', true); };
    const stop = () => caption.removeAttribute('data-hint');
    button.addEventListener('pointerenter', explain);
    button.addEventListener('pointerleave', stop);
    button.addEventListener('focus', () => { if (button.matches(':focus-visible')) explain(); });
    button.addEventListener('blur', stop);
  }

  const close = (returnFocus = false) => {
    if (closeCurrent !== closeThis) return;
    closeCurrent = null;
    root.removeAttribute('data-open');
    leaving = root;
    removeAfterTransition(root, () => { host.remove(); if (leaving === root) leaving = null; });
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
  // Reopened while the last one is still fading: carry on from where it is.
  if (leaving) {
    const { opacity, scale } = getComputedStyle(leaving);
    Object.assign(root.style, { opacity, scale });
    (leaving.getRootNode() as ShadowRoot).host.remove();
    leaving = null;
  }
  document.body.appendChild(host);

  const place = () => {
    const rect = anchor.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = root;
    // Like X's own menus, open towards the middle of the page from a button at the end of its row.
    const start = rect.left + width + 8 > window.innerWidth || rect.left > window.innerWidth / 2 ? rect.right - width : rect.left;
    const left = Math.min(Math.max(8, start), window.innerWidth - width - 8);
    const below = rect.bottom + 8;
    const top = below + height <= window.innerHeight ? below : rect.top - height - 8;
    root.style.left = `${Math.round(left)}px`;
    root.style.top = `${Math.round(Math.max(8, top))}px`;
    root.style.transformOrigin = `${Math.round(rect.left + rect.width / 2 - left)}px ${top === below ? 0 : height}px`;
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
  root.getBoundingClientRect(); // settle the closed state, so that opening is a transition
  root.setAttribute('data-open', '');
  Object.assign(root.style, { opacity: '', scale: '' });

  document.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('scroll', follow, true);
  window.addEventListener('resize', follow);

  const focusable = [...root.querySelectorAll<HTMLElement>('input, .tile'), settings];
  root.addEventListener('keydown', (event) => {
    // X has single-key shortcuts; keys pressed in our menu must not reach them.
    event.stopPropagation();
    const index = focusable.indexOf(shadow.activeElement as HTMLElement);
    const next = (index + 1) % focusable.length;
    const previous = (index - 1 + focusable.length) % focusable.length;
    const move: Record<string, number> = {
      ArrowRight: next, ArrowDown: next, ArrowLeft: previous, ArrowUp: previous,
      Home: 0,
      End: focusable.length - 1,
    };
    if (event.key === 'Escape') { event.preventDefault(); close(true); }
    else if (event.key === 'Tab') close(true);
    else if (event.key in move) { event.preventDefault(); focusable[move[event.key]].focus(); }
  });
  tiles.querySelector<HTMLElement>('.tile')?.focus({ preventScroll: true });
}
