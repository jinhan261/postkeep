import type { Preview } from '../preview';
import type { ExportFormat } from '../settings';

/** Pieces shared by the panels on X, the popup and the PDF preview. Their styles are in shared.css. */

const FRONT = 'M2 6a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v21.3a1.2 1.2 0 0 1-1.95.94L9 24.2l-5.05 4.04A1.2 1.2 0 0 1 2 27.3z';
const BACK = 'M8 3a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v21.3a1.2 1.2 0 0 1-1.95.94L15 21.2l-5.05 4.04A1.2 1.2 0 0 1 8 24.3z';
const GLYPH = { check: 'm5.6 12.6 2.5 2.5 4.4-5', alert: 'M9 8.6v5M9 17.2v.1' };

let ribbons = 0;

/** The logo's two stacked bookmarks. Set `--part` on it to show how much of the post is kept. */
export function ribbon(glyph?: keyof typeof GLYPH): HTMLElement {
  const el = Object.assign(document.createElement('span'), { className: 'ribbon' });
  const id = `xstash-kept-${(ribbons += 1)}`; // a gradient does not paint while its owner is hidden, so do not share one
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<svg class="track" viewBox="0 0 22 30"><path d="${FRONT}"/></svg>
    <svg class="kept" viewBox="0 0 22 30"><defs><linearGradient id="${id}" x2="0" y2="1"><stop class="from"/><stop class="to" offset="1"/></linearGradient></defs>
    <path class="back" d="${BACK}"/><path class="front" fill="url(#${id})" d="${FRONT}"/>${glyph ? `<path class="glyph" d="${GLYPH[glyph]}"/>` : ''}</svg>`;
  return el;
}

/** The post as a small printed page. `picture` must already be on the page: showing it must not load anything new. */
export function leaf(preview: Preview | null, picture?: string): HTMLElement {
  const el = Object.assign(document.createElement('span'), { className: 'leaf' });
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<span class="page"><span class="print"></span></span>';
  const print = el.querySelector('.print')!;
  const text = preview && [preview.title, preview.text].filter(Boolean).join('\n');
  if (text) print.appendChild(Object.assign(document.createElement('p'), { textContent: text }));
  if (picture) print.appendChild(Object.assign(document.createElement('img'), { src: picture, alt: '' }));
  return el;
}

const ICONS: Record<ExportFormat, string> = {
  markdown: '<path d="M22.27 19.385H1.73A1.73 1.73 0 0 1 0 17.655V6.345a1.73 1.73 0 0 1 1.73-1.73h20.54A1.73 1.73 0 0 1 24 6.345v11.308a1.73 1.73 0 0 1-1.73 1.732zM5.769 15.923v-4.5l2.308 2.885 2.307-2.885v4.5h2.308V8.078h-2.308l-2.307 2.885-2.308-2.885H3.461v7.847zM21.232 12h-2.309V8.077h-2.307V12h-2.308l3.461 4.039z"/>',
  pdf: '<path fill-rule="evenodd" d="M7 1.5h6.2V6.3A2.8 2.8 0 0 0 16 9.1h4.5V19.5a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-15a3 3 0 0 1 3-3zm.7 11.3a.9.9 0 0 0 0 1.8h8.6a.9.9 0 0 0 0-1.8zm0 4a.9.9 0 0 0 0 1.8h5.2a.9.9 0 0 0 0-1.8z"/><path d="M15 1.9 20.1 7.3H16a1 1 0 0 1-1-1z"/>',
  notion: '<path d="M4.459 4.208c.746.606 1.026.56 2.428.466l13.215-.793c.28 0 .047-.28-.046-.326L17.86 1.968c-.42-.326-.981-.7-2.055-.607L3.01 2.295c-.466.046-.56.28-.374.466zm.793 3.08v13.904c0 .747.373 1.027 1.214.98l14.523-.84c.841-.046.935-.56.935-1.167V6.354c0-.606-.233-.933-.748-.887l-15.177.887c-.56.047-.747.327-.747.933zm14.337.745c.093.42 0 .84-.42.888l-.7.14v10.264c-.608.327-1.168.514-1.635.514-.748 0-.935-.234-1.495-.933l-4.577-7.186v6.952L12.21 19s0 .84-1.168.84l-3.222.186c-.093-.186 0-.653.327-.746l.84-.233V9.854L7.822 9.76c-.094-.42.14-1.026.793-1.073l3.456-.233 4.764 7.279v-6.44l-1.215-.139c-.093-.514.28-.887.747-.933zM1.936 1.035l13.31-.98c1.634-.14 2.055-.047 3.082.7l4.249 2.986c.7.513.934.653.934 1.213v16.378c0 1.026-.373 1.634-1.68 1.726l-15.458.934c-.98.047-1.448-.093-1.962-.747l-3.129-4.06c-.56-.747-.793-1.306-.793-1.96V2.667c0-.839.374-1.54 1.447-1.632z"/>',
};

/** Fill a button with one place a post can go. `hint` says more on hover and to screen readers. */
export function fillTile(button: HTMLButtonElement, to: ExportFormat, label: string, hint: string): void {
  button.type = 'button';
  button.classList.add('tile');
  button.innerHTML = `<span class="box"><svg class="icon"${to === 'markdown' ? ' data-wide' : ''} viewBox="0 0 24 24" aria-hidden="true">${ICONS[to]}</svg></span><b></b>`;
  button.querySelector('b')!.textContent = label;
  button.setAttribute('aria-description', hint);
}

export const GEAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7.5h8.5m5 0H20M4 16.5h2.5m5 0H20"/><circle cx="15" cy="7.5" r="2.4"/><circle cx="9" cy="16.5" r="2.4"/></svg>';
