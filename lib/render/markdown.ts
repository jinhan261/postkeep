import { numberListItems, type Block, type Document, type Inline, type MediaRef } from '../model';
import { docText, type Language } from '../i18n';
import { localDate, localDateTime } from '../dates';
import { docLabel } from '../naming';

export interface MarkdownOptions {
  lang?: Language;
  /** Prepend YAML properties for Obsidian and similar tools. */
  frontmatter?: boolean;
}

/** Escape only what would otherwise change meaning, so exported text stays readable. */
function escapeText(text: string): string {
  return text
    .replace(/\\(?=[!-/:-@[-`{-~])/g, '\\\\')
    .replace(/[*`]/g, '\\$&')
    .replace(/~~/g, '\\~\\~')
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_')  // snake_case stays as is
    .replace(/<(?=[A-Za-z/!?])/g, '\\<')
    .replace(/\](?=[([])/g, '\\]')
    .replace(/^(#{1,6})(?=\s)/gm, '\\$1')
    // A line of only --- or === would turn the line above it into a heading.
    .replace(/^([ \t]*)([-=])(?=(?:[ \t]*\2)*[ \t]*$)/gm, '$1\\$2');
}

const linkTarget = (url: string) => url.replace(/[\s<>]/g, encodeURIComponent).replace(/\(/g, '%28').replace(/\)/g, '%29');
const linkLabel = (text: string) => text.replace(/([[\]])/g, '\\$1');

function codeSpan(text: string): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return fence + pad + text + pad + fence;
}

const LEADING = /^(\s*)([\s\S]*?)(\s*)$/;
const isWordChar = (char: string | undefined) => !!char && /[\p{L}\p{N}]/u.test(char);

function renderInline(run: Inline, previous: string | undefined, next: string | undefined): string {
  const match = run.content.match(LEADING);
  if (!match || !match[2]) return run.content;
  let [, before, content, after] = match;

  // `**加粗：**后文` is not emphasis in CommonMark: a marker between punctuation and a
  // letter does not close. Move that punctuation outside the markers.
  if ((run.bold || run.italic || run.strike) && !run.code && !run.link) {
    if (!after && isWordChar(next)) {
      const tail = content.match(/[\p{P}\p{S}]+$/u)?.[0] ?? '';
      if (tail && tail.length < content.length) { content = content.slice(0, -tail.length); after = escapeText(tail); }
    }
    if (!before && isWordChar(previous)) {
      const head = content.match(/^[\p{P}\p{S}]+/u)?.[0] ?? '';
      if (head && head.length < content.length) { content = content.slice(head.length); before = escapeText(head); }
    }
  }

  let t = run.code ? codeSpan(content) : escapeText(content);
  if (run.link && !run.code) t = linkLabel(t);
  if (run.bold) t = `**${t}**`;
  if (run.italic) t = `*${t}*`;
  if (run.strike) t = `~~${t}~~`;
  if (run.link) t = `[${t}](${linkTarget(run.link)})`;
  return before + t + after;
}

function renderRuns(runs: Inline[]): string {
  return runs
    .map((run, i) => renderInline(run, runs[i - 1]?.content.slice(-1), runs[i + 1]?.content[0]))
    .join('');
}

/** X shows single line breaks; plain Markdown would join the lines, so make them explicit. */
const hardBreaks = (text: string) => text.replace(/[ \t]*\n(?=[^\n])/g, '  \n');
const quoted = (text: string) => text.split('\n').map((line) => (line ? `> ${line}` : '>')).join('\n');

function fence(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`{3,}/g)].map((m) => m[0].length));
  const marks = '`'.repeat(longest + 1);
  return `${marks}text\n${text}\n${marks}`;
}

export function renderMarkdown(doc: Document, { lang = 'zh', frontmatter = false }: MarkdownOptions = {}): string {
  const text = docText(lang);
  const numbers = numberListItems(doc.blocks);

  const image = (media: MediaRef): string => {
    const alt = linkLabel((media.alt ?? '').replace(/\s+/g, ' '));
    if (media.localVideoPath) {
      // Obsidian plays a video embedded like an image; the link opens it from every other app.
      const video = encodeURI(media.localVideoPath);
      return `![${alt || text.video}](${video})\n\n[▶ ${text.video}](${video})`;
    }
    const img = `![${alt}](${media.localPath ? encodeURI(media.localPath) : media.remoteUrl})`;
    return media.videoUrl ? `${img}\n\n[▶ ${text.video}](${media.videoUrl})` : img;
  };

  const renderBlock = (b: Block, index: number): string => {
    switch (b.type) {
      case 'paragraph': return hardBreaks(renderRuns(b.runs));
      case 'heading': return `${'#'.repeat(b.level)} ${renderRuns(b.runs).replace(/\s*\n\s*/g, ' ')}`;
      case 'quote': return quoted(hardBreaks(renderRuns(b.runs)));
      case 'list_item': {
        const indent = '    '.repeat(b.depth);
        const marker = b.ordered ? `${numbers.get(index)}.` : '-';
        return `${indent}${marker} ${hardBreaks(renderRuns(b.runs)).replace(/\n/g, `\n${indent}   `)}`;
      }
      case 'code': return fence(b.text);
      case 'markdown': return b.text;
      case 'image': return image(b.media);
      case 'divider': return '---';
      case 'poll': return [
        `**${text.poll}**`, '',
        ...b.choices.map((c) => `- ${escapeText(c.label)}${c.count != null ? ` (${text.votes(c.count)})` : ''}`),
      ].join('\n');
      case 'tweet_ref': {
        const heading = `${b.relation === 'reply' ? text.replyTo : text.quote} [@${b.handle || 'post'}](${b.url})`;
        const inline = !b.title && !b.media?.length && b.text && !b.text.includes('\n');
        if (inline) return quoted(`${heading}: ${escapeText(b.text!)}`);
        const parts = [heading];
        if (b.title) parts.push(`**${escapeText(b.title)}**`);
        if (b.text) parts.push(hardBreaks(escapeText(b.text)));
        for (const media of b.media ?? []) parts.push(image(media));
        return quoted(parts.join('\n\n'));
      }
      case 'card': return quoted(`🔗 [${linkLabel(escapeText(b.title ?? b.url))}](${linkTarget(b.url)})${b.description ? `\n\n${hardBreaks(escapeText(b.description))}` : ''}`);
      case 'unsupported': return `> ⚠️ [${text.unsupported}](${doc.meta.url})`;
    }
  };

  const parts: string[] = [];
  if (frontmatter) parts.push(renderFrontmatter(doc));
  parts.push(renderHeader(doc, lang), '');
  if (doc.title) parts.push(`# ${escapeText(doc.title)}`, '');
  if (doc.truncated) parts.push(`> ⚠️ [${text.truncated}](${doc.meta.url})`, '');
  if (doc.coverImage) parts.push(image(doc.coverImage), '');
  doc.blocks.forEach((b, i) => {
    parts.push(renderBlock(b, i));
    // Items of one list stay together; a blank line between them would make it "loose".
    if (!(b.type === 'list_item' && doc.blocks[i + 1]?.type === 'list_item')) parts.push('');
  });
  const stats = renderStats(doc);
  if (stats) parts.push(stats);
  return parts.join('\n').trimEnd() + '\n';
}

function renderHeader(doc: Document, lang: Language): string {
  const a = doc.meta.author;
  const text = docText(lang);
  return [
    `**${escapeText(a.name)}** ([@${a.handle}](https://x.com/${a.handle})) · ${localDateTime(doc.meta.createdAt)}`,
    `[${text.originalPost}](${doc.meta.url})`,
    ...(doc.posts ? [text.threadNote(doc.posts)] : []),
  ].join('  \n');
}

function renderFrontmatter(doc: Document): string {
  const s = doc.meta.stats ?? {};
  // A JSON string is also a valid YAML double-quoted scalar.
  const fields: [string, string | number | undefined][] = [
    ['title', JSON.stringify(docLabel(doc))],
    ['author', JSON.stringify(doc.meta.author.name)],
    ['handle', JSON.stringify(`@${doc.meta.author.handle}`)],
    ['source', JSON.stringify(doc.meta.url)],
    ['published', localDate(doc.meta.createdAt)],
    ['type', doc.kind],
    ['likes', s.likes], ['reposts', s.retweets], ['replies', s.replies], ['views', s.views],
  ];
  return ['---', ...fields.filter(([, v]) => v !== undefined).map(([k, v]) => `${k}: ${v}`), '---', ''].join('\n');
}

function renderStats(doc: Document): string {
  const s = doc.meta.stats;
  if (!s) return '';
  const parts: string[] = [];
  if (s.likes != null) parts.push(`❤️ ${s.likes}`);
  if (s.retweets != null) parts.push(`🔁 ${s.retweets}`);
  if (s.replies != null) parts.push(`💬 ${s.replies}`);
  if (s.views != null) parts.push(`👁 ${s.views}`);
  return parts.length ? `---\n${parts.join(' · ')}` : '';
}
