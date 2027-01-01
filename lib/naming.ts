import type { Document } from './model';
import { plainText } from './model';
import { localDate } from './dates';

export type FilenameStyle = 'title' | 'date-title' | 'author-title' | 'date-author-title';
export const FILENAME_STYLES: FilenameStyle[] = ['title', 'date-title', 'author-title', 'date-author-title'];

const MAX_BYTES = 200; // leaves room for an extension and Chrome's " (1)" suffix under the 255-byte limit
const byteLength = (s: string) => new TextEncoder().encode(s).length;

/** Cut by whole characters so emoji and CJK are never split. */
function truncate(text: string, maxChars: number, maxBytes = Infinity): string {
  let out = '';
  let chars = 0;
  let bytes = 0;
  for (const char of text) {
    chars += 1;
    bytes += byteLength(char);
    if (chars > maxChars || bytes > maxBytes) break;
    out += char;
  }
  return out;
}

/** Make a string safe to use as a single file/folder name (no path separators). */
export function sanitizeFilename(name: string, max = 80): string {
  const cleaned = (name ?? '')
    .replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')  // control chars incl. newlines/tabs
    // Chrome rejects the whole download when a name contains invisible format characters
    // (the joiners inside 👩‍💻 or 🏳️‍🌈, zero-width spaces, direction marks) or lone surrogates.
    .replace(/[\p{Cf}\p{Cs}\p{Noncharacter_Code_Point}]/gu, '')
    .replace(/[\/\\:*?"<>|]/g, ' ')         // path-illegal (ASCII); keeps fullwidth ：，
    .replace(/\s+/g, ' ');
  const edge = /^[.~\s]+|[.\s]+$/g;          // no leading ~ or dots, no trailing dots or spaces
  const s = truncate(cleaned.replace(edge, ''), max, MAX_BYTES).replace(edge, '');
  return /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(s) ? `_${s}` : s;
}

const WORDS = /[\p{L}\p{N}\p{S}]/u; // also emoji
const LETTER = '[\\p{sc=Latin}\\p{sc=Cyrl}\\p{sc=Grek}\\d]';
/** Marks that belong to a word (3.5, 1,000, GPT-5, don't, 100%, C#), or else any punctuation. */
const PUNCTUATION = new RegExp(`((?<=${LETTER})['’.\\-_&@](?=${LETTER})|(?<=\\d),(?=\\d)|(?<=${LETTER})[%#])|[\\p{P}~～｜|\`^]`, 'gu');

/** A title for the name of a file or folder, without punctuation: 孔子没想到； becomes 孔子没想到. */
const withoutPunctuation = (title: string) => title.replace(PUNCTUATION, (_, ofWord?: string) => ofWord ?? ' ').replace(/\s+/g, ' ').trim();

function firstTextBlock(doc: Document): string {
  for (const b of doc.blocks) {
    if (b.type === 'paragraph' || b.type === 'heading' || b.type === 'quote' || b.type === 'list_item') {
      const t = plainText(b.runs).trim();
      if (WORDS.test(t)) return t;
    }
  }
  return '';
}

/** The first sentence of some text: up to the first 。！？!? or newline, capped. */
export function firstSentence(text: string, max = 60): string {
  // A first line of nothing but “……” says nothing.
  const t = (text ?? '').split('\n').filter((line) => WORDS.test(line)).join('\n').trim();
  if (!t) return '';
  // CJK 。！？ always terminate; ASCII .!? only when followed by whitespace/end
  // (so "3.5nm" and URLs don't split); a newline ends the first line too.
  const m = t.match(/^[\s。！？.!?]*[\s\S]*?(?:[。！？]|[.!?](?=\s|$)|\n)/);
  const s = (m ? m[0] : t).replace(/[。！？.!?\s]+$/, '').trim();
  return truncate(s, max).trim();
}

/** The raw display title: that of the Article, also when a thread begins with one, else the post's first sentence (NOT filename-sanitized). */
export function docTitle(doc: Document): string {
  return (doc.title || (doc.kind === 'article' ? '' : firstSentence(firstTextBlock(doc)))).trim();
}

/** A title that is never empty, for window titles and database rows. */
export function docLabel(doc: Document): string {
  return docTitle(doc) || `${doc.kind}-${doc.meta.id}`;
}

/** Base name for the downloaded file, or for the folder and the .md inside it. */
export function docBaseName(doc: Document, style: FilenameStyle = 'title'): string {
  // Twice, because cutting a long title can leave a mark at its end.
  const title = withoutPunctuation(sanitizeFilename(withoutPunctuation(docTitle(doc)))) || `${doc.kind}-${doc.meta.id}`;
  if (style === 'title') return title;
  const date = localDate(doc.meta.createdAt);
  const author = doc.meta.author.handle ? `@${doc.meta.author.handle}` : '';
  const parts = [style.startsWith('date') && date, style.includes('author') && author, title].filter(Boolean);
  return sanitizeFilename(parts.join(' - '), 120);
}
