import type { Block, Inline } from '../model';

export interface UrlEntity { url?: string; expanded_url?: string; display_url?: string }
export interface RichTextTag { from_index?: number; to_index?: number; richtext_types?: string[] }

/** X sends post text with a handful of characters HTML-escaped. `&amp;` must be decoded last. */
export function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/g, '&');
}

const styleKey = (run: Inline) => `${!!run.bold}|${!!run.italic}|${run.link ?? ''}`;

function pushRun(runs: Inline[], run: Inline): void {
  if (!run.content) return;
  const last = runs[runs.length - 1];
  if (last && styleKey(last) === styleKey(run)) last.content += run.content;
  else runs.push(run);
}

/**
 * Turn raw post text into inline runs: expand t.co links, drop the t.co links X hides
 * (attached media, the quoted post, the link card), apply long-post bold/italic, and
 * decode HTML entities. Links are matched by their unique t.co string, not by index,
 * because X's indices disagree between escaped and unescaped text.
 */
export function buildPostRuns(
  text: string,
  options: { urls?: UrlEntity[]; hidden?: Iterable<string>; tags?: RichTextTag[] } = {},
): Inline[] {
  const links = new Map((options.urls ?? []).filter((u) => u.url).map((u) => [u.url!, u]));
  const hidden = new Set(options.hidden ?? []);

  // Tag indices count code points; map them to UTF-16 offsets.
  const offsets: number[] = [];
  let offset = 0;
  for (const char of text) { offsets.push(offset); offset += char.length; }
  offsets.push(offset);
  const styles = (options.tags ?? []).map((tag) => ({
    from: offsets[Math.min(tag.from_index ?? 0, offsets.length - 1)],
    to: offsets[Math.min(tag.to_index ?? 0, offsets.length - 1)],
    bold: !!tag.richtext_types?.some((t) => /bold/i.test(t)),
    italic: !!tag.richtext_types?.some((t) => /italic/i.test(t)),
  })).filter((s) => s.to > s.from);

  const runs: Inline[] = [];
  const styleAt = (index: number): Inline => {
    const run: Inline = { content: '' };
    for (const s of styles) {
      if (index < s.from || index >= s.to) continue;
      if (s.bold) run.bold = true;
      if (s.italic) run.italic = true;
    }
    return run;
  };
  const pushText = (from: number, to: number) => {
    const cuts = [...new Set([from, to, ...styles.flatMap((s) => [s.from, s.to])])]
      .filter((cut) => cut >= from && cut <= to)
      .sort((a, b) => a - b);
    for (let i = 0; i < cuts.length - 1; i += 1) {
      pushRun(runs, { ...styleAt(cuts[i]), content: decodeEntities(text.slice(cuts[i], cuts[i + 1])) });
    }
  };

  let cursor = 0;
  for (const match of text.matchAll(/https?:\/\/t\.co\/\w+/g)) {
    const start = match.index;
    pushText(cursor, start);
    cursor = start + match[0].length;
    if (hidden.has(match[0])) continue;
    const entity = links.get(match[0]);
    const target = entity?.expanded_url ?? match[0];
    pushRun(runs, { ...styleAt(start), content: entity?.display_url ?? target, link: target });
  }
  pushText(cursor, text.length);

  return trimRuns(runs);
}

function trimRuns(runs: Inline[]): Inline[] {
  const out = runs.map((run) => ({ ...run }));
  while (out.length) {
    out[0].content = out[0].content.trimStart();
    if (out[0].content) break;
    out.shift();
  }
  while (out.length) {
    const last = out[out.length - 1];
    last.content = last.content.trimEnd();
    if (last.content) break;
    out.pop();
  }
  return out;
}

/** Split runs at blank lines, keeping styles and links that sit inside each paragraph. */
export function splitParagraphs(runs: Inline[]): Block[] {
  const paragraphs: Inline[][] = [[]];
  for (const run of runs) {
    run.content.split(/\n[ \t]*\n\s*/).forEach((piece, index) => {
      if (index) paragraphs.push([]);
      if (piece) paragraphs[paragraphs.length - 1].push({ ...run, content: piece });
    });
  }
  return paragraphs
    .map(trimRuns)
    .filter((part) => part.length)
    .map((part): Block => ({ type: 'paragraph', runs: part }));
}
