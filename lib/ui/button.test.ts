import { describe, expect, it } from 'vitest';
import { pickActionBar } from './button';

function actionBar({ top = 0, insideReadView = false, shareTestId = true } = {}): HTMLElement {
  const unlabelledShare = { getAttribute: () => null };
  return {
    querySelector: (selector: string) => selector === '[data-testid="share"]'
      ? shareTestId ? ({}) : null
      : ({}),
    querySelectorAll: (selector: string) => selector === 'button' ? [unlabelledShare] : [],
    getBoundingClientRect: () => ({ top }),
    closest: () => insideReadView ? ({}) : null,
  } as unknown as HTMLElement;
}

describe('pickActionBar', () => {
  it('prefers the visible Article action bar over a distant duplicate', () => {
    const visible = actionBar({ top: 100, insideReadView: true });
    const hiddenDuplicate = actionBar({ top: 9000 });
    const article = {
      querySelectorAll: () => [hiddenDuplicate, visible],
    } as unknown as HTMLElement;

    expect(pickActionBar(article)).toBe(visible);
  });

  it('accepts X action bars whose Share button no longer has a data-testid', () => {
    const currentXBar = actionBar({ top: 100, shareTestId: false });
    const article = {
      querySelectorAll: () => [currentXBar],
    } as unknown as HTMLElement;

    expect(pickActionBar(article)).toBe(currentXBar);
  });
});
