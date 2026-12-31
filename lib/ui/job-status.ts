import type { PageText } from '../i18n';
import { CROSS, setCount, status, tint, type StatusContent } from './parts';
import type { Ribbon } from './ribbon';

/** `handsOn`: the action goes on using the ribbon, so it stays out. */
export interface JobAction { label: string; run: (ribbon: Ribbon) => void; handsOn?: boolean }
/** While work is in progress, leaving out `actions` keeps the buttons that are already there. */
export interface JobContent extends StatusContent { actions?: JobAction[] }

const VISIBLE_MS = { progress: Infinity, cancelled: 2500, success: 5000, warning: 12_000, error: 12_000 };

/**
 * One export on its bookmark, from the first moment to the result. The second bookmark turns orange as far
 * as the work has got; then the first says how it ended, and both go back behind the button.
 */
export class JobStatus {
  private element: HTMLElement | undefined;
  private kind: JobContent['kind'] | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly text: Pick<PageText, 'close' | 'hide'>, content: JobContent, readonly ribbon: Ribbon) {
    // Set as properties, because the next job on the same ribbon takes them over.
    ribbon.slot.onmouseenter = () => clearTimeout(this.timer);
    ribbon.slot.onmouseleave = () => this.schedule();
    this.update(content);
  }

  update(content: JobContent): void {
    const { kind, message, count, actions } = content;
    const el = this.element;
    tint(this.ribbon.panel, content);
    if (el && kind === 'progress' && this.kind === 'progress' && !actions) {
      // Only the words change, so a screen reader is not interrupted each time.
      const write = () => { el.querySelector('.message')!.textContent = message; setCount(el, count); };
      if (el.querySelector('.message')!.textContent === message && el.querySelector<HTMLElement>('.count')!.hidden === !count) write();
      else this.ribbon.change(write);
      return;
    }
    this.kind = kind;
    const next = status(content, (actions ?? []).map(({ label, run, handsOn }) => ({
      label, run: () => { if (handsOn) clearTimeout(this.timer); else this.close(); run(this.ribbon); },
    })));
    const close = Object.assign(document.createElement('button'), { type: 'button', className: 'corner', innerHTML: CROSS });
    close.title = kind === 'progress' ? this.text.hide : this.text.close;
    close.setAttribute('aria-label', close.title);
    close.addEventListener('click', () => this.close());
    next.append(close);
    this.element = next;
    this.ribbon.fill(next);
    this.ribbon.pull(); // also when it was put away while working: show the result
    this.schedule();
  }

  close(): void {
    clearTimeout(this.timer);
    this.ribbon.retract();
  }

  private schedule(): void {
    clearTimeout(this.timer);
    const visible = VISIBLE_MS[this.kind ?? 'progress'];
    if (Number.isFinite(visible)) this.timer = setTimeout(() => this.close(), visible);
  }
}
