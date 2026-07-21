import type { Document } from './model';

/** Make a string safe to use as a single file/folder name (no path separators). */
export function sanitizeFilename(name: string, max = 80): string {
  let s = (name ?? '')
    .replace(/[\x00-\x1f]/g, ' ')      // control chars incl. newlines/tabs
    .replace(/[\/\\:*?"<>|]/g, ' ')    // path-illegal (ASCII); keeps fullwidth ：，
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '');  // no leading/trailing dots or spaces
  if (s.length > max) s = s.slice(0, max).trim();
  return s;
}

function firstTextBlock(doc: Document): string {
  for (const b of doc.blocks) {
    if (b.type === 'paragraph' || b.type === 'heading' || b.type === 'quote' || b.type === 'list_item') {
      const t = b.runs.map((r) => r.content).join('').trim();
      if (t) return t;
    }
  }
  return '';
}

/** The first sentence of some text: up to the first 。！？!? or newline, capped. */
export function firstSentence(text: string, max = 60): string {
  const t = (text ?? '').trim();
  if (!t) return '';
  // CJK 。！？ always terminate; ASCII .!? only when followed by whitespace/end
  // (so "3.5nm" and URLs don't split); a newline ends the first line too.
  const m = t.match(/^[\s\S]*?(?:[。！？]|[.!?](?=\s|$)|\n)/);
  let s = (m ? m[0] : t).replace(/[。！？.!?\s]+$/, '').trim();
  if (s.length > max) s = s.slice(0, max).trim();
  return s;
}

/** The raw display title: article title, else tweet first sentence (NOT filename-sanitized). */
export function docTitle(doc: Document): string {
  return (doc.kind === 'article' ? (doc.title ?? '') : firstSentence(firstTextBlock(doc))).trim();
}

/**
 * Base name for the downloaded zip / its inner folder / the .md file.
 * Article → its title; tweet → its first sentence. Falls back to `<kind>-<id>`.
 */
export function docBaseName(doc: Document): string {
  return sanitizeFilename(docTitle(doc)) || `${doc.kind}-${doc.meta.id}`;
}
