import type { Contents } from '../i18n';
import type { ExportFormat } from '../settings';

/** Pieces shared by the panels on X, the popup and the PDF preview. Their styles are in shared.css. */

/** The logo's two bookmarks. The one behind comes out as the post is kept: `--part`, from 0 to 1. */
export function ribbon(el: HTMLElement = document.createElement('div')): HTMLElement {
  el.classList.add('ribbon');
  for (const className of ['band behind', 'band']) el.prepend(Object.assign(document.createElement('span'), { className }));
  return el;
}

const icon = (path: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const MARKDOWN = icon('<path d="M22.27 19.385H1.73A1.73 1.73 0 0 1 0 17.655V6.345a1.73 1.73 0 0 1 1.73-1.73h20.54A1.73 1.73 0 0 1 24 6.345v11.308a1.73 1.73 0 0 1-1.73 1.732zM5.769 15.923v-4.5l2.308 2.885 2.307-2.885v4.5h2.308V8.078h-2.308l-2.307 2.885-2.308-2.885H3.461v7.847zM21.232 12h-2.309V8.077h-2.307V12h-2.308l3.461 4.039z"/>');
export const ICONS: Record<ExportFormat, string> = {
  markdown: icon('<path d="M2 6.6A2.6 2.6 0 0 1 4.6 4h4.1c.8 0 1.5.3 2 .9l1 1.1h7.7A2.6 2.6 0 0 1 22 8.6v.6H2zM2 11h20v6.4a2.6 2.6 0 0 1-2.6 2.6H4.6A2.6 2.6 0 0 1 2 17.4z"/>'),
  pdf: icon('<path fill-rule="evenodd" d="M7 1.5h6.2V6.3A2.8 2.8 0 0 0 16 9.1h4.5V19.5a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-15a3 3 0 0 1 3-3zm.7 11.3a.9.9 0 0 0 0 1.8h8.6a.9.9 0 0 0 0-1.8zm0 4a.9.9 0 0 0 0 1.8h5.2a.9.9 0 0 0 0-1.8z"/><path d="M15 1.9 20.1 7.3H16a1 1 0 0 1-1-1z"/>'),
  notion: icon('<path d="M4.459 4.208c.746.606 1.026.56 2.428.466l13.215-.793c.28 0 .047-.28-.046-.326L17.86 1.968c-.42-.326-.981-.7-2.055-.607L3.01 2.295c-.466.046-.56.28-.374.466zm.793 3.08v13.904c0 .747.373 1.027 1.214.98l14.523-.84c.841-.046.935-.56.935-1.167V6.354c0-.606-.233-.933-.748-.887l-15.177.887c-.56.047-.747.327-.747.933zm14.337.745c.093.42 0 .84-.42.888l-.7.14v10.264c-.608.327-1.168.514-1.635.514-.748 0-.935-.234-1.495-.933l-4.577-7.186v6.952L12.21 19s0 .84-1.168.84l-3.222.186c-.093-.186 0-.653.327-.746l.84-.233V9.854L7.822 9.76c-.094-.42.14-1.026.793-1.073l3.456-.233 4.764 7.279v-6.44l-1.215-.139c-.093-.514.28-.887.747-.933zM1.936 1.035l13.31-.98c1.634-.14 2.055-.047 3.082.7l4.249 2.986c.7.513.934.653.934 1.213v16.378c0 1.026-.373 1.634-1.68 1.726l-15.458.934c-.98.047-1.448-.093-1.962-.747l-3.129-4.06c-.56-.747-.793-1.306-.793-1.96V2.667c0-.839.374-1.54 1.447-1.632z"/>'),
};
/** A folder, or the Markdown sign for a text that comes alone. */
export const iconFor = (format: ExportFormat, { images, videos }: Contents): string => (format === 'markdown' && !images && !videos ? MARKDOWN : ICONS[format]);
export const GEAR = icon('<path d="M4 7.5h8.5m5 0H20M4 16.5h2.5m5 0H20"/><circle cx="15" cy="7.5" r="2.4"/><circle cx="9" cy="16.5" r="2.4"/>');
export const GLOBE = icon('<circle cx="12" cy="12" r="8.6"/><path d="M3.4 12h17.2M12 3.4c2.6 2.5 3.9 5.4 3.9 8.6s-1.3 6.1-3.9 8.6c-2.6-2.5-3.9-5.4-3.9-8.6s1.3-6.1 3.9-8.6z"/>');
export const CROSS = icon('<path d="m7 7 10 10m0-10L7 17"/>');
const MARKS = { check: 'm9 21 8 8 15-18', alert: 'M9 8v16M9 32v.1' };
/** The sign of a result, drawn once. */
export const mark = (kind: keyof typeof MARKS): string => `<svg class="mark" viewBox="0 0 40 40" aria-hidden="true"><path pathLength="1" d="${MARKS[kind]}"/></svg>`;

/** Letters that pick a format while the menu is open. */
export const KEYS: Record<ExportFormat, string> = { markdown: 'F', pdf: 'P', notion: 'N' };

/** Something to press on the bookmark. `note` says more under the label, `hint` only when the pointer rests on it. */
export function choice(button: HTMLButtonElement, label: string, { icon: before = '', key = '', note = '', hint = '' } = {}): HTMLButtonElement {
  button.type = 'button';
  button.classList.add('choice');
  button.innerHTML = `${before}<span><b></b>${note && '<small></small>'}</span>${key && `<kbd aria-hidden="true">${key}</kbd>`}`;
  button.querySelector('b')!.textContent = label;
  if (note) button.querySelector('small')!.textContent = note;
  if (hint) { button.title = hint; button.setAttribute('aria-description', hint); }
  if (key) button.setAttribute('aria-keyshortcuts', key);
  return button;
}

export interface StatusAction { label: string; run: () => void }
export interface StatusContent {
  /** `cancelled` is what the user asked for, so it is no warning. */
  kind: 'progress' | 'success' | 'warning' | 'error' | 'cancelled';
  message: string;
  /** The number that matters now, and what follows it in small type. */
  count?: [string, string];
  /** How much is done, from 0 to 1. Leave it out while that is not known. */
  part?: number;
}

const SYMBOLS: Partial<Record<StatusContent['kind'], 'check' | 'alert'>> = { success: 'check', warning: 'alert', error: 'alert' };

/** What a bookmark says about work in progress or its result. */
export function status({ kind, message, count }: StatusContent, actions: StatusAction[]): HTMLElement {
  const el = Object.assign(document.createElement('div'), { className: 'status' });
  el.dataset.kind = kind;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  const symbol = SYMBOLS[kind];
  el.innerHTML = `${symbol ? mark(symbol) : ''}<p class="count" aria-hidden="true"><b></b><small></small></p><p class="message"></p><div class="choices"></div>`;
  el.querySelector('.message')!.textContent = message;
  setCount(el, count);
  const choices = el.querySelector<HTMLElement>('.choices')!;
  choices.hidden = !actions.length;
  choices.append(...actions.map(({ label, run }) => {
    const button = choice(document.createElement('button'), label);
    button.addEventListener('click', run);
    return button;
  }));
  return el;
}
export function setCount(el: HTMLElement, count: StatusContent['count']): void {
  const line = el.querySelector<HTMLElement>('.count')!;
  line.hidden = !count;
  line.querySelector('b')!.textContent = count?.[0] ?? '';
  line.querySelector('small')!.textContent = count?.[1] ?? '';
}

/** How far the second bookmark is out for a result: all the way, not quite when something is missing, or not at all. */
const KEPT: Record<Exclude<StatusContent['kind'], 'progress'>, number> = { success: 1, warning: 0.62, error: 0, cancelled: 0 };
export function tint(el: HTMLElement, { kind, part }: Pick<StatusContent, 'kind' | 'part'>): void {
  el.classList.toggle('failed', kind === 'error');
  el.toggleAttribute('data-busy', kind === 'progress' && part === undefined);
  el.style.setProperty('--part', String(kind === 'progress' ? part ?? 1 : KEPT[kind]));
}
