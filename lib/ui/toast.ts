import type { PageText } from '../i18n';
import { createSurface, isDarkPage } from './theme';

/** `keepOpen`: the message stays, because the action changes it rather than ending it. */
export interface ToastAction { label: string; run: () => void; keepOpen?: boolean }
export interface ToastContent {
  kind: 'progress' | 'success' | 'warning' | 'error';
  message: string;
  /** While work is in progress, leaving this out keeps the buttons that are already there. */
  actions?: ToastAction[];
}

const CSS = `
  .root { position:fixed; z-index:2147483647; left:50%; bottom:24px; transform:translateX(-50%); display:grid; gap:8px; justify-items:center; width:max-content; max-width:min(520px,calc(100vw - 32px)); }
  .toast { display:flex; align-items:center; gap:10px; padding:10px 10px 10px 14px; border:1px solid var(--line); border-radius:12px; background:var(--bg); box-shadow:var(--shadow); font-size:14px; }
  .icon { flex:0 0 16px; width:16px; height:16px; display:grid; place-items:center; border-radius:50%; color:#fff; font-size:11px; font-weight:700; background:var(--accent); }
  .warning .icon { background:#b87514; } .error .icon { background:var(--danger); }
  .dark .icon { color:#16181c; }
  .progress .icon { border:2px solid var(--line); border-top-color:var(--accent); background:none; animation:spin .8s linear infinite; }
  .message { min-width:0; overflow-wrap:anywhere; font-variant-numeric:tabular-nums; }
  .toast button { flex:none; min-height:30px; padding:0 10px; border:0; border-radius:8px; background:var(--hover); font-weight:600; white-space:nowrap; }
  .toast button:hover { background:var(--line); }
  .toast .close { width:30px; padding:0; background:none; color:var(--muted); font-size:16px; }
  @keyframes spin { to { transform:rotate(1turn); } }
  @media (prefers-reduced-motion:reduce) { .progress .icon { animation-duration:3s; } }
`;
const VISIBLE_MS = { progress: Infinity, success: 5000, warning: 12_000, error: 12_000 };
const ICON = { progress: '', success: '✓', warning: '!', error: '!' };

let surface: ReturnType<typeof createSurface> | null = null;

function container(): HTMLElement {
  if (!surface?.host.isConnected) {
    surface = createSurface('xstash-toasts', CSS);
    document.body.appendChild(surface.host);
  }
  surface.root.classList.toggle('dark', isDarkPage());
  return surface.root;
}

/** One message per job. It stays through the work, then turns into the result in place. */
export class Toast {
  private readonly element = document.createElement('div');
  private timer: ReturnType<typeof setTimeout> | undefined;
  private kind: ToastContent['kind'] | undefined;

  constructor(private readonly text: Pick<PageText, 'close' | 'hide'>, content: ToastContent) {
    container().appendChild(this.element);
    this.element.addEventListener('mouseenter', () => clearTimeout(this.timer));
    this.element.addEventListener('mouseleave', () => this.schedule());
    this.update(content);
  }

  update({ kind, message, actions }: ToastContent): void {
    // Progress ticks change only the text, so a screen reader is not interrupted each time.
    const current = this.element.querySelector('.message');
    if (kind === 'progress' && this.kind === 'progress' && !actions && current) { current.textContent = message; return; }
    this.kind = kind;
    this.element.className = `toast ${kind}`;
    this.element.setAttribute('role', kind === 'error' ? 'alert' : 'status');

    const icon = Object.assign(document.createElement('span'), { className: 'icon', textContent: ICON[kind] });
    icon.setAttribute('aria-hidden', 'true');
    const body = Object.assign(document.createElement('span'), { className: 'message', textContent: message });
    const buttons = (actions ?? []).map(({ label, run, keepOpen }) => {
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
      button.addEventListener('click', () => { if (!keepOpen) this.close(); run(); });
      return button;
    });
    const close = Object.assign(document.createElement('button'), { type: 'button', className: 'close', textContent: '×' });
    close.title = kind === 'progress' ? this.text.hide : this.text.close;
    close.setAttribute('aria-label', close.title);
    close.addEventListener('click', () => this.close());
    this.element.replaceChildren(icon, body, ...buttons, close);
    if (!this.element.isConnected) container().appendChild(this.element); // closed while working: show the result
    this.schedule();
  }

  close(): void {
    clearTimeout(this.timer);
    this.element.remove();
  }

  private schedule(): void {
    clearTimeout(this.timer);
    const visible = VISIBLE_MS[this.kind ?? 'progress'];
    if (Number.isFinite(visible)) this.timer = setTimeout(() => this.close(), visible);
  }
}
