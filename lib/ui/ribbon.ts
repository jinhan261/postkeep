import { ribbon } from './parts';
import shared from './shared.css?inline';

const CSS = `
  :host { all:initial; }
  .slot { position:fixed; z-index:2147483647; width:232px; font-family:TwitterChirp,var(--font-ui); -webkit-font-smoothing:antialiased; text-autospace:normal; clip-path:inset(0 -60px -60px); transition:translate var(--dur-open) var(--ease-in-out); }
  .slot.up { clip-path:inset(-60px -60px 0); }
  /* It slides out from behind its button, and back. */
  .ribbon { translate:0 calc(-100% - 8px); transition:translate var(--dur-quick) var(--ease-out),opacity var(--dur-quick); }
  .up > .ribbon { translate:0 calc(100% + 8px); }
  .slot[data-open] > .ribbon { translate:0; transition-duration:var(--dur-open); }
  .slot:not([data-open]) { pointer-events:none; }
  .arriving { animation:arrive var(--dur-quick) var(--dur-press) both; }
  .leaving { position:absolute; inset:var(--root) 8px auto; opacity:0; transition:opacity var(--dur-quick); }
  .up > .ribbon > .leaving { top:calc(var(--tail) + 4px); }
  @keyframes arrive { from { opacity:0; } }
  [hidden] { display:none !important; }
  @media (prefers-reduced-motion:reduce) { .slot { transition:none; } .slot .ribbon,.slot.up .ribbon { translate:0; opacity:0; } .slot[data-open] > .ribbon { opacity:1; } }
`;

const GAP = 3;
/** Kept free between a ribbon and the sides of the window. */
const EDGE = 12;

/** Play the leaving transition of an element that is already in its closed state, then remove it. */
function afterTransition(el: Element, then: () => void): void {
  const running = el.getAnimations?.() ?? [];
  if (running.length) void Promise.allSettled(running.map((animation) => animation.finished)).then(then);
  else then();
}

/**
 * The bookmark on X. It comes out from behind a post's button and stays there while its content changes
 * from the menu to the progress and the result. Once the button has left the window, it hangs from the
 * window's edge. Its shadow root keeps X's styles out of it and ours out of X.
 */
export class Ribbon {
  /** Every ribbon that is out, the latest first: it is the one nearest to the button. */
  private static out: Ribbon[] = [];
  private static leaving: Ribbon | null = null;

  readonly host = Object.assign(document.createElement('div'), { className: 'xstash-ribbon' });
  readonly slot = Object.assign(document.createElement('div'), { className: 'slot' });
  readonly panel = ribbon();
  private content: HTMLElement | null = null;
  private resizing: Animation | undefined;
  private center: number | undefined;
  private watcher: ResizeObserver | undefined;

  constructor(private readonly button: () => HTMLElement | null) {
    this.host.attachShadow({ mode: 'open' }).append(Object.assign(document.createElement('style'), { textContent: shared + CSS }), this.slot);
    this.slot.append(this.panel);
  }

  get isOut(): boolean { return this.slot.hasAttribute('data-open'); }

  /** Put something else on the ribbon. The old content fades into the new while the ribbon adjusts its length. */
  fill(content: HTMLElement): void {
    const old = this.content;
    this.content = content;
    if (!this.isOut) { old?.remove(); this.panel.append(content); return; }
    this.change(() => {
      if (old) {
        old.className += ' leaving';
        old.inert = true;
        old.setAttribute('aria-hidden', 'true');
        afterTransition(old, () => old.remove());
      }
      content.classList.add('arriving');
      this.panel.append(content);
    });
  }

  /** Change what is on the ribbon, and let its length follow. */
  change(edit: () => void): void {
    const from = this.panel.getBoundingClientRect().height;
    this.resizing?.cancel();
    edit();
    const to = this.panel.offsetHeight;
    this.place();
    if (!this.isOut || from === to || !this.panel.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.resizing = this.panel.animate([{ height: `${from}px` }, { height: `${to}px` }], {
      duration: Math.min(270, Math.max(150, Math.abs(to - from) * 2)), easing: 'cubic-bezier(.22,1,.36,1)',
    });
    this.resizing.onfinish = this.place;
  }

  pull(): void {
    if (this.isOut) return;
    // Pulled out again while the last one is still going back: carry on from where that is.
    const last = Ribbon.leaving;
    const from = last && last.button() === this.button() ? getComputedStyle(last.panel).translate : '';
    if (from) last!.remove();
    if (!this.host.isConnected) document.body.appendChild(this.host);

    const rect = this.button()?.getBoundingClientRect();
    const below = window.innerHeight - (rect?.bottom ?? 0);
    this.slot.classList.toggle('up', !!rect && this.slot.offsetHeight + GAP + EDGE > below && rect.top > below);
    this.panel.style.translate = from;
    Ribbon.out.unshift(this);
    Ribbon.arrange();
    this.panel.getBoundingClientRect(); // settle the closed state, so that coming out is a transition
    this.slot.setAttribute('data-open', '');
    this.panel.style.translate = '';

    window.addEventListener('scroll', this.place, { capture: true, passive: true });
    window.addEventListener('resize', this.place);
    if (typeof ResizeObserver === 'function') { // X adds content above the button without any scrolling
      this.watcher = new ResizeObserver(this.place);
      this.watcher.observe(document.body);
    }
  }

  retract(): void {
    if (!this.isOut) return;
    this.slot.removeAttribute('data-open');
    window.removeEventListener('scroll', this.place, { capture: true });
    window.removeEventListener('resize', this.place);
    this.watcher?.disconnect();
    Ribbon.out = Ribbon.out.filter((ribbon) => ribbon !== this);
    Ribbon.leaving = this;
    Ribbon.arrange();
    afterTransition(this.panel, () => { if (!this.isOut) this.remove(); });
  }

  private remove(): void {
    this.host.remove();
    if (Ribbon.leaving === this) Ribbon.leaving = null;
  }

  private readonly place = (): void => {
    const rect = this.button()?.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = this.slot;
    const { innerWidth, innerHeight } = window;
    // Once the button has left the window, hang from the edge that it went over.
    if (rect && (rect.bottom < 0 || rect.top > innerHeight)) this.slot.classList.toggle('up', rect.top > innerHeight);
    const up = this.slot.classList.contains('up');
    if (rect) this.center = rect.left + rect.width / 2;
    const left = Math.max(EDGE, Math.min((this.center ?? innerWidth) - width / 2, innerWidth - width - EDGE - 11));
    const distance = rect ? (up ? innerHeight - rect.top : rect.bottom) + GAP : 0;
    this.slot.style.left = `${Math.round(left)}px`;
    this.slot.style[up ? 'top' : 'bottom'] = '';
    this.slot.style[up ? 'bottom' : 'top'] = `${Math.round(Math.max(0, Math.min(distance, innerHeight - height - EDGE)))}px`;
    // Ribbons from the same button hang side by side.
    const beside = Ribbon.out.slice(0, Math.max(0, Ribbon.out.indexOf(this))).filter((other) => other.button() === this.button()).length;
    this.slot.style.translate = beside ? `${-Math.round(Math.min(beside * (width + 20), left - EDGE))}px 0` : '';
  };

  private static arrange(): void { for (const ribbon of Ribbon.out) ribbon.place(); }
}
