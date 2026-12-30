import type { PageText } from '../i18n';
import type { Preview } from '../preview';
import { leaf, ribbon } from './parts';
import { createSurface, isDarkPage, removeAfterTransition } from './theme';

/** `keepOpen`: the message stays, because the action changes it rather than ending it. */
export interface ToastAction { label: string; run: () => void; keepOpen?: boolean }
export interface ToastContent {
  kind: 'progress' | 'success' | 'warning' | 'error';
  message: string;
  /** How much is done, from 0 to 1. Leave it out while that is not known. */
  part?: number;
  /** While work is in progress, leaving this out keeps the buttons that are already there. */
  actions?: ToastAction[];
}

const CSS = `
  .root { position:fixed; z-index:2147483647; left:50%; bottom:24px; transform:translateX(-50%); display:grid; gap:12px; width:min(380px,calc(100vw - 32px)); }
  .toast { display:flex; align-items:center; gap:14px; padding:12px; border-radius:var(--radius-panel); background:var(--bg); box-shadow:var(--shadow); transition:opacity var(--dur-leave) var(--ease-out),translate var(--dur-leave) var(--ease-out); }
  .toast:not([data-open]) { opacity:0; translate:0 calc(100% + 24px); pointer-events:none; }
  .toast[data-open] { transition-duration:var(--dur-arrive); }
  .leaf { --scale:.2; margin-left:2px; }
  .leaf .ribbon { position:absolute; top:-5px; right:3px; }
  .ribbon .track { opacity:0; transition:opacity var(--dur-quick); }
  .progress .ribbon .track { opacity:1; }
  .progress .ribbon:not([data-known]) .kept { animation:slip 1.4s linear .3s infinite both; }
  .success .glyph,.warning .glyph,.error .glyph { transform-origin:9px 13px; animation:pop var(--dur-arrive) var(--ease-pop) var(--dur-quick) both; }
  .warning { --ribbon-color:var(--partial); } .error { --ribbon-color:var(--failed); }
  .words { flex:1; display:flex; flex-wrap:wrap; gap:8px 12px; align-items:center; min-width:0; }
  .message { flex:1 1 150px; min-width:0; overflow-wrap:anywhere; font-variant-numeric:tabular-nums; }
  .fresh { animation:appear var(--dur-quick) both; }
  .actions { display:flex; flex-wrap:wrap; gap:8px; }
  button { flex:none; border:0; transition:background-color var(--dur-quick),scale var(--dur-open) var(--ease-out); }
  .actions button { height:32px; padding:0 14px; border-radius:16px; background:var(--fill); font-size:13px; font-weight:600; white-space:nowrap; }
  .close { align-self:start; display:grid; place-items:center; width:28px; height:28px; margin:-2px -2px 0 -8px; padding:0; border-radius:50%; background:none; color:var(--muted); }
  .close svg { width:16px; height:16px; fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; }
  button:active { scale:.97; background:var(--fill-press); transition-duration:var(--dur-press); }
  button:focus-visible { outline:2px solid var(--focus); outline-offset:2px; }
  @media (hover:hover) and (pointer:fine) { button:hover:not(:active) { background:var(--fill-hover); } }
  @keyframes slip { from { clip-path:inset(0 0 100% 0); } 50% { clip-path:inset(0); } to { clip-path:inset(100% 0 0 0); } }
  @keyframes pop { from { opacity:0; scale:.6; } }
  @keyframes appear { from { opacity:0; } }
  @media (prefers-reduced-motion:reduce) { .toast:not([data-open]) { translate:0; } button:active { scale:1; } .glyph { animation-name:appear !important; } .progress .ribbon:not([data-known]) .kept { animation-duration:4s; } }
`;
const VISIBLE_MS = { progress: Infinity, success: 5000, warning: 12_000, error: 12_000 };
const GLYPH = { progress: undefined, success: 'check', warning: 'alert', error: 'alert' } as const;

let surface: ReturnType<typeof createSurface> | null = null;

function container(): HTMLElement {
  if (!surface?.host.isConnected) {
    surface = createSurface('xstash-toasts', CSS);
    document.body.appendChild(surface.host);
  }
  surface.root.classList.toggle('dark', isDarkPage());
  return surface.root;
}

/**
 * One message per job. It stays through the work, then turns into the result in place. It shows the
 * page being saved, with a bookmark that comes down as far as the work has got.
 */
export class Toast {
  private readonly element = document.createElement('div');
  private readonly page: HTMLElement;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private kind: ToastContent['kind'] | undefined;

  constructor(private readonly text: Pick<PageText, 'close' | 'hide'>, content: ToastContent, preview: { of: Preview; picture?: string } | null = null) {
    this.page = leaf(preview?.of ?? null, preview?.picture);
    this.element.addEventListener('mouseenter', () => clearTimeout(this.timer));
    this.element.addEventListener('mouseleave', () => this.schedule());
    this.update(content);
  }

  update({ kind, message, part, actions }: ToastContent): void {
    // Progress ticks change only the text and the bookmark, so a screen reader is not interrupted each time.
    const current = this.element.querySelector('.message');
    if (kind === 'progress' && this.kind === 'progress' && !actions && current) {
      current.textContent = message;
      this.mark(part);
      return;
    }
    const first = this.kind === undefined;
    this.kind = kind;
    this.element.className = `toast ${kind}`;
    this.element.setAttribute('role', kind === 'error' ? 'alert' : 'status');

    const words = Object.assign(document.createElement('div'), { className: first ? 'words' : 'words fresh' });
    words.append(Object.assign(document.createElement('span'), { className: 'message', textContent: message }));
    if (actions?.length) {
      const row = Object.assign(document.createElement('div'), { className: 'actions' });
      row.append(...actions.map(({ label, run, keepOpen }) => {
        const button = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
        button.addEventListener('click', () => { if (!keepOpen) this.close(); run(); });
        return button;
      }));
      words.append(row);
    }
    const close = Object.assign(document.createElement('button'), {
      type: 'button', className: 'close', innerHTML: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8"/></svg>',
    });
    close.title = kind === 'progress' ? this.text.hide : this.text.close;
    close.setAttribute('aria-label', close.title);
    close.addEventListener('click', () => this.close());

    this.element.replaceChildren(this.page, words, close);
    this.mark(kind === 'progress' ? part : 1);
    this.show(); // also when it was closed while working: show the result
    this.schedule();
  }

  close(): void {
    clearTimeout(this.timer);
    this.element.removeAttribute('data-open');
    removeAfterTransition(this.element, () => { if (!this.element.hasAttribute('data-open')) this.element.remove(); });
  }

  private show(): void {
    if (this.element.hasAttribute('data-open')) return;
    if (!this.element.isConnected) container().appendChild(this.element);
    this.element.getBoundingClientRect(); // settle the closed state, so that arriving is a transition
    this.element.setAttribute('data-open', '');
  }

  /** Bring the bookmark down to `part`, and seal it once there is a result. */
  private mark(part: number | undefined): void {
    const glyph = GLYPH[this.kind ?? 'progress'];
    let mark = this.page.querySelector<HTMLElement>('.ribbon');
    if (!mark || glyph) {
      const next = ribbon(glyph);
      if (mark) mark.replaceWith(next);
      else this.page.appendChild(next);
      mark = next;
    }
    mark.toggleAttribute('data-known', part !== undefined);
    mark.style.setProperty('--part', String(part ?? 1));
  }

  private schedule(): void {
    clearTimeout(this.timer);
    const visible = VISIBLE_MS[this.kind ?? 'progress'];
    if (Number.isFinite(visible)) this.timer = setTimeout(() => this.close(), visible);
  }
}
