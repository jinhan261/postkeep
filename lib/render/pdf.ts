import { numberListItems, type Block, type Document, type Inline, type MediaRef } from '../model';
import { docText, type Language } from '../i18n';
import { parseMarkdownTable } from './table';

export interface LoadedImage {
  /** Local blob: or data: URL. */
  src: string;
  /** A long image is printed in pieces: its size, and the rows to cut at, from 0 to `height`. */
  slices?: { width: number; height: number; offsets: number[] };
}
/** Keyed by remote image URL. */
export type LoadedImages = Record<string, LoadedImage>;

const escapeHtml = (value: string): string => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

function safeUrl(value: string): string {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? escapeHtml(url.href) : '#';
  } catch { return '#'; }
}

function renderInline(run: Inline): string {
  let content = escapeHtml(run.content);
  if (run.code) content = `<code>${content}</code>`;
  if (run.bold) content = `<strong>${content}</strong>`;
  if (run.italic) content = `<em>${content}</em>`;
  if (run.strike) content = `<s>${content}</s>`;
  if (run.underline) content = `<u>${content}</u>`;
  if (run.link) content = `<a href="${safeUrl(run.link)}">${content}</a>`;
  return content;
}

const renderRuns = (runs: Inline[]): string => runs.map(renderInline).join('');

function formatDate(value: string, lang: Language): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
    year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(date);
}

/** Each piece is a window onto the same picture, so the file holds it only once. */
function slicedImage(src: string, alt: string, { width, offsets }: NonNullable<LoadedImage['slices']>): string {
  return offsets.slice(1).map((end, i) => {
    const start = offsets[i];
    // A percentage margin is relative to the width, hence the division by it.
    return `<div class="slice" style="aspect-ratio:${width}/${end - start}"><img src="${src}" alt="${i ? '' : alt}" style="margin-top:-${(start / width * 100).toFixed(4)}%"></div>`;
  }).join('');
}

/**
 * Render the printable document body. Every string from X is escaped here. With `loading`, images
 * that are not there yet show as loading rather than failed.
 */
export function renderPdfBody(doc: Document, images: LoadedImages, lang: Language = 'zh', { loading = false } = {}): string {
  const text = docText(lang);
  const numbers = numberListItems(doc.blocks);

  const image = (media: MediaRef, cover = false): string => {
    const loaded = images[media.remoteUrl];
    if (!loaded) {
      if (loading) return `<div class="image-missing">${text.imageLoading}</div>`;
      return `<div class="image-missing">${text.imageMissing} · <a href="${safeUrl(media.remoteUrl)}">${text.viewOriginal}</a></div>`;
    }
    const alt = escapeHtml(media.alt ?? '');
    const caption = media.alt ? `<figcaption>${alt}</figcaption>` : '';
    const video = media.videoUrl ? `<a class="video-link" href="${safeUrl(media.videoUrl)}">${text.watchVideo}</a>` : '';
    const src = escapeHtml(loaded.src);
    return loaded.slices
      ? `<figure class="media long">${slicedImage(src, alt, loaded.slices)}${caption}${video}</figure>`
      : `<figure class="media${cover ? ' cover' : ''}"><img src="${src}" alt="${alt}">${caption}${video}</figure>`;
  };

  const reference = (label: string, url: string, name: string, body: string) =>
    `<aside class="reference"><span>${label}</span><a href="${safeUrl(url)}">${escapeHtml(name)}</a>${body}</aside>`;
  const note = (message: string) => `<p class="notice"><a href="${safeUrl(doc.meta.url)}">${message}</a></p>`;

  const renderBlock = (block: Block, index: number): string => {
    switch (block.type) {
      case 'paragraph': return `<p>${renderRuns(block.runs)}</p>`;
      case 'heading': {
        const level = Math.min(block.level + 1, 4);
        return `<h${level}>${renderRuns(block.runs)}</h${level}>`;
      }
      case 'quote': return `<blockquote>${renderRuns(block.runs)}</blockquote>`;
      case 'list_item': {
        const marker = block.ordered ? `${numbers.get(index)}.` : '•';
        return `<div class="list-row depth-${block.depth}"><span class="marker">${marker}</span><div>${renderRuns(block.runs)}</div></div>`;
      }
      case 'code': return `<pre><code>${escapeHtml(block.text)}</code></pre>`;
      case 'markdown': {
        const table = parseMarkdownTable(block.text);
        if (!table) return `<pre><code>${escapeHtml(block.text)}</code></pre>`;
        const row = (cells: string[], tag: string) => `<tr>${cells.map((c) => `<${tag}>${escapeHtml(c)}</${tag}>`).join('')}</tr>`;
        return `<table><thead>${row(table[0], 'th')}</thead><tbody>${table.slice(1).map((r) => row(r, 'td')).join('')}</tbody></table>`;
      }
      case 'image': return image(block.media);
      case 'divider': return '<hr>';
      case 'poll':
        return `<aside class="reference"><span>${text.poll}</span>${block.choices.map((c) =>
          `<p>${escapeHtml(c.label)}${c.count != null ? ` · ${text.votes(c.count)}` : ''}</p>`).join('')}</aside>`;
      case 'tweet_ref': {
        const body = [
          block.title ? `<p><strong>${escapeHtml(block.title)}</strong></p>` : '',
          block.text ? `<p>${escapeHtml(block.text)}</p>` : '',
          ...(block.media ?? []).map((media) => image(media)),
        ].join('');
        return reference(block.relation === 'reply' ? text.replyTo : text.quotedPost, block.url, block.handle ? `@${block.handle}` : block.url, body);
      }
      case 'card':
        return reference(text.link, block.url, block.title ?? block.url, block.description ? `<p>${escapeHtml(block.description)}</p>` : '');
      case 'unsupported': return note(text.unsupported);
    }
  };

  const stats = doc.meta.stats ?? {};
  const statItems = ([
    [text.likes, stats.likes], [text.reposts, stats.retweets], [text.replies, stats.replies], [text.views, stats.views],
  ] as const).filter(([, value]) => typeof value === 'number');
  const { author } = doc.meta;

  return `
    <header class="meta">
      <div class="identity"><strong>${escapeHtml(author.name)}</strong><a href="${safeUrl(`https://x.com/${author.handle}`)}">@${escapeHtml(author.handle)}</a></div>
      <time>${escapeHtml(formatDate(doc.meta.createdAt, lang))}</time>
    </header>
    ${doc.posts ? `<p class="thread-note">${text.threadNote(doc.posts)}</p>` : ''}
    ${doc.title ? `<h1>${escapeHtml(doc.title)}</h1>` : ''}
    ${doc.truncated ? note(text.truncated) : ''}
    ${doc.coverImage?.remoteUrl ? image(doc.coverImage, true) : ''}
    <article>${doc.blocks.map(renderBlock).join('\n')}</article>
    ${statItems.length ? `<div class="stats">${statItems.map(([label, value]) => `<span><b>${value}</b>${label}</span>`).join('')}</div>` : ''}
    <footer>${text.source}<a class="source" href="${safeUrl(doc.meta.url)}">${escapeHtml(doc.meta.url)}</a></footer>`;
}
