import shared from './shared.css?inline';

/** X has its own theme switch, so read the page rather than the system preference. */
export function isDarkPage(): boolean {
  const match = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g)?.map(Number);
  if (!match || match.length < 3 || match[3] === 0) return matchMedia('(prefers-color-scheme: dark)').matches;
  const [r, g, b] = match;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) < 128;
}

/**
 * On X, our panels take X's own colours and typeface. The newer client publishes its colours as custom
 * properties, which reach into a shadow root, so its high-contrast mode applies here too. The values
 * after each comma are the same colours for the older client.
 */
const ON_X = `
  :host { all:initial; }
  * { box-sizing:border-box; }
  .root {
    --bg:var(--x-bg-modal,#fff); --ink:var(--x-fg-primary,#0f1419); --muted:var(--x-fg-secondary,#5b6670);
    --edge:var(--x-border-normal,rgb(0 0 0/.15)); --focus:var(--x-fg-brand,#1d9bf0);
    --paper:#fdfefc; --paper-ink:#1b211e; --shadow:0 0 0 .5px var(--edge),0 2px 6px rgb(0 0 0/.06),0 12px 32px rgb(0 0 0/.14);
    color:var(--ink); font:15px/20px TwitterChirp,var(--font-ui); -webkit-font-smoothing:antialiased; text-autospace:normal;
  }
  .root.dark {
    --bg:var(--x-bg-modal,#16181c); --ink:var(--x-fg-primary,#e7e9ea); --muted:var(--x-fg-secondary,#8b98a5);
    --edge:var(--x-border-normal,rgb(255 255 255/.15)); --shadow:0 0 0 .5px var(--edge),0 12px 32px rgb(0 0 0/.5);
  }
  button { font:inherit; color:inherit; cursor:pointer; user-select:none; }
  b { font-weight:500; }
`;

/** A shadow root keeps X's styles out of our UI and ours out of X. */
export function createSurface(className: string, css: string): { host: HTMLElement; root: HTMLElement; shadow: ShadowRoot } {
  const host = document.createElement('div');
  host.className = className;
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = shared + ON_X + css;
  const root = document.createElement('div');
  root.className = isDarkPage() ? 'root dark' : 'root';
  shadow.append(style, root);
  return { host, root, shadow };
}

/** Play the leaving transition of an element that is already in its closed state, then remove it. */
export function removeAfterTransition(root: Element, remove: () => void): void {
  const running = root.getAnimations?.() ?? [];
  if (running.length) void Promise.allSettled(running.map((animation) => animation.finished)).then(remove);
  else remove();
}
