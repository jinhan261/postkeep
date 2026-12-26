import { describe, expect, it } from 'vitest';
import { isLongImage, sliceOffsets } from './slices';

describe('long images', () => {
  it('leaves photos and phone screenshots whole', () => {
    expect(isLongImage(1080, 2340)).toBe(false);
    expect(isLongImage(1080, 7000)).toBe(true);
    expect(isLongImage(undefined, undefined)).toBe(false);
  });
  it('covers the whole image in pieces that fit a page', () => {
    const offsets = sliceOffsets(1080, 7000);
    expect(offsets[0]).toBe(0);
    expect(offsets.at(-1)).toBe(7000);
    const heights = offsets.slice(1).map((end, i) => end - offsets[i]);
    expect(Math.min(...heights)).toBeGreaterThan(0);
    expect(Math.max(...heights)).toBeLessThanOrEqual(1080 * 240 / 130);
  });
  it('cuts between lines of text when it can', () => {
    const line = (y: number) => (y % 70 < 50 ? 200 : 0); // 50 px of text, then a 20 px gap
    for (const cut of sliceOffsets(1080, 7000, line).slice(1, -1)) expect(line(cut)).toBe(0);
  });
});
