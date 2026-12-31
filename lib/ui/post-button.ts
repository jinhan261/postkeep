/** Which button on the page belongs to which post, and which posts were kept from this page. */
export const BUTTON_CLASS = 'xstash-export-btn';

const kept = new Set<string>();

export const buttonOf = (id: string): HTMLElement | null => document.querySelector<HTMLElement>(`.${BUTTON_CLASS}[data-post="${id}"]`);

/** Say which post a button is for. X can reuse its elements for another one. */
export function assignButton(button: HTMLElement, id: string): void {
  button.dataset.post = id;
  button.toggleAttribute('data-kept', kept.has(id));
}

/** The button of a saved post stays orange while the page is open. */
export function markKept(id: string): void {
  kept.add(id);
  buttonOf(id)?.setAttribute('data-kept', '');
}
