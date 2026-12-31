/** Beyond this height-to-width ratio an image shrunk onto one page is too narrow to read. */
const LONG_RATIO = 2.5;
/** Pieces of a long image print 130 mm wide (see `.slice` in the PDF styles) and at most 240 mm high. */
const SLICE_RATIO = 240 / 130;
/** How far above the ideal cut to look for a gap between lines of text. */
const SEARCH = 0.15;

export const isLongImage = (width?: number, height?: number): boolean => !!width && !!height && height / width > LONG_RATIO;

/**
 * Where to cut a long image so that every piece fits on a page: `[0, …, height]`. `rowContrast`
 * tells how much each pixel row varies; cutting at the calmest row avoids slicing through text.
 */
export function sliceOffsets(width: number, height: number, rowContrast?: (y: number) => number): number[] {
  const limit = Math.floor(width * SLICE_RATIO);
  const offsets = [0];
  for (let start = 0; height - start > limit;) {
    const ideal = start + limit;
    let cut = ideal;
    if (rowContrast) {
      let calmest = Infinity;
      for (let y = ideal; y > ideal - limit * SEARCH; y -= 1) {
        const contrast = rowContrast(y);
        if (contrast < calmest) { calmest = contrast; cut = y; }
      }
    }
    offsets.push(cut);
    start = cut;
  }
  return [...offsets, height];
}
