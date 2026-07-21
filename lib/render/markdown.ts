import type { Document, Block, Inline } from '../model';

function renderInline(run: Inline): string {
  const match = run.content.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!match || !match[2]) return run.content;
  const [, leading, content, trailing] = match;
  let t = content;
  if (run.code) t = '`' + t + '`';
  if (run.bold) t = `**${t}**`;
  if (run.italic) t = `*${t}*`;
  if (run.strike) t = `~~${t}~~`;
  if (run.link) t = `[${t}](${run.link})`;
  return leading + t + trailing;
}

function renderRuns(runs: Inline[]): string {
  return runs.map(renderInline).join('');
}

function renderBlock(b: Block): string {
  switch (b.type) {
    case 'paragraph': return renderRuns(b.runs);
    case 'heading': return `${'#'.repeat(b.level)} ${renderRuns(b.runs)}`;
    case 'quote': return `> ${renderRuns(b.runs)}`;
    case 'list_item': return `${'  '.repeat(b.depth)}${b.ordered ? '1.' : '-'} ${renderRuns(b.runs)}`;
    case 'code': return '```text\n' + b.text + '\n```';
    case 'image': {
      const img = `![${b.media.alt ?? ''}](${b.media.localPath ?? b.media.remoteUrl})`;
      return b.media.videoUrl ? `${img}\n\n[▶ 视频/GIF](${b.media.videoUrl})` : img;
    }
    case 'divider': return '---';
    case 'tweet_ref': return `> 引用 [@${b.handle}](${b.url})${b.text ? `: ${b.text}` : ''}`;
    case 'card': {
      const title = b.title ?? b.url;
      return `> 🔗 [${title}](${b.url})${b.description ? `\n> ${b.description}` : ''}`;
    }
  }
}

function renderHeader(doc: Document): string {
  const a = doc.meta.author;
  const date = doc.meta.createdAt.replace('T', ' ').replace(/:\d\d\.\d{3}Z$/, ' UTC');
  const lines = [
    `**${a.name}** ([@${a.handle}](https://x.com/${a.handle})) · ${date}`,
    `[原帖](${doc.meta.url})`,
  ];
  return lines.join('  \n');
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

export function renderMarkdown(doc: Document): string {
  const parts: string[] = [renderHeader(doc), ''];
  if (doc.title) parts.push(`# ${doc.title}`, '');
  if (doc.coverImage) parts.push(`![${doc.coverImage.alt ?? ''}](${doc.coverImage.localPath ?? doc.coverImage.remoteUrl})`, '');
  for (const b of doc.blocks) parts.push(renderBlock(b), '');
  const stats = renderStats(doc);
  if (stats) parts.push(stats);
  return parts.join('\n').trimEnd() + '\n';
}
