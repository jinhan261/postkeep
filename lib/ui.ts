import { extractStatusId } from './ids';
import { getTweetResult } from './collector';
import { parseTweetPayload } from './parser/tweet';
import { parseArticlePayload, isArticleResult } from './parser/article';
import { parseDomFallback } from './parser/dom-fallback';
import { renderMarkdown } from './render/markdown';
import { downloadViaBackground } from './download';
import { buildTweetZip } from './zip';
import { fetchImageViaBackground } from './messaging';
import { docBaseName } from './naming';
import { sendNotionExport } from './notion/messaging';
import { collectPdfImageUrls, renderPdfHtml, type EmbeddedPdfImages } from './render/pdf';
import { getExportFormats } from './settings';
import type { Document } from './model';

const BTN_CLASS = 'xstash-export-btn';

/** Show a brief, non-blocking notice (avoids alert()'s blocking modal). */
function toast(message: string): void {
  const el = document.createElement('div');
  el.textContent = message;
  Object.assign(el.style, {
    position: 'fixed', bottom: '20px', left: '50%', transform: 'translateX(-50%)',
    zIndex: '2147483647', background: 'rgba(0,0,0,0.85)', color: '#fff',
    padding: '10px 16px', borderRadius: '8px', font: '14px sans-serif', maxWidth: '80vw',
  } as CSSStyleDeclaration);
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

function tweetIdFromArticle(article: HTMLElement): string | null {
  // Prefer the tweet's own timestamp permalink: in a quote-tweet the quoted tweet's
  // /status/ link can appear first in DOM order, so "first link wins" picks the wrong id.
  // (Selectors article[data-testid="tweet"] / time / div[role="group"] are X's current
  // markup — the first thing to check if buttons stop appearing after an X redesign.)
  const timeLink = article.querySelector<HTMLAnchorElement>('a[href*="/status/"] time')?.closest('a');
  const fromTime = timeLink && extractStatusId(timeLink.getAttribute('href') ?? '');
  if (fromTime) return fromTime;
  const links = article.querySelectorAll<HTMLAnchorElement>('a[href*="/status/"]');
  for (const a of links) {
    const id = extractStatusId(a.getAttribute('href') ?? '');
    if (id) return id;
  }
  return null;
}

/**
 * Resolve a Document for `id`: prefer the captured GraphQL result; fall back to the
 * rendered DOM when X served the page from its local cache (0 network → stub/miss).
 */
function resolveDoc(id: string, article: HTMLElement): Document | null {
  const result = getTweetResult(id);
  const captured = result
    ? (isArticleResult(result)
        ? parseArticlePayload({ data: { tweetResult: { result } } }, id)
        : parseTweetPayload({ data: { tweetResult: { result } } }, id))
    : null;
  // Good captured data: has an author and some content.
  if (captured && captured.meta.author.handle && (captured.blocks.length || captured.title)) return captured;
  // Stub or miss (cached, 0 network) → parse the rendered DOM instead.
  const dom = parseDomFallback(article, id);
  if (dom && (dom.blocks.length || dom.title)) return dom;
  // Last resort: a captured doc with at least an author beats nothing.
  if (captured && captured.meta.author.handle) return captured;
  toast('XStash: 没抓到这条内容，请刷新页面后重试');
  return null;
}

async function exportToNotion(id: string, article: HTMLElement): Promise<void> {
  const doc = resolveDoc(id, article);
  if (!doc) return;
  toast('XStash: 正在导出到 Notion…');
  const res = await sendNotionExport(doc);
  if (res.ok) { toast('XStash: 已存到 Notion ✓'); return; }
  const map: Record<string, string> = {
    'no-token': 'XStash: 请先在设置中填写 Notion Token',
    'no-parent': 'XStash: 请先在设置中填写父页面',
    'no-response': 'XStash: 扩展后台未响应，请重载扩展并刷新 X 页面',
  };
  toast(map[res.error ?? ''] ?? `XStash: Notion 导出失败 — ${res.error ?? '未知错误'}`);
}

function showPdfLoading(target: Window): void {
  target.document.open();
  target.document.write(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>正在生成 PDF</title>
    <style>body{margin:0;background:#f4f6f8;color:#17202a;font:14px -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC",sans-serif}.box{display:grid;place-items:center;min-height:100vh}.card{padding:24px 28px;border:1px solid #e1e6eb;border-radius:14px;background:#fff;box-shadow:0 16px 44px rgba(20,34,52,.1)}.dot{display:inline-block;width:8px;height:8px;margin-right:9px;border-radius:50%;background:#1769e0;box-shadow:0 0 0 5px #e8f1ff}</style>
    <body><div class="box"><div class="card"><span class="dot"></span>正在准备文字和图片…</div></div></body></html>`);
  target.document.close();
}

async function waitForPdfAssets(target: Window): Promise<void> {
  await target.document.fonts?.ready;
  const images = [...target.document.images];
  await Promise.all(images.map(async (img) => {
    if (img.complete && img.naturalWidth > 0) return;
    await img.decode();
  }));
}

async function embedPdfImages(doc: Document): Promise<EmbeddedPdfImages> {
  const allowedMimes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);
  const entries = await Promise.all(collectPdfImageUrls(doc).map(async (url) => {
    const bytes = await fetchImageViaBackground(url);
    if (!bytes) throw new Error('image-fetch-failed');
    const mime = bytes.mime.split(';')[0].trim().toLowerCase();
    if (!allowedMimes.has(mime)) throw new Error('invalid-image-response');
    return [url, `data:${mime};base64,${bytes.base64}`] as const;
  }));
  return Object.fromEntries(entries);
}

async function exportToPdf(id: string, article: HTMLElement): Promise<void> {
  const doc = resolveDoc(id, article);
  if (!doc) return;
  // Open synchronously from the click gesture so Chrome does not treat it as a popup.
  const printWindow = window.open('', '_blank');
  if (!printWindow) { toast('XStash: 浏览器拦截了 PDF 预览窗口，请允许弹出窗口'); return; }
  showPdfLoading(printWindow);
  toast('XStash: 正在生成 PDF（包含原图）…');
  try {
    const images = await embedPdfImages(doc);
    printWindow.document.open();
    printWindow.document.write(renderPdfHtml(doc, images));
    printWindow.document.close();
    printWindow.document.getElementById('print-again')?.addEventListener('click', () => printWindow.print());
    await waitForPdfAssets(printWindow);
    printWindow.focus();
    printWindow.print();
  } catch (e) {
    console.error('[XStash] PDF export failed', e);
    printWindow.close();
    toast('XStash: PDF 生成失败，未能完整加载图片，请稍后重试');
  }
}

async function exportDoc(id: string, article: HTMLElement): Promise<void> {
  const doc = resolveDoc(id, article);
  if (!doc) return;
  // Name files by content: article title, else tweet first sentence (falls back to <kind>-<id>).
  const base = docBaseName(doc);
  // Render once now, while image refs still point at remote URLs, for the no-image
  // and fallback cases (buildTweetZip mutates media.localPath for the zip render).
  const remoteMd = () => new Blob([renderMarkdown(doc)], { type: 'text/markdown;charset=utf-8' });
  const save = async (filename: string, blob: Blob): Promise<boolean> => {
    const result = await downloadViaBackground(filename, blob);
    if (result?.ok) return true;
    console.error('[XStash] download failed', result?.error ?? 'no-response');
    toast('XStash: Markdown 导出失败，请重载扩展并刷新 X 页面');
    return false;
  };
  const hasImages = !!doc.coverImage || doc.blocks.some((b) => b.type === 'image');
  if (!hasImages) {
    await save(`${base}.md`, remoteMd());
    return;
  }
  const fallback = remoteMd();
  try {
    const { blob } = await buildTweetZip(doc, fetchImageViaBackground, base);
    await save(`${base}.zip`, blob);
  } catch (e) {
    // Fall back to a text-only export rather than failing silently.
    console.error('[XStash] zip export failed, falling back to .md', e);
    await save(`${base}.md`, fallback);
  }
}

function findNativeShare(group: HTMLElement): HTMLElement | null {
  const legacy = group.querySelector<HTMLElement>('[data-testid="share"]');
  if (legacy) return legacy;
  const buttons = [...group.querySelectorAll<HTMLButtonElement>('button')];
  for (let i = buttons.length - 1; i >= 0; i -= 1) {
    if (!buttons[i].getAttribute('data-testid')) return buttons[i];
  }
  return null;
}

/** Prefer the action bar currently visible to the reader on X's Article pages. */
export function pickActionBar(article: HTMLElement): HTMLElement | null {
  const groups = [...article.querySelectorAll<HTMLElement>('div[role="group"]')];
  const isBar = (g: HTMLElement) => !!g.querySelector(
    '[data-testid="like"],[data-testid="unlike"],[data-testid="bookmark"],[data-testid="removeBookmark"],[data-testid="reply"]',
  ) && !!findNativeShare(g);
  const candidates = groups.filter(isBar);
  const vh = typeof window === 'undefined' ? 800 : window.innerHeight || 800;
  return candidates
    .map((group) => {
      const top = group.getBoundingClientRect().top;
      const distance = top < 0 ? -top : top > vh ? top - vh : 0;
      return { group, distance };
    })
    .sort((a, b) => a.distance - b.distance)[0]?.group ?? null;
}

const ICONS = {
  stash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 3h5.5l3.6 4.5L15.9 3h5.4l-6.5 7.8 2.8 3.5h-5.4l-.2-.3-5.8 7H.8l8.5-10.2z"/><path fill="#00ba7c" d="M13.2 13.1h5.1v3.2H22L15.8 22l-6.2-5.7h3.6z"/></svg>',
  markdown: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v12H4zM7 15v-5l2.5 2.5L12 10v5m3-2 2 2 2-2"/></svg>',
  pdf: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l4 4v14H7zM14 3v5h5M9.5 16.5v-4h1.2a1.2 1.2 0 0 1 0 2.4H9.5m4.2 1.6v-4h1a2 2 0 0 1 0 4z"/></svg>',
  notion: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5 16.5 3 20 5.5v13L7 21l-3-2.5zM7 8h3l5 8V8h2M9 8v9"/></svg>',
} as const;

function isDarkPage(): boolean {
  const match = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g)?.map(Number);
  if (!match || match.length < 3) return matchMedia('(prefers-color-scheme: dark)').matches;
  const [r, g, b] = match;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) < 128;
}

/** XStash format menu anchored under the action-bar button. */
async function showMenu(anchor: HTMLElement, id: string, article: HTMLElement): Promise<void> {
  document.querySelector('.xstash-menu')?.remove();
  const formats = await getExportFormats().catch((error) => {
    console.error('[XStash] failed to read export formats', error);
    toast('XStash: 扩展设置读取失败，请重载扩展并刷新 X 页面');
    return null;
  });
  if (!formats) return;
  if (!formats.length) {
    toast('XStash: 请先在扩展设置中选择保存方式');
    return;
  }
  const dark = isDarkPage();
  const colors = dark
    ? { bg: '#16181c', ink: '#f2f4f6', muted: '#8b98a5', line: '#333941', hover: '#20242a', icon: '#55c99a' }
    : { bg: '#ffffff', ink: '#17202a', muted: '#687582', line: '#dfe5ea', hover: '#f4f7f9', icon: '#16845b' };
  const menu = document.createElement('div');
  menu.className = 'xstash-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'XStash export formats');
  Object.assign(menu.style, {
    position: 'fixed', zIndex: '2147483647', width: '218px', padding: '7px',
    background: colors.bg, color: colors.ink, border: `1px solid ${colors.line}`,
    borderRadius: '16px', boxShadow: dark ? '0 18px 45px rgba(0,0,0,.48)' : '0 18px 45px rgba(22,34,49,.2)',
    fontFamily: '-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC",sans-serif', overflow: 'hidden',
  } as CSSStyleDeclaration);
  const item = (icon: keyof typeof ICONS, label: string, description: string, onClick: () => void) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.setAttribute('role', 'menuitem');
    el.innerHTML = `<span class="xstash-menu-icon">${ICONS[icon]}</span><span class="xstash-menu-copy"><strong>${label}</strong><small>${description}</small></span><span class="xstash-menu-arrow" aria-hidden="true">›</span>`;
    Object.assign(el.style, {
      display: 'grid', gridTemplateColumns: '34px 1fr 12px', alignItems: 'center', gap: '9px',
      width: '100%', minHeight: '54px', padding: '7px 9px', cursor: 'pointer', color: colors.ink,
      border: 'none', borderRadius: '11px', background: 'transparent', textAlign: 'left', font: 'inherit',
      outline: 'none', transition: 'background 120ms ease',
    } as CSSStyleDeclaration);
    const iconEl = el.querySelector<HTMLElement>('.xstash-menu-icon')!;
    Object.assign(iconEl.style, { display: 'grid', width: '32px', height: '32px', placeItems: 'center', borderRadius: '10px', background: dark ? '#202d29' : '#eaf6f1', color: colors.icon });
    const svg = iconEl.querySelector<SVGElement>('svg')!;
    Object.assign(svg.style, { width: '18px', height: '18px', fill: 'none', stroke: 'currentColor', strokeWidth: '1.8', strokeLinecap: 'round', strokeLinejoin: 'round' });
    const copy = el.querySelector<HTMLElement>('.xstash-menu-copy')!;
    Object.assign(copy.style, { display: 'block', minWidth: '0' });
    const strong = copy.querySelector<HTMLElement>('strong')!;
    Object.assign(strong.style, { display: 'block', fontSize: '13px', fontWeight: '650', lineHeight: '1.2' });
    const small = copy.querySelector<HTMLElement>('small')!;
    Object.assign(small.style, { display: 'block', marginTop: '3px', color: colors.muted, fontSize: '10.5px', lineHeight: '1.2' });
    Object.assign(el.querySelector<HTMLElement>('.xstash-menu-arrow')!.style, { color: colors.muted, fontSize: '18px' });
    el.addEventListener('mouseenter', () => (el.style.background = colors.hover));
    el.addEventListener('mouseleave', () => (el.style.background = 'transparent'));
    el.addEventListener('focus', () => (el.style.background = colors.hover));
    el.addEventListener('blur', () => (el.style.background = 'transparent'));
    el.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); menu.remove(); onClick(); });
    return el;
  };
  if (formats.includes('markdown')) menu.appendChild(item('markdown', 'Markdown', '本地文件 · 包含原图', () => void exportDoc(id, article)));
  if (formats.includes('pdf')) menu.appendChild(item('pdf', 'PDF', 'A4 文档 · 图片内嵌', () => void exportToPdf(id, article)));
  if (formats.includes('notion')) menu.appendChild(item('notion', 'Notion', '直接保存到你的工作区', () => void exportToNotion(id, article)));
  const r = anchor.getBoundingClientRect();
  const left = Math.min(Math.max(8, r.left), window.innerWidth - 226);
  const estimatedHeight = formats.length * 54 + 14;
  const top = r.bottom + 8 + estimatedHeight <= window.innerHeight ? r.bottom + 8 : r.top - estimatedHeight - 8;
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(Math.max(8, top))}px`;
  document.body.appendChild(menu);
  const menuItems = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
  menuItems[0]?.focus();
  menu.addEventListener('keydown', (event) => {
    const index = menuItems.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'Escape') { menu.remove(); anchor.focus(); return; }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    menuItems[(index + delta + menuItems.length) % menuItems.length]?.focus();
  });
  const close = (e: MouseEvent) => {
    if (!menu.contains(e.target as Node)) { menu.remove(); document.removeEventListener('mousedown', close, true); }
  };
  setTimeout(() => document.addEventListener('mousedown', close, true), 0);
}

function injectButton(article: HTMLElement): void {
  if (article.querySelector(`.${BTN_CLASS}`)) return;
  const id = tweetIdFromArticle(article);
  if (!id) return;
  const group = pickActionBar(article);
  if (!group) return;
  if (group.querySelector(`.${BTN_CLASS}`)) return; // shared bar already has a button

  const btn = document.createElement('button');
  btn.className = BTN_CLASS;
  btn.type = 'button';
  btn.innerHTML = ICONS.stash;
  btn.title = 'XStash · 打开保存菜单';
  btn.setAttribute('aria-label', 'Open XStash export menu');
  const nativeShare = findNativeShare(group);
  const shareRect = nativeShare?.getBoundingClientRect();
  const nativeIconRect = nativeShare?.querySelector('svg')?.getBoundingClientRect();
  const controlSize = shareRect && shareRect.width >= 28 && shareRect.width <= 48 ? `${shareRect.width}px` : '34px';
  const iconSize = nativeIconRect && nativeIconRect.width >= 16 && nativeIconRect.width <= 24 ? `${nativeIconRect.width}px` : '20px';
  const idleColor = nativeShare ? getComputedStyle(nativeShare).color : 'rgb(83,100,113)';
  Object.assign(btn.style, {
    display: 'grid', placeItems: 'center', flex: `0 0 ${controlSize}`, width: controlSize, minWidth: controlSize, height: controlSize,
    alignSelf: 'center', margin: '0', padding: '0', cursor: 'pointer', border: '1px solid transparent', borderRadius: '999px',
    background: 'transparent', color: idleColor,
    lineHeight: '0', outline: 'none', transition: 'color 120ms ease, background 120ms ease, border-color 120ms ease',
  } as CSSStyleDeclaration);
  const svg = btn.querySelector<SVGElement>('svg')!;
  Object.assign(svg.style, { width: iconSize, height: iconSize, display: 'block' });
  btn.addEventListener('mouseenter', () => { btn.style.color = 'rgb(29,155,240)'; btn.style.background = 'rgba(29,155,240,.1)'; });
  btn.addEventListener('mouseleave', () => { btn.style.color = idleColor; btn.style.background = 'transparent'; });
  btn.addEventListener('focus', () => { btn.style.borderColor = 'rgba(29,155,240,.55)'; btn.style.boxShadow = '0 0 0 2px rgba(29,155,240,.16)'; });
  btn.addEventListener('blur', () => { btn.style.borderColor = 'transparent'; btn.style.boxShadow = 'none'; });
  btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); void showMenu(btn, id, article); });
  group.appendChild(btn);
  const alignWithShare = () => {
    btn.style.transform = 'none';
    const targetRect = (nativeShare?.querySelector('svg') ?? nativeShare)?.getBoundingClientRect();
    if (!targetRect) return;
    const logoRect = svg.getBoundingClientRect();
    const centerDelta = targetRect.top + targetRect.height / 2 - (logoRect.top + logoRect.height / 2);
    btn.style.transform = `translateY(${Math.max(-16, Math.min(16, centerDelta)).toFixed(1)}px)`;
  };
  alignWithShare();
  setTimeout(alignWithShare, 0);
}

/** Observe the timeline and inject an export button into every tweet. */
export function mountExportButtons(): void {
  const scan = () => document
    .querySelectorAll<HTMLElement>('article[data-testid="tweet"]')
    .forEach(injectButton);
  scan();
  // Coalesce bursts of DOM mutations (fast timeline scrolling) into one debounced scan.
  // setTimeout (not requestAnimationFrame) so injection also runs in background tabs,
  // where rAF is paused.
  let scheduled = false;
  const obs = new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => { scheduled = false; scan(); }, 150);
  });
  obs.observe(document.body, { childList: true, subtree: true });
}
