import type { Block, Document, Inline, MediaRef } from '../model';
import { docTitle } from '../naming';

export type EmbeddedPdfImages = Record<string, string>;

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

function renderImage(media: MediaRef, images: EmbeddedPdfImages, cover = false): string {
  const src = images[media.remoteUrl];
  if (!src) return '<div class="image-missing">图片加载失败</div>';
  const alt = escapeHtml(media.alt ?? '');
  const caption = media.alt ? `<figcaption>${alt}</figcaption>` : '';
  const video = media.videoUrl
    ? `<a class="video-link" href="${safeUrl(media.videoUrl)}">查看原视频 / GIF</a>`
    : '';
  return `<figure class="media${cover ? ' cover' : ''}"><img src="${src}" alt="${alt}">${caption}${video}</figure>`;
}

function renderBlock(block: Block, images: EmbeddedPdfImages): string {
  switch (block.type) {
    case 'paragraph': return `<p>${renderRuns(block.runs)}</p>`;
    case 'heading': {
      const level = Math.min(block.level + 1, 4);
      return `<h${level}>${renderRuns(block.runs)}</h${level}>`;
    }
    case 'quote': return `<blockquote>${renderRuns(block.runs)}</blockquote>`;
    case 'list_item':
      return `<div class="list-row ${block.ordered ? 'ordered' : 'unordered'} depth-${block.depth}"><span class="marker"></span><div>${renderRuns(block.runs)}</div></div>`;
    case 'code': return `<pre><code>${escapeHtml(block.text)}</code></pre>`;
    case 'image': return renderImage(block.media, images);
    case 'divider': return '<hr>';
    case 'tweet_ref':
      return `<aside class="reference"><span>引用推文</span><a href="${safeUrl(block.url)}">@${escapeHtml(block.handle)}</a>${block.text ? `<p>${escapeHtml(block.text)}</p>` : ''}</aside>`;
    case 'card':
      return `<aside class="reference"><span>链接</span><a href="${safeUrl(block.url)}">${escapeHtml(block.title ?? block.url)}</a>${block.description ? `<p>${escapeHtml(block.description)}</p>` : ''}</aside>`;
  }
}

export function collectPdfImageUrls(doc: Document): string[] {
  const urls: string[] = [];
  if (doc.coverImage?.remoteUrl) urls.push(doc.coverImage.remoteUrl);
  for (const block of doc.blocks) {
    if (block.type === 'image' && block.media.remoteUrl) urls.push(block.media.remoteUrl);
  }
  return [...new Set(urls)];
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(date);
}

function renderStats(doc: Document): string {
  const stats = doc.meta.stats ?? {};
  const items = [
    ['喜欢', stats.likes], ['转发', stats.retweets], ['回复', stats.replies], ['浏览', stats.views],
  ].filter(([, value]) => typeof value === 'number');
  return items.length
    ? `<div class="stats">${items.map(([label, value]) => `<span><b>${value}</b>${label}</span>`).join('')}</div>`
    : '';
}

/** Render a self-contained, A4 print document. All content images must be supplied as data URLs. */
export function renderPdfHtml(doc: Document, images: EmbeddedPdfImages): string {
  const title = doc.title ?? docTitle(doc) ?? `${doc.kind}-${doc.meta.id}`;
  const body = doc.blocks.map((block) => renderBlock(block, images)).join('\n');
  const cover = doc.coverImage ? renderImage(doc.coverImage, images, true) : '';
  const articleTitle = doc.title ? `<h1>${escapeHtml(doc.title)}</h1>` : '';
  const author = doc.meta.author;
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: light; --ink:#17202a; --muted:#657180; --line:#dde3e8; --accent:#1769e0; }
    * { box-sizing:border-box; }
    @page { size:A4; margin:17mm 18mm 18mm; }
    body { margin:0; background:#eef1f4; color:var(--ink); font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif; font-size:11.5pt; line-height:1.78; }
    .screen-bar { position:sticky; top:0; z-index:2; display:flex; align-items:center; justify-content:space-between; padding:12px 18px; background:#111827; color:#fff; font-size:13px; }
    .screen-bar button { border:0; border-radius:8px; padding:8px 13px; background:#fff; color:#111827; font:600 13px inherit; cursor:pointer; }
    main { width:210mm; min-height:297mm; margin:24px auto; padding:17mm 18mm 18mm; background:#fff; box-shadow:0 18px 50px rgba(22,34,51,.12); }
    .meta { display:flex; align-items:center; justify-content:space-between; gap:20px; padding-bottom:16px; margin-bottom:24px; border-bottom:1px solid var(--line); color:var(--muted); font-size:9.5pt; }
    .identity { display:flex; align-items:baseline; gap:7px; min-width:0; }
    .identity strong { color:var(--ink); font-size:11pt; }
    .identity a,.source { color:var(--accent); text-decoration:none; }
    h1 { margin:0 0 22px; font-size:26pt; line-height:1.25; letter-spacing:-.025em; }
    h2,h3,h4 { break-after:avoid; margin:1.55em 0 .55em; line-height:1.35; }
    h2 { font-size:18pt; } h3 { font-size:15pt; } h4 { font-size:12.5pt; }
    p { margin:.3em 0 .95em; white-space:pre-wrap; }
    a { color:var(--accent); text-decoration-thickness:.06em; text-underline-offset:.16em; overflow-wrap:anywhere; }
    code { padding:.12em .32em; border-radius:4px; background:#f2f4f7; font-family:"SFMono-Regular",Consolas,monospace; font-size:.88em; }
    pre { break-inside:avoid; overflow-wrap:anywhere; white-space:pre-wrap; margin:1em 0; padding:13px 15px; border:1px solid var(--line); border-radius:9px; background:#f7f8fa; }
    pre code { padding:0; background:transparent; }
    blockquote { break-inside:avoid; margin:1.15em 0; padding:9px 0 9px 17px; border-left:3px solid #9abcf0; color:#3d4a59; }
    hr { border:0; border-top:1px solid var(--line); margin:1.6em 0; }
    .list-row { display:grid; grid-template-columns:1.5em 1fr; gap:.25em; margin:.22em 0; }
    .list-row.depth-1 { margin-left:1.6em; }
    .list-row.unordered .marker::before { content:"•"; }
    .list-row.ordered { counter-increment:pdf-list; }
    .list-row.ordered .marker::before { content:counter(pdf-list) "."; }
    .media { break-inside:avoid; margin:18px 0 24px; text-align:center; }
    .media img { display:block; max-width:100%; max-height:220mm; width:auto; height:auto; margin:0 auto; border-radius:8px; object-fit:contain; }
    .media.cover img { width:100%; max-height:145mm; object-fit:cover; }
    figcaption { margin-top:7px; color:var(--muted); font-size:9pt; }
    .video-link { display:inline-block; margin-top:8px; font-size:9.5pt; }
    .image-missing { break-inside:avoid; padding:24px; border:1px dashed #c8d0d9; color:#8a94a2; text-align:center; }
    .reference { break-inside:avoid; margin:1em 0; padding:12px 14px; border:1px solid var(--line); border-radius:9px; background:#fafbfc; }
    .reference > span { display:block; margin-bottom:3px; color:var(--muted); font-size:8.5pt; letter-spacing:.08em; }
    .reference p { margin:.35em 0 0; color:#4d5967; }
    .stats { display:flex; flex-wrap:wrap; gap:20px; margin-top:28px; padding-top:16px; border-top:1px solid var(--line); color:var(--muted); font-size:9.5pt; }
    .stats span { display:flex; gap:5px; } .stats b { color:var(--ink); }
    footer { margin-top:18px; color:var(--muted); font-size:8.5pt; }
    @media print { body { background:#fff; } .screen-bar { display:none; } main { width:auto; min-height:0; margin:0; padding:0; box-shadow:none; } }
  </style>
</head>
<body>
  <div class="screen-bar"><span>PDF 预览已准备好</span><button id="print-again" type="button">打开打印对话框</button></div>
  <main>
    <header class="meta">
      <div class="identity"><strong>${escapeHtml(author.name)}</strong><a href="${safeUrl(`https://x.com/${author.handle}`)}">@${escapeHtml(author.handle)}</a></div>
      <time>${escapeHtml(formatDate(doc.meta.createdAt))}</time>
    </header>
    ${articleTitle}
    ${cover}
    <article>${body}</article>
    ${renderStats(doc)}
    <footer>来源：<a class="source" href="${safeUrl(doc.meta.url)}">${escapeHtml(doc.meta.url)}</a></footer>
  </main>
</body>
</html>`;
}
