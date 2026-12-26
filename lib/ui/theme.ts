/** X has its own theme switch, so read the page rather than the system preference. */
export function isDarkPage(): boolean {
  const match = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g)?.map(Number);
  if (!match || match.length < 3 || match[3] === 0) return matchMedia('(prefers-color-scheme: dark)').matches;
  const [r, g, b] = match;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) < 128;
}

const BASE = `
  :host { all:initial; }
  * { box-sizing:border-box; }
  .root {
    --bg:#fff; --ink:#17202a; --muted:#5b6673; --line:#dfe5ea; --hover:#f1f4f6; --tint:#eaf6f1;
    --accent:#16845b; --focus:#1769e0; --danger:#c33d3d; --shadow:0 18px 45px rgba(22,34,49,.2);
    color:var(--ink); font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
  }
  .root.dark {
    --bg:#16181c; --ink:#f2f4f6; --muted:#9aa6b2; --line:#333941; --hover:#23272d; --tint:#202d29;
    --accent:#55c99a; --focus:#7ab0ff; --danger:#ff8a8a; --shadow:0 18px 45px rgba(0,0,0,.48);
  }
  button { font:inherit; color:inherit; cursor:pointer; }
  button:focus-visible, label:has(input:focus-visible) { outline:2px solid var(--focus); outline-offset:-2px; }
`;

/** A shadow root keeps X's styles out of our UI and ours out of X. */
export function createSurface(className: string, css: string): { host: HTMLElement; root: HTMLElement; shadow: ShadowRoot } {
  const host = document.createElement('div');
  host.className = className;
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = BASE + css;
  const root = document.createElement('div');
  root.className = isDarkPage() ? 'root dark' : 'root';
  shadow.append(style, root);
  return { host, root, shadow };
}
